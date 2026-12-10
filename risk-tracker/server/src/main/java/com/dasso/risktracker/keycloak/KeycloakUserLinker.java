package com.dasso.risktracker.keycloak;

import com.dasso.risktracker.user.Emails;
import com.dasso.risktracker.user.User;
import com.dasso.risktracker.user.UserRepository;
import java.util.Optional;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

/**
 * Maps a Keycloak user to an account of this app, creating or linking the account on the
 * first SSO login ("just-in-time provisioning").
 */
@Service
public class KeycloakUserLinker {

    private static final Logger log = LoggerFactory.getLogger(KeycloakUserLinker.class);

    private final UserRepository users;

    public KeycloakUserLinker(UserRepository users) {
        this.users = users;
    }

    /**
     * @param jwt a Keycloak access token that already passed signature, expiry, issuer and
     *            client validation
     */
    @Transactional
    public User resolve(Jwt jwt) {
        String keycloakUserId = jwt.getSubject();
        String email = jwt.getClaimAsString("email");
        if (!StringUtils.hasText(keycloakUserId) || !StringUtils.hasText(email)) {
            throw new BadCredentialsException(
                    "The Keycloak token has no \"sub\" or \"email\" claim (check the client's default scopes)");
        }
        // Accounts are matched by email below, so an email the user merely typed into Keycloak
        // must never be trusted: it would let them into somebody else's account here.
        if (!Boolean.TRUE.equals(jwt.getClaimAsBoolean("email_verified"))) {
            throw new BadCredentialsException("The email of this Keycloak account has not been verified");
        }

        Optional<User> linked = users.findByKeycloakUserId(keycloakUserId);
        if (linked.isPresent()) {
            User user = linked.get();
            user.setLinkedSso(true); // linked earlier through the Admin API; this login proves it works
            return user;
        }

        String normalizedEmail = Emails.normalize(email);
        User user = users.findByEmail(normalizedEmail).orElse(null);
        if (user == null) {
            user = new User(normalizedEmail, displayNameOf(jwt));
            log.info("Created account for Keycloak user {} ({})", keycloakUserId, normalizedEmail);
        } else {
            if (!user.isEmailVerified()) {
                // Someone registered this email here but never proved they own it. The Keycloak
                // user did, so the account becomes theirs and the unproven password is dropped.
                user.setPasswordHash(null);
            }
            log.info("Linked existing account {} to Keycloak user {}", normalizedEmail, keycloakUserId);
        }
        user.setEmailVerified(true);
        user.setKeycloakUserId(keycloakUserId);
        user.setLinkedSso(true);
        return users.saveAndFlush(user);
    }

    private static String displayNameOf(Jwt jwt) {
        String name = jwt.getClaimAsString("name");
        return StringUtils.hasText(name) ? name : jwt.getClaimAsString("preferred_username");
    }
}
