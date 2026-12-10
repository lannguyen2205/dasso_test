import time
import uuid
from types import SimpleNamespace

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa

from app.keycloak.admin import keycloak_admin
from app.keycloak.token_verifier import keycloak_verifier

ISSUER = "http://keycloak.test/realms/dasso"


def _login(client, email="testuser@example.com", password="Test@123"):
    return client.post("/api/v1/auth/login", json={"email": email, "password": password})


def _bearer(token):
    return {"Authorization": f"Bearer {token}"}


def test_health(client):
    body = client.get("/health").json()
    assert body["success"] is True
    assert body["data"]["status"] == "healthy"


def test_seeded_user_can_login_and_call_me(client):
    res = _login(client)
    body = res.json()
    assert res.status_code == 200, body
    assert body["code"] == "login_successful"
    assert "passwordHash" not in body["data"]["user"]
    assert "refresh_token" in res.cookies

    me = client.get("/api/v1/auth/me", headers=_bearer(body["data"]["tokens"]["accessToken"])).json()
    assert me["code"] == "profile_fetched"
    assert me["data"]["email"] == "testuser@example.com"
    assert me["data"]["roles"] == ["user", "admin"]


def test_login_by_username(client):
    assert _login(client, email="testuser").status_code == 200


def test_wrong_password(client):
    res = _login(client, password="wrong-password")
    assert res.status_code == 401
    assert res.json()["error"]["code"] == "invalid_credentials"


def test_validation_error_envelope(client):
    res = client.post("/api/v1/auth/register", json={"email": "not-an-email", "password": "1"})
    body = res.json()
    assert res.status_code == 400
    assert body["success"] is False
    assert body["error"]["code"] == "validation_error"


def test_unknown_fields_rejected(client):
    res = client.post("/api/v1/auth/login", json={"email": "a@b.c", "password": "123456", "admin": True})
    assert res.status_code == 400


def test_register_verify_flow(client):
    email = f"user-{uuid.uuid4().hex[:8]}@example.com"
    reg = client.post(
        "/api/v1/auth/register", json={"email": email, "password": "Secret123", "displayName": "Nguyễn A"}
    )
    assert reg.status_code == 201, reg.json()
    otp = reg.json()["data"]["otpCode"]

    # Not verified yet
    res = _login(client, email=email, password="Secret123")
    assert res.status_code == 401
    assert res.json()["error"]["code"] == "email_not_verified"

    # Wrong OTP
    bad = client.post(
        "/api/v1/auth/verify-email", json={"email": email, "otp": "000000" if otp != "000000" else "111111"}
    )
    assert bad.json()["error"]["code"] == "invalid_otp"

    # Resend gives a new OTP; the first one stays valid until it expires
    resent = client.post("/api/v1/auth/resend-verification", json={"email": email}).json()
    assert resent["code"] == "verification_email_sent"

    ok = client.post("/api/v1/auth/verify-email", json={"email": email, "otp": otp}).json()
    assert ok["code"] == "email_verified_successful"
    assert ok["data"]["user"]["isEmailVerified"] is True
    assert ok["data"]["tokens"]["accessToken"]

    # OTP is single-use; account is now verified
    again = client.post("/api/v1/auth/verify-email", json={"email": email, "otp": otp})
    assert again.status_code == 400
    assert (
        client.post("/api/v1/auth/resend-verification", json={"email": email}).json()["error"]["code"]
        == "email_already_verified"
    )
    assert _login(client, email=email, password="Secret123").status_code == 200

    # Registering a verified email again conflicts
    dup = client.post("/api/v1/auth/register", json={"email": email, "password": "Secret123"})
    assert dup.status_code == 409
    assert dup.json()["error"]["code"] == "email_already_exists"


def test_refresh_token_from_body_and_cookie(client):
    tokens = _login(client).json()["data"]["tokens"]
    res = client.post("/api/v1/auth/refresh", json={"refreshToken": tokens["refreshToken"]})
    assert res.json()["code"] == "token_refreshed"
    # cookie set by /login
    assert client.post("/api/v1/auth/refresh").json()["code"] == "token_refreshed"
    # an access token is not a refresh token
    bad = client.post("/api/v1/auth/refresh", json={"refreshToken": tokens["accessToken"]})
    assert bad.status_code == 401


def test_refresh_token_cannot_be_used_as_access_token(client):
    refresh = _login(client).json()["data"]["tokens"]["refreshToken"]
    assert client.get("/api/v1/auth/me", headers=_bearer(refresh)).status_code == 401


def test_me_requires_token(client):
    res = client.get("/api/v1/auth/me")
    assert res.status_code == 401
    assert res.json()["error"]["code"] == "unauthorized"


def test_forged_local_token_rejected(client):
    forged = jwt.encode(
        {"sub": "x", "typ": "access", "iss": "ricotdin-server", "exp": int(time.time()) + 60},
        "guess",
        algorithm="HS256",
    )
    res = client.get("/api/v1/auth/me", headers=_bearer(forged))
    assert res.status_code == 401
    assert res.json()["error"]["code"] == "invalid_token"


