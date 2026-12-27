"""Passwords and the HS256 tokens issued to local (email/password) accounts."""

import time
from typing import Any, Literal

import bcrypt
import jwt

from .config import settings
from .models import User
from .responses import ApiError, Codes

TokenType = Literal["access", "refresh"]
LOCAL_ALGORITHM = "HS256"


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode(), bcrypt.gensalt(rounds=10)).decode()


def verify_password(password: str, password_hash: str) -> bool:
    try:
        return bcrypt.checkpw(password.encode(), password_hash.encode())
    except ValueError:
        return False


def _secret(token_type: TokenType) -> str:
    return settings.jwt_secret if token_type == "access" else settings.jwt_refresh_secret


def generate_tokens(user: User) -> dict[str, Any]:
    now = int(time.time())
    base = {
        "sub": user.id,
        "email": user.email,
        "username": user.username,
        "roles": list(user.roles or []),
        "iss": settings.jwt_issuer,
        "iat": now,
    }
    access = jwt.encode(
        {**base, "typ": "access", "exp": now + settings.access_token_ttl_seconds},
        _secret("access"),
        algorithm=LOCAL_ALGORITHM,
    )
    refresh = jwt.encode(
        {**base, "typ": "refresh", "exp": now + settings.refresh_token_ttl_seconds},
        _secret("refresh"),
        algorithm=LOCAL_ALGORITHM,
    )
    return {
        "accessToken": access,
        "refreshToken": refresh,
        "expiresIn": settings.access_token_ttl_seconds,
        "tokenType": "Bearer",
    }


def decode_local_token(token: str, token_type: TokenType) -> dict[str, Any]:
    """Verifies signature, expiry, issuer and token type. Raises ApiError(401)."""
    try:
        claims = jwt.decode(
            token,
            _secret(token_type),
            algorithms=[LOCAL_ALGORITHM],
            issuer=settings.jwt_issuer,
            options={"require": ["exp", "sub"]},
        )
    except jwt.ExpiredSignatureError:
        raise ApiError(401, Codes.TOKEN_EXPIRED, "Access token has expired") from None
    except jwt.PyJWTError:
        raise ApiError(401, Codes.INVALID_TOKEN, f"Invalid or expired {token_type} token") from None
    if claims.get("typ") != token_type:
        raise ApiError(401, Codes.INVALID_TOKEN, f"Not a {token_type} token")
    return claims
