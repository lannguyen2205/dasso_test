"""Port of server-a's AuthService."""

import logging
import secrets
import time
from datetime import timedelta
from typing import Any

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from ..config import avatar_url, settings
from ..database import utcnow
from ..deps import Principal
from ..keycloak.admin import KeycloakUserExists, keycloak_admin
from ..models import EmailOtp, User
from ..responses import ApiError, Codes
from ..schemas import LoginRequest, RegisterRequest, ResendVerificationRequest, VerifyEmailRequest
from ..security import decode_local_token, generate_tokens, hash_password, verify_password
from .email import send_verification_email

logger = logging.getLogger(__name__)

TEST_USER_EMAIL = "testuser@example.com"


def seed_test_user(db: Session) -> None:
    """Same default account as server-a: testuser@example.com / Test@123 (roles user, admin)."""
    if db.scalar(select(User).where(User.email == TEST_USER_EMAIL)):
        return
    db.add(
        User(
            email=TEST_USER_EMAIL,
            username="testuser",
            display_name="Test User",
            password_hash=hash_password("Test@123"),
            avatar_url=avatar_url("testuser"),
            is_email_verified=True,
            email_verified_at=utcnow(),
            roles=["user", "admin"],
        )
    )
    db.commit()
    logger.info("Default test user seeded: %s", TEST_USER_EMAIL)


