package com.dasso.risktracker.auth;

import com.dasso.risktracker.auth.AuthDtos.AuthResult;
import com.dasso.risktracker.auth.AuthDtos.LoginRequest;
import com.dasso.risktracker.auth.AuthDtos.OtpIssued;
import com.dasso.risktracker.auth.AuthDtos.Profile;
import com.dasso.risktracker.auth.AuthDtos.RegisterRequest;
import com.dasso.risktracker.auth.AuthDtos.ResendVerificationRequest;
import com.dasso.risktracker.auth.AuthDtos.VerifyEmailRequest;
import com.dasso.risktracker.auth.CurrentUser.Source;
import com.dasso.risktracker.common.ApiException;
import com.dasso.risktracker.common.ApiResponse;
import com.dasso.risktracker.common.ResponseCodes;
import com.dasso.risktracker.keycloak.KeycloakLinkService;
import com.dasso.risktracker.keycloak.KeycloakLinkService.LinkResult;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Same routes as the auth API of server-a / server-b. Which ones are public: SecurityConfig. */
@RestController
@RequestMapping("/api/v1/auth")
public class AuthController {

    private final AuthService auth;
    private final KeycloakLinkService keycloakLinks;

    public AuthController(AuthService auth, KeycloakLinkService keycloakLinks) {
        this.auth = auth;
        this.keycloakLinks = keycloakLinks;
    }

    @PostMapping("/register")
    @ResponseStatus(HttpStatus.CREATED)
    ApiResponse.Success<OtpIssued> register(@Valid @RequestBody RegisterRequest request) {
        return ApiResponse.ok(ResponseCodes.REGISTER_SUCCESSFUL, auth.register(request));
    }

    @PostMapping("/verify-email")
    ApiResponse.Success<AuthResult> verifyEmail(@Valid @RequestBody VerifyEmailRequest request) {
        return ApiResponse.ok(ResponseCodes.EMAIL_VERIFIED_SUCCESSFUL, auth.verifyEmail(request));
    }

    @PostMapping("/resend-verification")
    ApiResponse.Success<OtpIssued> resendVerification(@Valid @RequestBody ResendVerificationRequest request) {
        return ApiResponse.ok(ResponseCodes.VERIFICATION_EMAIL_SENT, auth.resendVerification(request));
    }

    @PostMapping("/login")
    ApiResponse.Success<AuthResult> login(@Valid @RequestBody LoginRequest request) {
        return ApiResponse.ok(ResponseCodes.LOGIN_SUCCESSFUL, auth.login(request));
    }

    /** Works with either kind of bearer token: this server's own, or a Keycloak access token. */
    @GetMapping("/me")
    ApiResponse.Success<Profile> me(AppAuthentication authentication) {
        return ApiResponse.ok(ResponseCodes.PROFILE_FETCHED, auth.profile(authentication));
    }

    /** Creates a Keycloak user for the logged-in local account and emails a set-password link. */
    @PostMapping("/keycloak-account")
    ApiResponse.Success<LinkResult> createKeycloakAccount(AppAuthentication authentication) {
        CurrentUser user = authentication.getPrincipal();
        if (user.source() != Source.LOCAL) {
            throw new ApiException(
                    HttpStatus.FORBIDDEN,
                    ResponseCodes.FORBIDDEN,
                    "Only a session of a local account can create its Keycloak user");
        }
        LinkResult result = keycloakLinks.createKeycloakAccount(user.id());
        String code = result.linkedSso()
                ? ResponseCodes.KEYCLOAK_ALREADY_LINKED
                : result.created() ? ResponseCodes.KEYCLOAK_USER_CREATED : ResponseCodes.KEYCLOAK_PASSWORD_EMAIL_SENT;
        return ApiResponse.ok(code, result);
    }
}
