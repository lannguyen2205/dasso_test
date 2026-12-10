"""Response envelope shared with the NestJS servers (server-a / server-b), so the same
frontend code works against any of them:

    success: {"success": true,  "code": "<code>", "data": ...}
    error:   {"success": false, "error": {"code": "<code>", "message": "...", "details": ...}}
"""

from typing import Any


class Codes:
    # General
    SUCCESS = "success"
    SERVER_ERROR = "server_error"
    VALIDATION_ERROR = "validation_error"
    NOT_FOUND = "not_found"
    UNAUTHORIZED = "unauthorized"
    FORBIDDEN = "forbidden"

    # Authentication & registration
    REGISTER_SUCCESSFUL = "register_successful"
    LOGIN_SUCCESSFUL = "login_successful"
    LOGOUT_SUCCESSFUL = "logout_successful"
    TOKEN_REFRESHED = "token_refreshed"
    INVALID_CREDENTIALS = "invalid_credentials"
    EMAIL_ALREADY_EXISTS = "email_already_exists"
    USERNAME_ALREADY_EXISTS = "username_already_exists"
    USER_ALREADY_EXISTS = "user_already_exists"
    USER_NOT_FOUND = "user_not_found"
    INVALID_TOKEN = "invalid_token"
    TOKEN_EXPIRED = "token_expired"
    ACCESS_DENIED = "access_denied"

    # Email verification
    VERIFICATION_EMAIL_SENT = "verification_email_sent"
    EMAIL_VERIFIED_SUCCESSFUL = "email_verified_successful"
    EMAIL_ALREADY_VERIFIED = "email_already_verified"
    EMAIL_NOT_VERIFIED = "email_not_verified"
    INVALID_OTP = "invalid_otp"
    OTP_EXPIRED = "otp_expired"

    # User management
    PROFILE_FETCHED = "profile_fetched"
    PROFILE_UPDATED = "profile_updated"
    USERS_FETCHED = "users_fetched"
    USER_CREATED = "user_created"
    USER_DELETED = "user_deleted"

    # Keycloak admin integration
    KEYCLOAK_USER_CREATED = "keycloak_user_created"
    KEYCLOAK_USER_ALREADY_EXISTS = "keycloak_user_already_exists"
    KEYCLOAK_UNAVAILABLE = "keycloak_unavailable"
    KEYCLOAK_PASSWORD_EMAIL_SENT = "keycloak_password_email_sent"
    KEYCLOAK_ALREADY_LINKED = "keycloak_already_linked"
    KEYCLOAK_EMAIL_FAILED = "keycloak_email_failed"


STATUS_CODES = {
    400: Codes.VALIDATION_ERROR,
    401: Codes.UNAUTHORIZED,
    403: Codes.FORBIDDEN,
    404: Codes.NOT_FOUND,
    409: Codes.USER_ALREADY_EXISTS,
}


class ApiError(Exception):
    """Raise from anywhere; the handler in main.py turns it into the error envelope."""

    def __init__(self, status: int, code: str, message: str, details: Any = None):
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message
        self.details = details


def ok(data: Any = None, code: str = Codes.SUCCESS) -> dict[str, Any]:
    return {"success": True, "code": code, "data": data}


def error_body(code: str, message: str, details: Any = None) -> dict[str, Any]:
    return {"success": False, "error": {"code": code, "message": message, "details": details}}
