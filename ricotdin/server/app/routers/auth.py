from fastapi import APIRouter, Request, Response

from ..config import settings
from ..deps import CurrentPrincipal, DbSession, LocalPrincipal
from ..responses import Codes, ok
from ..schemas import LoginRequest, RefreshTokenRequest, RegisterRequest, ResendVerificationRequest, VerifyEmailRequest
from ..services import auth as service

router = APIRouter(prefix="/api/v1/auth", tags=["Authentication"])

REFRESH_COOKIE = "refresh_token"


@router.post("/register", status_code=201, summary="Register new account with Email (triggers OTP verification)")
def register(dto: RegisterRequest, db: DbSession):
    return ok(service.register(db, dto), Codes.REGISTER_SUCCESSFUL)


@router.post("/verify-email", summary="Verify registered email with 6-digit OTP code")
def verify_email(dto: VerifyEmailRequest, db: DbSession):
    return ok(service.verify_email(db, dto), Codes.EMAIL_VERIFIED_SUCCESSFUL)


@router.post("/resend-verification", summary="Resend OTP verification code to registered email")
def resend_verification(dto: ResendVerificationRequest, db: DbSession):
    return ok(service.resend_verification(db, dto), Codes.VERIFICATION_EMAIL_SENT)


@router.post("/login", summary="Login with verified Email (or username) and Password")
def login(dto: LoginRequest, response: Response, db: DbSession):
    data = service.login(db, dto)
    response.set_cookie(
        REFRESH_COOKIE,
        data["tokens"]["refreshToken"],
        httponly=True,
        secure=settings.cookie_secure,
        samesite="lax",
        max_age=settings.refresh_token_ttl_seconds,
    )
    return ok(data, Codes.LOGIN_SUCCESSFUL)


@router.post("/logout", summary="Logout: clears the refresh-token cookie")
def logout(response: Response):
    # Stateless JWT: nothing to revoke server-side (same as server-a)
    response.delete_cookie(REFRESH_COOKIE)
    return ok({"message": "Logout successful"}, Codes.LOGOUT_SUCCESSFUL)


@router.post("/refresh", summary="Refresh access token with refresh token (body or cookie)")
def refresh(request: Request, db: DbSession, dto: RefreshTokenRequest | None = None):
    token = (dto.refreshToken if dto else None) or request.cookies.get(REFRESH_COOKIE)
    return ok(service.refresh_token(db, token), Codes.TOKEN_REFRESHED)


@router.post(
    "/keycloak-account",
    summary="Create a Keycloak user from the current local account and email a set-password link",
)
def create_keycloak_account(principal: LocalPrincipal, db: DbSession):
    data = service.create_keycloak_account(db, principal)
    if data["isLinkedSSO"]:
        code = Codes.KEYCLOAK_ALREADY_LINKED
    elif data["created"]:
        code = Codes.KEYCLOAK_USER_CREATED
    else:
        code = Codes.KEYCLOAK_PASSWORD_EMAIL_SENT
    return ok(data, code)


@router.get("/me", summary="Current user profile: local token or Keycloak SSO token")
def me(principal: CurrentPrincipal, db: DbSession):
    return ok(service.get_profile(db, principal), Codes.PROFILE_FETCHED)
