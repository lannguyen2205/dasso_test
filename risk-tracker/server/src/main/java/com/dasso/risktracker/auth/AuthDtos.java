package com.dasso.risktracker.auth;

import com.dasso.risktracker.user.UserView;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.time.Instant;
import java.util.Set;

/** Request and response bodies of {@link AuthController}. */
public final class AuthDtos {

    private AuthDtos() {}

    public record RegisterRequest(
            @NotBlank @Email String email,
            @NotBlank @Size(min = 6, max = 64) String password,
            @Size(max = 100) String displayName) {}

    public record VerifyEmailRequest(
            @NotBlank @Email String email,
            @NotBlank @Pattern(regexp = "\\d{6}", message = "must be 6 digits") String otp) {}

    public record ResendVerificationRequest(@NotBlank @Email String email) {}

    public record LoginRequest(@NotBlank String email, @NotBlank String password) {}

    public record Tokens(String accessToken, String tokenType, long expiresIn) {}

    /** {@code otpCode} is only filled in when {@code app.auth.expose-otp} is on (mock mode). */
    public record OtpIssued(String message, String email, long expiresInMinutes, String otpCode) {}

    public record AuthResult(String message, UserView user, Tokens tokens) {}

    /** How the backend sees the caller: its account here, and the token it presented. */
    public record Profile(UserView user, String authSource, Set<String> sessionRoles, TokenInfo token) {}

    public record TokenInfo(String issuer, String subject, String sessionId, Instant expiresAt) {}
}