def _issue_otp(db: Session, email: str) -> dict[str, Any]:
    otp = f"{secrets.randbelow(900000) + 100000}"
    db.add(EmailOtp(email=email, otp_code=otp, expires_at=utcnow() + timedelta(seconds=settings.otp_ttl_seconds)))
    db.commit()
    return {"otp": otp, "expiresInMinutes": settings.otp_ttl_seconds // 60}


def _otp_fields(issued: dict[str, Any]) -> dict[str, Any]:
    fields = {"expiresInMinutes": issued["expiresInMinutes"]}
    if settings.expose_otp_in_response:
        fields["otpCode"] = issued["otp"]
    return fields


def register(db: Session, dto: RegisterRequest) -> dict[str, Any]:
    email = dto.email.strip().lower()
    existing = db.scalar(select(User).where(User.email == email))
    if existing and existing.is_email_verified:
        raise ApiError(409, Codes.EMAIL_ALREADY_EXISTS, "An account with this email address already exists")

    username = (dto.username or "").strip().lower() or email.split("@")[0] or f"user_{int(time.time())}"
    owner = db.scalar(select(User).where(User.username == username))
    if owner and owner.email != email:
        raise ApiError(409, Codes.USERNAME_ALREADY_EXISTS, "An account with this username already exists")

    display_name = (dto.displayName or "").strip() or username
    if existing:
        # Unverified account registered again: take the new password / name
        user = existing
        user.password_hash = hash_password(dto.password)
        user.display_name = display_name
    else:
        user = User(
            email=email,
            username=username,
            display_name=display_name,
            password_hash=hash_password(dto.password),
            avatar_url=avatar_url(username),
            is_email_verified=False,
            roles=["user"],
        )
        db.add(user)
    db.commit()

    issued = _issue_otp(db, email)
    send_verification_email(email, issued["otp"], display_name)
    return {
        "message": "Verification OTP code sent to your email. Please verify to activate your account.",
        "email": email,
        **_otp_fields(issued),
        "user": user.to_public(),
    }


def verify_email(db: Session, dto: VerifyEmailRequest) -> dict[str, Any]:
    email = dto.email.strip().lower()
    record = db.scalar(
        select(EmailOtp)
        .where(
            EmailOtp.email == email,
            EmailOtp.otp_code == dto.otp.strip(),
            EmailOtp.is_used.is_(False),
            EmailOtp.expires_at > utcnow(),
        )
        .order_by(EmailOtp.created_at.desc())
    )
    if not record:
        raise ApiError(400, Codes.INVALID_OTP, "Invalid or expired verification OTP code")

    user = db.scalar(select(User).where(User.email == email))
    if not user:
        raise ApiError(404, Codes.USER_NOT_FOUND, "User account not found")

    record.is_used = True
    user.is_email_verified = True
    user.email_verified_at = utcnow()
    db.commit()

    return {
        "message": "Email successfully verified. Account is now active.",
        "user": user.to_public(),
        "tokens": generate_tokens(user),
    }


def resend_verification(db: Session, dto: ResendVerificationRequest) -> dict[str, Any]:
    email = dto.email.strip().lower()
    user = db.scalar(select(User).where(User.email == email))
    if not user:
        raise ApiError(404, Codes.USER_NOT_FOUND, "No account found with this email")
    if user.is_email_verified:
        raise ApiError(
            400, Codes.EMAIL_ALREADY_VERIFIED, "This email address is already verified. You can log in directly."
        )

    issued = _issue_otp(db, email)
    send_verification_email(email, issued["otp"], user.display_name or user.username)
    return {"message": "A new verification OTP code has been sent to your email", "email": email, **_otp_fields(issued)}


def login(db: Session, dto: LoginRequest) -> dict[str, Any]:
    login_id = dto.login_id
    user = db.scalar(select(User).where(or_(User.email == login_id, User.username == login_id))) if login_id else None
    if not user or not verify_password(dto.password, user.password_hash):
        raise ApiError(401, Codes.INVALID_CREDENTIALS, "Invalid email or password")
    if not user.is_email_verified:
        raise ApiError(
            401,
            Codes.EMAIL_NOT_VERIFIED,
            "Email has not been verified yet. Please verify your email before logging in.",
        )

    tokens = generate_tokens(user)
    refresh_sso_link(db, user)
    return {"message": "Login successful", "user": user.to_public(), "tokens": tokens}


def refresh_token(db: Session, token: str | None) -> dict[str, Any]:
    if not token:
        raise ApiError(401, Codes.INVALID_TOKEN, "Invalid or expired refresh token")
    claims = decode_local_token(token, "refresh")
    user = db.get(User, claims["sub"])
    if not user:
        raise ApiError(401, Codes.INVALID_TOKEN, "User session not found")
    return {"message": "Token refreshed successfully", "tokens": generate_tokens(user)}


def get_profile(db: Session, principal: Principal) -> dict[str, Any]:
    user = db.get(User, principal.id) if principal.source == "local" else None
    # SSO user: use the local account with the same email when there is one
    if not user and principal.email:
        user = db.scalar(select(User).where(User.email == principal.email.strip().lower()))

    if user:
        refresh_sso_link(db, user)
        profile = user.to_public()
        if principal.source == "keycloak_sso":
            profile.update(source="keycloak_sso", sessionId=principal.session_id, clientId=principal.client_id)
        return profile

    if principal.source == "keycloak_sso":
        return principal.as_profile()
    raise ApiError(404, Codes.USER_NOT_FOUND, "User profile not found")


def create_keycloak_account(db: Session, principal: Principal) -> dict[str, Any]:
    """Creates a Keycloak user for the logged-in local account (email taken from the DB,
    never from the client) and emails a set-password link."""
    user = db.get(User, principal.id)
    if not user:
        raise ApiError(404, Codes.USER_NOT_FOUND, "User not found")
    if not user.is_email_verified:
        raise ApiError(401, Codes.EMAIL_NOT_VERIFIED, "Email must be verified before creating a Keycloak account")

    created = True
    try:
        keycloak_user_id = keycloak_admin.create_user(
            email=user.email, email_verified=user.is_email_verified, first_name=user.display_name
        )
        logger.info("Keycloak user created for %s (id: %s)", user.email, keycloak_user_id)
    except KeycloakUserExists:
        # Already there: reuse it so the set-password email can be (re)sent
        created = False
        keycloak_user_id = keycloak_admin.find_user_id_by_email(user.email)

    if not keycloak_user_id:
        raise ApiError(404, Codes.USER_NOT_FOUND, "Keycloak user could not be resolved")

    if user.keycloak_user_id != keycloak_user_id:
        user.keycloak_user_id = keycloak_user_id
        db.commit()

    result = {"keycloakUserId": keycloak_user_id, "email": user.email, "created": created}

    # Password already set on Keycloak (e.g. link finished in another tab): linked, no email
    if refresh_sso_link(db, user):
        return {**result, "isLinkedSSO": True, "passwordEmailSent": False, "passwordEmailError": None}

    # A failed email must not hide the fact that the user now exists
    try:
        keycloak_admin.send_set_password_email(
            keycloak_user_id,
            client_id=settings.keycloak_client_id,
            redirect_uri=f"{settings.client_origin}/",
            lifespan_seconds=settings.set_password_link_lifespan_seconds,
        )
        logger.info("Keycloak set-password email sent to %s", user.email)
        return {**result, "isLinkedSSO": False, "passwordEmailSent": True, "passwordEmailError": None}
    except ApiError as err:
        return {**result, "isLinkedSSO": False, "passwordEmailSent": False, "passwordEmailError": err.message}


def refresh_sso_link(db: Session, user: User) -> bool:
    """Sets is_linked_sso once the linked Keycloak user has a password. Keycloak does not
    notify us when the set-password link is completed, so this is checked lazily (login, /me,
    link button). Never raises: a Keycloak outage must not break local login."""
    if user.is_linked_sso or not user.keycloak_user_id:
        return user.is_linked_sso
    try:
        if keycloak_admin.has_password(user.keycloak_user_id):
            user.is_linked_sso = True
            db.commit()
            logger.info("%s is now linked to Keycloak SSO", user.email)
    except ApiError as err:
        logger.warning("Could not check Keycloak link for %s: %s", user.email, err.message)
    return user.is_linked_sso
