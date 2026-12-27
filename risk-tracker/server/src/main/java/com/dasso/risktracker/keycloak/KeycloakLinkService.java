package com.dasso.risktracker.keycloak;

import com.dasso.risktracker.common.ApiException;
import com.dasso.risktracker.common.ResponseCodes;
import com.dasso.risktracker.config.AppProperties;
import com.dasso.risktracker.user.User;
import com.dasso.risktracker.user.UserRepository;
import java.util.Optional;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

/** Gives an existing local account a Keycloak user, so its owner can also log in through SSO. */
@Service
public class KeycloakLinkService {

    private static final Logger log = LoggerFactory.getLogger(KeycloakLinkService.class);

    private final UserRepository users;
    private final KeycloakAdminClient keycloak;
    private final AppProperties props;

    public KeycloakLinkService(UserRepository users, KeycloakAdminClient keycloak, AppProperties props) {
        this.users = users;
        this.keycloak = keycloak;
        this.props = props;
    }

    public record LinkResult(
            String keycloakUserId,
            String email,
            boolean created,
            boolean linkedSso,
            boolean passwordEmailSent,
            String passwordEmailError) {}

    /**
     * Creates a Keycloak user from the account's email (or reuses the one that already has
     * this email) and emails a set-password link. The email always comes from the database,
     * never from the client.
     */
    public LinkResult createKeycloakAccount(UUID accountId) {
        User user = users.findById(accountId)
                .orElseThrow(() ->
                        new ApiException(HttpStatus.NOT_FOUND, ResponseCodes.USER_NOT_FOUND, "User not found"));
        // The Keycloak user is created with emailVerified=true, so the email must be proven here first.
        if (!user.isEmailVerified()) {
            throw new ApiException(
                    HttpStatus.FORBIDDEN,
                    ResponseCodes.EMAIL_NOT_VERIFIED,
                    "Email must be verified before creating a Keycloak account");
        }

        Optional<String> createdId = keycloak.createUser(user.getEmail(), user.getDisplayName());
        boolean created = createdId.isPresent();
        String keycloakUserId = createdId
                .or(() -> keycloak.findUserIdByEmail(user.getEmail()))
                .orElseThrow(() -> new ApiException(
                        HttpStatus.NOT_FOUND, ResponseCodes.USER_NOT_FOUND, "Keycloak user could not be resolved"));
        if (created) log.info("Keycloak user created for {} (id: {})", user.getEmail(), keycloakUserId);

        if (!keycloakUserId.equals(user.getKeycloakUserId())) {
            user.setKeycloakUserId(keycloakUserId);
            users.save(user);
        }

        // Password already set on Keycloak (e.g. link finished in another tab): nothing to email.
        if (refreshLink(user)) {
            return new LinkResult(keycloakUserId, user.getEmail(), created, true, false, null);
        }

        // A failed email must not hide the fact that the Keycloak user now exists.
        boolean emailSent = false;
        String emailError = null;
        try {
            keycloak.sendSetPasswordEmail(
                    keycloakUserId,
                    props.keycloak().clientId(),
                    props.clientOrigin() + "/",
                    props.keycloak().admin().setPasswordLinkLifespan());
            emailSent = true;
            log.info("Keycloak set-password email sent to {}", user.getEmail());
        } catch (ApiException e) {
            emailError = e.getMessage();
        }
        return new LinkResult(keycloakUserId, user.getEmail(), created, false, emailSent, emailError);
    }

    /**
     * Marks the account as linked once its Keycloak user has a password. Keycloak does not
     * tell us when the set-password link is completed, so this is checked lazily (login, /me,
     * link button). Never throws: a Keycloak outage must not break local login.
     *
     * @return whether the account is linked
     */
    public boolean refreshLink(User user) {
        if (user.isLinkedSso() || user.getKeycloakUserId() == null || !keycloak.isConfigured()) {
            return user.isLinkedSso();
        }
        try {
            if (keycloak.hasPassword(user.getKeycloakUserId())) {
                user.setLinkedSso(true);
                users.save(user);
                log.info("{} is now linked to Keycloak SSO", user.getEmail());
            }
        } catch (ApiException e) {
            log.warn("Could not check the Keycloak link of {}: {}", user.getEmail(), e.getMessage());
        }
        return user.isLinkedSso();
    }
}
