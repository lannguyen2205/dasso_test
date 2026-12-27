package com.dasso.risktracker.auth;

import com.dasso.risktracker.auth.CurrentUser.Source;
import com.dasso.risktracker.config.AppProperties;
import com.dasso.risktracker.keycloak.KeycloakRoles;
import com.dasso.risktracker.keycloak.KeycloakUserLinker;
import com.dasso.risktracker.user.User;
import com.dasso.risktracker.user.UserRepository;
import java.util.Set;
import java.util.UUID;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.stereotype.Service;

/**
 * Turns a bearer token whose signature, expiry and issuer were already verified (see
 * SecurityConfig) into the account of this app it stands for.
 */
@Service
public class TokenAuthenticationService {

    private final UserRepository users;
    private final KeycloakUserLinker keycloakUserLinker;
    private final String keycloakClientId;

    public TokenAuthenticationService(
            UserRepository users, KeycloakUserLinker keycloakUserLinker, AppProperties props) {
        this.users = users;
        this.keycloakUserLinker = keycloakUserLinker;
        this.keycloakClientId = props.keycloak().clientId();
    }

    /** A token issued by {@link LocalTokenService}: its subject is the account id. */
    public AppAuthentication fromLocalToken(Jwt jwt) {
        User user = users.findById(parseAccountId(jwt.getSubject()))
                .orElseThrow(() -> new BadCredentialsException("The account of this token no longer exists"));
        return new AppAuthentication(
                new CurrentUser(user.getId(), user.getEmail(), Set.copyOf(user.getRoles()), Source.LOCAL), jwt);
    }

    /** A Keycloak access token: its subject is the Keycloak user id. */
    public AppAuthentication fromKeycloakToken(Jwt jwt) {
        User user;
        try {
            user = keycloakUserLinker.resolve(jwt);
        } catch (DataIntegrityViolationException e) {
            // Right after the first SSO login the web app sends several requests at once and
            // each tries to create the account. The loser of that race finds it on a second look.
            user = keycloakUserLinker.resolve(jwt);
        }
        return new AppAuthentication(
                new CurrentUser(
                        user.getId(), user.getEmail(), KeycloakRoles.of(jwt, keycloakClientId), Source.KEYCLOAK),
                jwt);
    }

    private static UUID parseAccountId(String subject) {
        try {
            return UUID.fromString(subject);
        } catch (IllegalArgumentException | NullPointerException e) {
            throw new BadCredentialsException("The token has no valid subject");
        }
    }
}
