package com.dasso.risktracker.user;

import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface UserRepository extends JpaRepository<User, UUID> {

    /** {@code email} must already be lower-case (see {@link Emails#normalize}). */
    Optional<User> findByEmail(String email);

    Optional<User> findByKeycloakUserId(String keycloakUserId);
}
