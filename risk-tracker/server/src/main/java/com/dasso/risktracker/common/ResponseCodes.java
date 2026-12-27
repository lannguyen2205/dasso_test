package com.dasso.risktracker.common;

/** Same code values as server-a / server-b, so the web apps can handle every backend alike. */
public final class ResponseCodes {

    private ResponseCodes() {}

    public static final String SUCCESS = "success";
    public static final String SERVER_ERROR = "server_error";
    public static final String VALIDATION_ERROR = "validation_error";
    public static final String NOT_FOUND = "not_found";
    public static final String CONFLICT = "conflict";
    public static final String UNAUTHORIZED = "unauthorized";
    public static final String FORBIDDEN = "forbidden";

    public static final String REGISTER_SUCCESSFUL = "register_successful";
    public static final String LOGIN_SUCCESSFUL = "login_successful";
    public static final String INVALID_CREDENTIALS = "invalid_credentials";
    public static final String EMAIL_ALREADY_EXISTS = "email_already_exists";
    public static final String USER_NOT_FOUND = "user_not_found";
    public static final String INVALID_TOKEN = "invalid_token";

    public static final String VERIFICATION_EMAIL_SENT = "verification_email_sent";
    public static final String EMAIL_VERIFIED_SUCCESSFUL = "email_verified_successful";
    public static final String EMAIL_ALREADY_VERIFIED = "email_already_verified";
    public static final String EMAIL_NOT_VERIFIED = "email_not_verified";
    public static final String INVALID_OTP = "invalid_otp";

    public static final String PROFILE_FETCHED = "profile_fetched";

    public static final String KEYCLOAK_USER_CREATED = "keycloak_user_created";
    public static final String KEYCLOAK_UNAVAILABLE = "keycloak_unavailable";
    public static final String KEYCLOAK_PASSWORD_EMAIL_SENT = "keycloak_password_email_sent";
    public static final String KEYCLOAK_ALREADY_LINKED = "keycloak_already_linked";
    public static final String KEYCLOAK_EMAIL_FAILED = "keycloak_email_failed";
}
