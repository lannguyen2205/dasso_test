package com.dasso.risktracker.user;

import java.time.Instant;
import java.util.Set;
import java.util.UUID;

/** What the API exposes of a {@link User}: everything except the password hash. */
public record UserView(
        UUID id,
        String email,
        String displayName,
        boolean emailVerified,
        boolean hasPassword,
        boolean linkedSso,
        String keycloakUserId,
        Set<String> roles,
        Instant createdAt) {

    public static UserView of(User user) {
        return new UserView(
                user.getId(),
                user.getEmail(),
                user.getDisplayName(),
                user.isEmailVerified(),
                user.getPasswordHash() != null,
                user.isLinkedSso(),
                user.getKeycloakUserId(),
                Set.copyOf(user.getRoles()),
                user.getCreatedAt());
    }
}
