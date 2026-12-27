"""Verifies Keycloak access tokens sent by the frontend (`useAuth().fetch` / `getToken()`).

Unlike server-a's JwtStrategy, which only base64-decodes the payload, the signature is checked
against the realm's public keys (JWKS), plus expiry, issuer and the client (`azp`).
"""

from dataclasses import dataclass, field
from functools import cached_property
from typing import Any

import jwt
from jwt import PyJWKClient

from ..config import settings
from ..responses import ApiError, Codes

# Keycloak adds these to every user; same filter as @dassoauth/auth on the frontend
_BUILTIN_ROLES = {"offline_access", "uma_authorization"}


@dataclass(frozen=True)
class KeycloakPrincipal:
    id: str
    username: str | None
    email: str | None
    email_verified: bool | None
    display_name: str | None
    roles: list[str]
    client_roles: list[str]
    client_id: str | None
    session_id: str | None
    claims: dict[str, Any] = field(repr=False)


class KeycloakTokenVerifier:
    def __init__(
        self,
        *,
        server_url: str,
        realm: str,
        issuer_url: str | None = None,
        allowed_clients: list[str] | None = None,
        client_id: str | None = None,
    ):
        self.jwks_url = f"{server_url}/realms/{realm}/protocol/openid-connect/certs"
        self.issuer = f"{issuer_url or server_url}/realms/{realm}"
        self.allowed_clients = allowed_clients or []
        # Client whose roles are reported as `client_roles`
        self.client_id = client_id

    @cached_property
    def _jwks(self) -> PyJWKClient:
        # Keys are cached; an unknown `kid` (key rotation) triggers a refetch
        return PyJWKClient(self.jwks_url, cache_keys=True, lifespan=3600, timeout=5)

    def verify(self, token: str) -> KeycloakPrincipal:
        try:
            signing_key = self._jwks.get_signing_key_from_jwt(token)
        except jwt.PyJWKClientConnectionError:
            raise ApiError(503, Codes.KEYCLOAK_UNAVAILABLE, "Keycloak server is unreachable (JWKS)") from None
        except jwt.PyJWTError:
            raise ApiError(401, Codes.INVALID_TOKEN, "Token was not signed by a key of this realm") from None

        try:
            claims = jwt.decode(
                token,
                signing_key.key,
                algorithms=["RS256", "RS384", "RS512", "ES256", "ES384", "ES512", "PS256"],
                issuer=self.issuer,
                # Keycloak access tokens carry aud="account" (or nothing): the client is in `azp`
                options={"verify_aud": False, "require": ["exp", "iat", "sub"]},
            )
        except jwt.ExpiredSignatureError:
            raise ApiError(401, Codes.TOKEN_EXPIRED, "Access token has expired") from None
        except jwt.InvalidIssuerError:
            raise ApiError(401, Codes.INVALID_TOKEN, f"Token issuer is not {self.issuer}") from None
        except jwt.PyJWTError as err:
            raise ApiError(401, Codes.INVALID_TOKEN, f"Invalid Keycloak token: {err}") from None

        if claims.get("typ", "Bearer") != "Bearer":
            raise ApiError(401, Codes.INVALID_TOKEN, "Not an access token")

        azp = claims.get("azp")
        if self.allowed_clients and azp not in self.allowed_clients:
            raise ApiError(403, Codes.ACCESS_DENIED, f"Tokens of client '{azp}' are not accepted by this API")

        return self._to_principal(claims)

    def _to_principal(self, claims: dict[str, Any]) -> KeycloakPrincipal:
        realm_roles = (claims.get("realm_access") or {}).get("roles") or []
        roles = [r for r in realm_roles if r not in _BUILTIN_ROLES and not r.startswith("default-roles-")]
        client_roles = []
        if self.client_id:
            client_roles = ((claims.get("resource_access") or {}).get(self.client_id) or {}).get("roles") or []
        return KeycloakPrincipal(
            id=claims["sub"],
            username=claims.get("preferred_username"),
            email=claims.get("email"),
            email_verified=claims.get("email_verified"),
            display_name=claims.get("name") or claims.get("preferred_username") or claims.get("email"),
            roles=roles,
            client_roles=list(client_roles),
            client_id=claims.get("azp"),
            session_id=claims.get("sid"),
            claims=claims,
        )


keycloak_verifier = KeycloakTokenVerifier(
    server_url=settings.keycloak_url,
    issuer_url=settings.keycloak_public_url,
    realm=settings.keycloak_realm,
    allowed_clients=settings.keycloak_allowed_clients,
    client_id=settings.keycloak_client_id,
)
