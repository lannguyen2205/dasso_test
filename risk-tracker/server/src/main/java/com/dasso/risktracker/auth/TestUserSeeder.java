package com.dasso.risktracker.auth;

import com.dasso.risktracker.user.User;
import com.dasso.risktracker.user.UserRepository;
import java.util.Set;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;

/**
 * Seeds the same local test account as server-a / server-b. Its email equals the one of the
 * Keycloak test user in keycloak/realm-dasso.json, so logging in through SSO as "testuser"
 * shows an SSO identity being linked to an existing local account.
 */
@Component
@ConditionalOnProperty("app.auth.seed-test-user")
public class TestUserSeeder implements ApplicationRunner {

    private static final Logger log = LoggerFactory.getLogger(TestUserSeeder.class);
    private static final String EMAIL = "testuser@example.com";
    private static final String PASSWORD = "Test@123";

    private final UserRepository users;
    private final PasswordEncoder passwordEncoder;

    public TestUserSeeder(UserRepository users, PasswordEncoder passwordEncoder) {
        this.users = users;
        this.passwordEncoder = passwordEncoder;
    }

    @Override
    public void run(ApplicationArguments args) {
        if (users.findByEmail(EMAIL).isPresent()) return;

        User user = new User(EMAIL, "Test User");
        user.setPasswordHash(passwordEncoder.encode(PASSWORD));
        user.setEmailVerified(true);
        user.setRoles(Set.of("user", "admin"));
        users.save(user);
        log.info("Seeded local test account {}", EMAIL);
    }
}
