package com.dasso.risktracker.keycloak;

import com.dasso.risktracker.common.ApiException;
import com.dasso.risktracker.common.ResponseCodes;
import com.dasso.risktracker.config.AppProperties;
import java.net.URI;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.function.Supplier;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.util.MultiValueMap;
import org.springframework.util.StringUtils;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestClientResponseException;

/**
 * Calls the Keycloak Admin REST API with a service-account token (client_credentials grant
 * of a confidential client holding the realm-management "manage-users" role). These
 * credentials stay on the server and must never reach the browser.
 */
@Component
public class KeycloakAdminClient {

    private static final Logger log = LoggerFactory.getLogger(KeycloakAdminClient.class);
    private static final ParameterizedTypeReference<Map<String, Object>> JSON_OBJECT =
            new ParameterizedTypeReference<>() {};
    private static final ParameterizedTypeReference<List<Map<String, Object>>> JSON_OBJECTS =
            new ParameterizedTypeReference<>() {};

    private final AppProperties.Admin settings;
    private final RestClient http;

    public KeycloakAdminClient(AppProperties props) {
        this.settings = props.keycloak().admin();
        this.http = RestClient.builder()
                .baseUrl(settings.url().replaceAll("/+$", ""))
                .build();
    }

    /** False when no service-account secret is set: every other method would fail. */
    public boolean isConfigured() {
        return StringUtils.hasText(settings.clientSecret());
    }

    /**
     * Creates an enabled user without a password, with the email as username and marked verified.
     *
     * @return the new user's id, or empty when a user with this email or username already exists
     */
    public Optional<String> createUser(String email, String firstName) {
        Map<String, Object> user = new LinkedHashMap<>();
        user.put("username", email);
        user.put("email", email);
        user.put("emailVerified", true);
        user.put("enabled", true);
        if (StringUtils.hasText(firstName)) user.put("firstName", firstName);

        String token = adminToken();
        return call("user creation", () -> http.post()
                .uri("/admin/realms/{realm}/users", settings.realm())
                .headers(headers -> headers.setBearerAuth(token))
                .contentType(MediaType.APPLICATION_JSON)
                .body(user)
                .exchange((request, response) -> {
                    int status = response.getStatusCode().value();
                    if (status == HttpStatus.CONFLICT.value()) return Optional.<String>empty();
                    // Keycloak answers 201 with the new user's URL in the Location header: .../users/{id}
                    URI location = response.getHeaders().getLocation();
                    if (status != HttpStatus.CREATED.value() || location == null) {
                        throw unavailable(failed("user creation", status));
                    }
                    String path = location.getPath();
                    return Optional.of(path.substring(path.lastIndexOf('/') + 1));
                }));
    }

    public Optional<String> findUserIdByEmail(String email) {
        String token = adminToken();
        List<Map<String, Object>> users = call("user lookup", () -> http.get()
                .uri("/admin/realms/{realm}/users?email={email}&exact=true", settings.realm(), email)
                .headers(headers -> headers.setBearerAuth(token))
                .retrieve()
                .body(JSON_OBJECTS));
        return users == null || users.isEmpty()
                ? Optional.empty()
                : Optional.ofNullable((String) users.getFirst().get("id"));
    }

    /** True once the user has a password credential, i.e. finished the set-password link. */
    public boolean hasPassword(String userId) {
        String token = adminToken();
        List<Map<String, Object>> credentials = call("credentials lookup", () -> http.get()
                .uri("/admin/realms/{realm}/users/{id}/credentials", settings.realm(), userId)
                .headers(headers -> headers.setBearerAuth(token))
                .retrieve()
                .body(JSON_OBJECTS));
        return credentials != null
                && credentials.stream().anyMatch(credential -> "password".equals(credential.get("type")));
    }

    /**
     * Asks Keycloak to email the user a link for setting a password. Needs SMTP configured on
     * the realm. After finishing, the user is sent to {@code redirectUri} of client {@code clientId}.
     */
    public void sendSetPasswordEmail(String userId, String clientId, String redirectUri, Duration lifespan) {
        String token = adminToken();
        try {
            http.put()
                    .uri(
                            "/admin/realms/{realm}/users/{id}/execute-actions-email"
                                    + "?client_id={clientId}&redirect_uri={redirectUri}&lifespan={lifespan}",
                            settings.realm(),
                            userId,
                            clientId,
                            redirectUri,
                            lifespan.toSeconds())
                    .headers(headers -> headers.setBearerAuth(token))
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(List.of("UPDATE_PASSWORD"))
                    .retrieve()
                    .toBodilessEntity();
        } catch (RestClientResponseException e) {
            log.error("Keycloak execute-actions-email failed: {} {}", e.getStatusCode(), e.getResponseBodyAsString());
            throw new ApiException(
                    HttpStatus.SERVICE_UNAVAILABLE,
                    ResponseCodes.KEYCLOAK_EMAIL_FAILED,
                    e.getStatusCode().is5xxServerError()
                            ? "Keycloak could not send the email (is SMTP configured on the realm?)"
                            : "Keycloak rejected the email request (HTTP "
                                    + e.getStatusCode().value() + ")");
        } catch (RestClientException e) {
            throw unreachable(e);
        }
    }

    private String adminToken() {
        if (!isConfigured()) {
            throw unavailable("KEYCLOAK_ADMIN_CLIENT_SECRET is not configured on the server");
        }
        MultiValueMap<String, String> form = new LinkedMultiValueMap<>();
        form.add("grant_type", "client_credentials");
        form.add("client_id", settings.clientId());
        form.add("client_secret", settings.clientSecret());

        Map<String, Object> body = call("admin token request (check client id/secret)", () -> http.post()
                .uri("/realms/{realm}/protocol/openid-connect/token", settings.realm())
                .contentType(MediaType.APPLICATION_FORM_URLENCODED)
                .body(form)
                .retrieve()
                .body(JSON_OBJECT));
        if (body == null || !(body.get("access_token") instanceof String token)) {
            throw unavailable("Keycloak returned no admin access token");
        }
        return token;
    }

    private <T> T call(String what, Supplier<T> request) {
        try {
            return request.get();
        } catch (RestClientResponseException e) {
            log.error("Keycloak {} failed: {} {}", what, e.getStatusCode(), e.getResponseBodyAsString());
            throw unavailable(failed(what, e.getStatusCode().value()));
        } catch (RestClientException e) {
            throw unreachable(e);
        }
    }

    private String failed(String what, int status) {
        String message = "Keycloak " + what + " failed (HTTP " + status + ")";
        return status == HttpStatus.FORBIDDEN.value()
                ? message + ": service account \"" + settings.clientId()
                        + "\" needs the realm-management roles manage-users and view-users"
                : message;
    }

    private ApiException unreachable(RestClientException e) {
        log.error("Keycloak request to {} failed: {}", settings.url(), e.getMessage());
        return unavailable(
                e instanceof ResourceAccessException
                        ? "Keycloak server is unreachable"
                        : "Keycloak request failed");
    }

    private static ApiException unavailable(String message) {
        return new ApiException(HttpStatus.SERVICE_UNAVAILABLE, ResponseCodes.KEYCLOAK_UNAVAILABLE, message);
    }
}
