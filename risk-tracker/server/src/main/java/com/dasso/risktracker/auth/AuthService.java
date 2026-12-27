package com.dasso.risktracker.auth;

import com.dasso.risktracker.auth.AuthDtos.AuthResult;
import com.dasso.risktracker.auth.AuthDtos.LoginRequest;
import com.dasso.risktracker.auth.AuthDtos.OtpIssued;
import com.dasso.risktracker.auth.AuthDtos.Profile;
import com.dasso.risktracker.auth.AuthDtos.RegisterRequest;
import com.dasso.risktracker.auth.AuthDtos.ResendVerificationRequest;
import com.dasso.risktracker.auth.AuthDtos.TokenInfo;
import com.dasso.risktracker.auth.AuthDtos.VerifyEmailRequest;
import com.dasso.risktracker.common.ApiException;
import com.dasso.risktracker.common.ResponseCodes;
import com.dasso.risktracker.config.AppProperties;
import com.dasso.risktracker.keycloak.KeycloakLinkService;
import com.dasso.risktracker.user.Emails;
import com.dasso.risktracker.user.User;
import com.dasso.risktracker.user.UserRepository;
import com.dasso.risktracker.user.UserView;
import java.security.SecureRandom;
import java.time.Instant;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

/** Local accounts: registration with email OTP verification, and email + password login. */
@Service
public class AuthService {

    private static final Logger log = LoggerFactory.getLogger(AuthService.class);

    private final UserRepository users;
    private final EmailOtpRepository otps;
    private final PasswordEncoder passwordEncoder;
    private final LocalTokenService tokens;
    private final KeycloakLinkService keycloakLinks;
    private final AppProperties.Auth settings;
    private final SecureRandom random = new SecureRandom();

    public AuthService(
            UserRepository users,
            EmailOtpRepository otps,
            PasswordEncoder passwordEncoder,
            LocalTokenService tokens,
            KeycloakLinkService keycloakLinks,
            AppProperties props) {
        this.users = users;
        this.otps = otps;
        this.passwordEncoder = passwordEncoder;
        this.tokens = tokens;
        this.keycloakLinks = keycloakLinks;
        this.settings = props.auth();
    }

    @Transactional
    public OtpIssued register(RegisterRequest request) {
        String email = Emails.normalize(request.email());
        User user = users.findByEmail(email).orElse(null);
        if (user != null && user.isEmailVerified()) {
            throw new ApiException(
                    HttpStatus.CONFLICT,
                    ResponseCodes.EMAIL_ALREADY_EXISTS,
                    "An account with this email address already exists");
        }

        String displayName = StringUtils.hasText(request.displayName())
                ? request.displayName().trim()
                : email.substring(0, email.indexOf('@'));
        // Registering again before verifying simply restarts the registration.
        if (user == null) {
            user = new User(email, displayName);
        } else {
            user.setDisplayName(displayName);
        }
        user.setPasswordHash(passwordEncoder.encode(request.password()));
        user = users.save(user);

        return issueOtp(
                user, "Verification OTP code sent to your email. Please verify to activate your account.");
    }

    // The failed-attempt counter must be saved even though the request ends in an error.
    @Transactional(noRollbackFor = ApiException.class)
    public AuthResult verifyEmail(VerifyEmailRequest request) {
        User user = users.findByEmail(Emails.normalize(request.email())).orElse(null);
        if (user != null && user.isEmailVerified()) {
            throw new ApiException(
                    HttpStatus.BAD_REQUEST,
                    ResponseCodes.EMAIL_ALREADY_VERIFIED,
                    "This email address is already verified. You can log in directly.");
        }
        EmailOtp otp = user == null ? null : otps.findById(user.getId()).orElse(null);
        if (otp == null
                || otp.getExpiresAt().isBefore(Instant.now())
                || otp.getAttempts() >= settings.maxOtpAttempts()) {
            throw invalidOtp();
        }
        if (!passwordEncoder.matches(request.otp(), otp.getCodeHash())) {
            otp.recordFailedAttempt();
            throw invalidOtp();
        }

        otps.delete(otp);
        user.setEmailVerified(true);
        return new AuthResult(
                "Email successfully verified. Account is now active.", UserView.of(user), tokens.issue(user));
    }

    @Transactional
    public OtpIssued resendVerification(ResendVerificationRequest request) {
        User user = users.findByEmail(Emails.normalize(request.email()))
                .orElseThrow(() -> new ApiException(
                        HttpStatus.NOT_FOUND, ResponseCodes.USER_NOT_FOUND, "No account found with this email"));
        if (user.isEmailVerified()) {
            throw new ApiException(
                    HttpStatus.BAD_REQUEST,
                    ResponseCodes.EMAIL_ALREADY_VERIFIED,
                    "This email address is already verified. You can log in directly.");
        }
        return issueOtp(user, "A new verification OTP code has been sent to your email");
    }

    @Transactional
    public AuthResult login(LoginRequest request) {
        User user = users.findByEmail(Emails.normalize(request.email())).orElse(null);
        // Accounts created by a Keycloak login have no password and can only use SSO.
        if (user == null
                || user.getPasswordHash() == null
                || !passwordEncoder.matches(request.password(), user.getPasswordHash())) {
            throw new ApiException(
                    HttpStatus.UNAUTHORIZED, ResponseCodes.INVALID_CREDENTIALS, "Invalid email or password");
        }
        if (!user.isEmailVerified()) {
            throw new ApiException(
                    HttpStatus.UNAUTHORIZED,
                    ResponseCodes.EMAIL_NOT_VERIFIED,
                    "Email has not been verified yet. Please verify your email before logging in.");
        }
        keycloakLinks.refreshLink(user);
        return new AuthResult("Login successful", UserView.of(user), tokens.issue(user));
    }

    @Transactional
    public Profile profile(AppAuthentication authentication) {
        CurrentUser current = authentication.getPrincipal();
        User user = users.findById(current.id())
                .orElseThrow(() ->
                        new ApiException(HttpStatus.NOT_FOUND, ResponseCodes.USER_NOT_FOUND, "User not found"));
        keycloakLinks.refreshLink(user);

        Jwt jwt = authentication.getCredentials();
        return new Profile(
                UserView.of(user),
                current.source().name().toLowerCase(),
                current.roles(),
                new TokenInfo(
                        jwt.getClaimAsString("iss"),
                        jwt.getSubject(),
                        jwt.getClaimAsString("sid"),
                        jwt.getExpiresAt()));
    }

    private OtpIssued issueOtp(User user, String message) {
        String code = String.format("%06d", random.nextInt(1_000_000));
        otps.save(new EmailOtp(
                user.getId(), passwordEncoder.encode(code), Instant.now().plus(settings.otpTtl())));

        // A real app emails the code here. This mock has no mail server, so in mock mode the
        // code goes to the log and into the response instead.
        if (settings.exposeOtp()) {
            log.info("[mock] Email verification OTP for {}: {}", user.getEmail(), code);
        }
        return new OtpIssued(
                message, user.getEmail(), settings.otpTtl().toMinutes(), settings.exposeOtp() ? code : null);
    }

    private static ApiException invalidOtp() {
        return new ApiException(
                HttpStatus.BAD_REQUEST, ResponseCodes.INVALID_OTP, "Invalid or expired verification OTP code");
    }
}
