package com.dasso.risktracker.config;

import java.time.Duration;
import org.springframework.boot.context.properties.ConfigurationProperties;

/** The {@code app.*} settings of application.yml, where each one is documented. */
@ConfigurationProperties("app")
public record AppProperties(String clientOrigin, Auth auth, Jwt jwt, Keycloak keycloak) {

    public record Auth(boolean exposeOtp, Duration otpTtl, int maxOtpAttempts, boolean seedTestUser) {}

    public record Jwt(String issuer, String secret, Duration ttl) {}

    public record Keycloak(String issuerUri, String jwkSetUri, String clientId, Admin admin) {}

    public record Admin(
            String url, String realm, String clientId, String clientSecret, Duration setPasswordLinkLifespan) {}
}
