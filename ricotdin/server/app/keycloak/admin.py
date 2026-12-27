"""Keycloak Admin REST API with a service-account token (client_credentials grant of a
confidential client holding realm-management `manage-users`). Port of server-a's
KeycloakAdminService. Never expose these credentials to the browser.
"""

import logging

import httpx

from ..config import settings
from ..responses import ApiError, Codes

logger = logging.getLogger(__name__)


class KeycloakUserExists(ApiError):
    def __init__(self, email: str):
        super().__init__(409, Codes.KEYCLOAK_USER_ALREADY_EXISTS, f"Keycloak user with email {email} already exists")


class KeycloakAdmin:
    def __init__(self, *, server_url: str, realm: str, client_id: str, client_secret: str):
        self.base_url = server_url.rstrip("/")
        self.realm = realm
        self.client_id = client_id
        self.client_secret = client_secret

    def _request(self, method: str, url: str, **kwargs) -> httpx.Response:
        try:
            return httpx.request(method, url, timeout=10, **kwargs)
        except httpx.HTTPError as err:
            logger.error("Keycloak unreachable at %s: %s", url, err)
            raise ApiError(503, Codes.KEYCLOAK_UNAVAILABLE, "Keycloak server is unreachable") from None

    def _admin_token(self) -> str:
        if not self.client_secret:
            raise ApiError(
                503, Codes.KEYCLOAK_UNAVAILABLE, "KEYCLOAK_ADMIN_CLIENT_SECRET is not configured on the server"
            )
        res = self._request(
            "POST",
            f"{self.base_url}/realms/{self.realm}/protocol/openid-connect/token",
            data={"grant_type": "client_credentials", "client_id": self.client_id, "client_secret": self.client_secret},
        )
        if res.status_code != 200:
            logger.error("Keycloak token request failed: %s %s", res.status_code, res.text)
            raise ApiError(
                503, Codes.KEYCLOAK_UNAVAILABLE, "Could not obtain Keycloak admin token (check client id/secret)"
            )
        return res.json()["access_token"]

    def _headers(self) -> dict[str, str]:
        return {"Authorization": f"Bearer {self._admin_token()}"}

    @property
    def _users_url(self) -> str:
        return f"{self.base_url}/admin/realms/{self.realm}/users"

    def create_user(self, *, email: str, email_verified: bool, first_name: str | None = None) -> str | None:
        """Creates a realm user (no password) and returns its id. Raises KeycloakUserExists on 409."""
        email = email.strip().lower()
        payload = {"username": email, "email": email, "emailVerified": email_verified, "enabled": True}
        if first_name:
            payload["firstName"] = first_name
        res = self._request("POST", self._users_url, headers=self._headers(), json=payload)
        if res.status_code == 409:
            raise KeycloakUserExists(email)
        if res.status_code != 201:
            logger.error("Keycloak create user failed: %s %s", res.status_code, res.text)
            raise ApiError(503, Codes.KEYCLOAK_UNAVAILABLE, f"Keycloak rejected user creation (HTTP {res.status_code})")
        # The new user's URL comes back in the Location header: .../users/{id}
        location = res.headers.get("location")
        return location.rsplit("/", 1)[-1] if location else None

    def find_user_id_by_email(self, email: str) -> str | None:
        res = self._request(
            "GET",
            self._users_url,
            headers=self._headers(),
            params={"email": email.strip().lower(), "exact": "true"},
        )
        if res.status_code != 200:
            raise ApiError(503, Codes.KEYCLOAK_UNAVAILABLE, f"Keycloak user lookup failed (HTTP {res.status_code})")
        users = res.json()
        return users[0]["id"] if users else None

    def has_password(self, user_id: str) -> bool:
        """True once the user has a password credential (finished the set-password link)."""
        res = self._request("GET", f"{self._users_url}/{user_id}/credentials", headers=self._headers())
        if res.status_code != 200:
            raise ApiError(
                503, Codes.KEYCLOAK_UNAVAILABLE, f"Keycloak credentials lookup failed (HTTP {res.status_code})"
            )
        return any(c.get("type") == "password" for c in res.json())

    def send_set_password_email(
        self, user_id: str, *, client_id: str, redirect_uri: str, lifespan_seconds: int
    ) -> None:
        """Emails the user a link to set a password (UPDATE_PASSWORD). Needs SMTP on the realm."""
        res = self._request(
            "PUT",
            f"{self._users_url}/{user_id}/execute-actions-email",
            headers=self._headers(),
            params={"client_id": client_id, "redirect_uri": redirect_uri, "lifespan": str(lifespan_seconds)},
            json=["UPDATE_PASSWORD"],
        )
        if res.status_code != 204:
            logger.error("Keycloak execute-actions-email failed: %s %s", res.status_code, res.text)
            message = (
                "Keycloak could not send the email (is SMTP configured on the realm?)"
                if res.status_code == 500
                else f"Keycloak rejected the email request (HTTP {res.status_code})"
            )
            raise ApiError(503, Codes.KEYCLOAK_EMAIL_FAILED, message)


keycloak_admin = KeycloakAdmin(
    server_url=settings.keycloak_url,
    realm=settings.keycloak_realm,
    client_id=settings.keycloak_admin_client_id,
    client_secret=settings.keycloak_admin_client_secret,
)
