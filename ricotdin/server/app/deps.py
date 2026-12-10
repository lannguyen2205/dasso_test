"""FastAPI dependencies: the version of server-a's JwtAuthGuard / RolesGuard.

A protected route accepts either token:
- HS256 token issued by this server (local email/password account), or
- Keycloak access token (user logged in through DaSSO SSO on the frontend).

Use the `Annotated` aliases in route signatures: `db: DbSession`, `principal: CurrentPrincipal`.
"""

from dataclasses import dataclass, field
from typing import Annotated, Any, Literal

import jwt
from fastapi import Depends
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from .config import avatar_url
from .database import get_db
from .keycloak.token_verifier import keycloak_verifier
from .responses import ApiError, Codes
from .security import LOCAL_ALGORITHM, decode_local_token

DbSession = Annotated[Session, Depends(get_db)]


@dataclass
class Principal:
    id: str
    source: Literal["local", "keycloak_sso"]
    email: str | None = None
    username: str | None = None
    display_name: str | None = None
    roles: list[str] = field(default_factory=list)
    client_id: str | None = None
    session_id: str | None = None
    claims: dict[str, Any] = field(default_factory=dict, repr=False)

    def as_profile(self) -> dict[str, Any]:
        """Profile for an SSO user that has no local account (same shape as server-a)."""
        username = self.username or self.id
        return {
            "id": self.id,
            "email": self.email or "",
            "username": username,
            "displayName": self.display_name or self.email or "DaSSO User",
            "roles": self.roles,
            "isEmailVerified": True,
            "source": self.source,
            "clientId": self.client_id,
            "sessionId": self.session_id,
            "avatarUrl": avatar_url(username),
        }


# auto_error=False: we raise our own envelope error. Also adds the "Authorize" button to /api/docs.
_bearer = HTTPBearer(auto_error=False, description="Local JWT or Keycloak access token")


def bearer_token(credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)]) -> str:
    if credentials is None or not credentials.credentials.strip():
        raise ApiError(401, Codes.UNAUTHORIZED, "Missing Bearer token in Authorization header")
    return credentials.credentials.strip()


def get_current_principal(token: Annotated[str, Depends(bearer_token)]) -> Principal:
    try:
        alg = jwt.get_unverified_header(token).get("alg")
    except jwt.PyJWTError:
        raise ApiError(401, Codes.INVALID_TOKEN, "Invalid JWT token format") from None

    # Each branch pins its own algorithms, so the header cannot pick a weaker check
    if alg == LOCAL_ALGORITHM:
        claims = decode_local_token(token, "access")
        return Principal(
            id=claims["sub"],
            source="local",
            email=claims.get("email"),
            username=claims.get("username"),
            roles=list(claims.get("roles") or []),
            claims=claims,
        )

    kc = keycloak_verifier.verify(token)
    return Principal(
        id=kc.id,
        source="keycloak_sso",
        email=kc.email,
        username=kc.username,
        display_name=kc.display_name,
        roles=kc.roles + [r for r in kc.client_roles if r not in kc.roles],
        client_id=kc.client_id,
        session_id=kc.session_id,
        claims=kc.claims,
    )


CurrentPrincipal = Annotated[Principal, Depends(get_current_principal)]


def require_local_principal(principal: CurrentPrincipal) -> Principal:
    if principal.source != "local":
        raise ApiError(401, Codes.INVALID_TOKEN, "Access token is invalid or was not issued by this server")
    return principal


LocalPrincipal = Annotated[Principal, Depends(require_local_principal)]


def require_roles(*roles: str):
    """`Depends(require_roles("admin"))`: at least one of the roles (server-a's RolesGuard)."""

    def checker(principal: CurrentPrincipal) -> Principal:
        if not any(role in principal.roles for role in roles):
            raise ApiError(403, Codes.ACCESS_DENIED, f"Access denied: requires one of [{', '.join(roles)}]")
        return principal

    return checker