def test_users_crud(client):
    headers = _bearer(_login(client).json()["data"]["tokens"]["accessToken"])
    name = f"crud{uuid.uuid4().hex[:6]}"
    created = client.post(
        "/api/v1/users",
        headers=headers,
        json={"username": name, "email": f"{name}@example.com", "password": "Secret123", "firstName": "Crud"},
    )
    assert created.status_code == 201, created.json()
    user_id = created.json()["data"]["id"]

    # password is hashed, so the created user can log in
    assert _login(client, email=name, password="Secret123").status_code == 200

    listed = client.get("/api/v1/users", headers=headers, params={"search": name}).json()["data"]
    assert [u["id"] for u in listed] == [user_id]

    updated = client.patch(f"/api/v1/users/{user_id}", headers=headers, json={"firstName": "New", "lastName": "Name"})
    assert updated.json()["data"]["displayName"] == "New Name"

    assert client.delete(f"/api/v1/users/{user_id}", headers=headers).json()["code"] == "user_deleted"
    assert client.get(f"/api/v1/users/{user_id}", headers=headers).status_code == 404
    assert client.get("/api/v1/users").status_code == 401


def test_require_roles():
    from app.deps import Principal, require_roles
    from app.responses import ApiError

    check = require_roles("admin", "editor")
    assert check(Principal(id="1", source="local", roles=["editor"])).id == "1"
    with pytest.raises(ApiError) as err:
        check(Principal(id="2", source="local", roles=["user"]))
    assert err.value.status == 403


# ---------- Keycloak SSO tokens ----------


@pytest.fixture
def realm_key(monkeypatch):
    """Stands in for the realm's JWKS endpoint with a local RSA key."""
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    fake_jwks = SimpleNamespace(get_signing_key_from_jwt=lambda _token: SimpleNamespace(key=key.public_key()))
    monkeypatch.setitem(keycloak_verifier.__dict__, "_jwks", fake_jwks)
    return key


def _kc_token(key, **overrides):
    now = int(time.time())
    claims = {
        "sub": str(uuid.uuid4()),
        "iss": ISSUER,
        "iat": now,
        "exp": now + 300,
        "typ": "Bearer",
        "azp": "app-ricotdin",
        "sid": "session-123",
        "preferred_username": "ssouser",
        "email": "sso-only@example.com",
        "name": "SSO User",
        "realm_access": {"roles": ["default-roles-dasso", "offline_access", "editor"]},
        "resource_access": {"app-ricotdin": {"roles": ["viewer"]}},
        **overrides,
    }
    return jwt.encode(claims, key, algorithm="RS256", headers={"kid": "test"})


def test_keycloak_token_without_local_account(client, realm_key):
    res = client.get("/api/v1/auth/me", headers=_bearer(_kc_token(realm_key)))
    body = res.json()
    assert res.status_code == 200, body
    assert body["data"]["source"] == "keycloak_sso"
    assert body["data"]["sessionId"] == "session-123"
    assert body["data"]["roles"] == ["editor", "viewer"]


def test_keycloak_token_maps_to_local_account_by_email(client, realm_key):
    token = _kc_token(realm_key, email="testuser@example.com")
    data = client.get("/api/v1/auth/me", headers=_bearer(token)).json()["data"]
    assert data["username"] == "testuser"
    assert data["source"] == "keycloak_sso"


def test_keycloak_token_checks(client, realm_key):
    expired = _kc_token(realm_key, exp=int(time.time()) - 10)
    assert client.get("/api/v1/auth/me", headers=_bearer(expired)).json()["error"]["code"] == "token_expired"

    other_realm = _kc_token(realm_key, iss="http://keycloak.test/realms/other")
    assert client.get("/api/v1/auth/me", headers=_bearer(other_realm)).status_code == 401

    other_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    assert client.get("/api/v1/auth/me", headers=_bearer(_kc_token(other_key))).status_code == 401


def test_keycloak_allowed_clients(client, realm_key, monkeypatch):
    monkeypatch.setattr(keycloak_verifier, "allowed_clients", ["app-ricotdin"])
    assert client.get("/api/v1/auth/me", headers=_bearer(_kc_token(realm_key))).status_code == 200
    res = client.get("/api/v1/auth/me", headers=_bearer(_kc_token(realm_key, azp="app-a")))
    assert res.status_code == 403


def test_keycloak_account_needs_local_token(client, realm_key):
    res = client.post("/api/v1/auth/keycloak-account", headers=_bearer(_kc_token(realm_key)))
    assert res.status_code == 401


# ---------- Keycloak account linking (admin API mocked) ----------


def test_create_keycloak_account(client, monkeypatch):
    email = f"link-{uuid.uuid4().hex[:8]}@example.com"
    otp = client.post("/api/v1/auth/register", json={"email": email, "password": "Secret123"}).json()["data"]["otpCode"]
    token = client.post("/api/v1/auth/verify-email", json={"email": email, "otp": otp}).json()["data"]["tokens"][
        "accessToken"
    ]

    state = {"has_password": False, "emails": 0}
    monkeypatch.setattr(keycloak_admin, "create_user", lambda **_kw: "kc-123")
    monkeypatch.setattr(keycloak_admin, "has_password", lambda _id: state["has_password"])
    monkeypatch.setattr(
        keycloak_admin, "send_set_password_email", lambda *_a, **_kw: state.update(emails=state["emails"] + 1)
    )

    first = client.post("/api/v1/auth/keycloak-account", headers=_bearer(token)).json()
    assert first["code"] == "keycloak_user_created"
    assert first["data"]["passwordEmailSent"] is True
    assert state["emails"] == 1

    # User finished the set-password link: next call reports linked, no new email
    state["has_password"] = True
    second = client.post("/api/v1/auth/keycloak-account", headers=_bearer(token)).json()
    assert second["code"] == "keycloak_already_linked"
    assert state["emails"] == 1

    me = client.get("/api/v1/auth/me", headers=_bearer(token)).json()["data"]
    assert me["isLinkedSSO"] is True
    assert me["keycloakUserId"] == "kc-123"
