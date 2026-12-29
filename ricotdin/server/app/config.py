"""Settings read from the environment (and `.env`), with local-dev defaults.

Same idea as server-a's `AppDefaults`: no hard-coded URLs in services or routers.
"""

import os
from dataclasses import dataclass, field
from urllib.parse import quote

from dotenv import load_dotenv

load_dotenv()


def _env(name: str, default: str = "") -> str:
    return os.getenv(name, default).strip()


def _env_bool(name: str, default: bool) -> bool:
    value = os.getenv(name)
    if value is None:
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


def _env_list(name: str, default: str = "") -> list[str]:
    return [item.strip() for item in _env(name, default).split(",") if item.strip()]


@dataclass(frozen=True)
class Settings:
    app_name: str = "DaSSO Backend Ricotdin"
    service_id: str = "ricotdin-server"
    port: int = int(_env("PORT", "4004"))

    # Frontend origin: used for CORS and as the redirect target of the Keycloak set-password email
    client_origin: str = _env("CLIENT_ORIGIN", "http://localhost:3004")
    cors_origins: list[str] = field(
        default_factory=lambda: _env_list("CORS_ORIGINS", _env("CLIENT_ORIGIN", "http://localhost:3004"))
    )

    # SQLite by default so the mock runs without a database server.
    # For Supabase/PostgreSQL: postgresql+psycopg://user:pass@host:5432/postgres
    database_url: str = _env("DATABASE_URL", "sqlite:///./ricotdin.db")
    db_schema: str = _env("DB_SCHEMA", "ricotdin")

    # Local (email/password) accounts get HS256 tokens signed with these secrets
    # Local-dev defaults only; HS256 wants at least 32 bytes
    jwt_secret: str = _env("JWT_SECRET", "ricotdin_local_dev_access_secret_change_me")
    jwt_refresh_secret: str = _env("JWT_REFRESH_SECRET", "ricotdin_local_dev_refresh_secret_change_me")
    jwt_issuer: str = "ricotdin-server"
    access_token_ttl_seconds: int = 3600
    refresh_token_ttl_seconds: int = 7 * 24 * 3600

    otp_ttl_seconds: int = 300
    # Mock convenience (same as server-a): return the OTP in the API response so the UI can show it.
    # Turn off anywhere real emails matter.
    expose_otp_in_response: bool = _env_bool("EXPOSE_OTP_IN_RESPONSE", True)

    # Keycloak
    keycloak_url: str = _env("KEYCLOAK_URL", "http://localhost:8080").rstrip("/")
    # Issuer as written in the tokens = the URL the *browser* uses for Keycloak.
    # Only differs from KEYCLOAK_URL when the server reaches Keycloak through another host (e.g. Docker).
    keycloak_public_url: str = _env("KEYCLOAK_PUBLIC_URL", _env("KEYCLOAK_URL", "http://localhost:8080")).rstrip("/")
    keycloak_realm: str = _env("KEYCLOAK_REALM", "dasso")
    keycloak_client_id: str = _env("KEYCLOAK_CLIENT_ID", "ricotdin")
    # Clients (`azp` claim) whose tokens this API accepts. Empty = any client of the realm.
    keycloak_allowed_clients: list[str] = field(default_factory=lambda: _env_list("KEYCLOAK_ALLOWED_CLIENTS"))
    # This backend's own service-account client; the front-end signs in with KEYCLOAK_CLIENT_ID.
    keycloak_admin_client_id: str = _env("KEYCLOAK_ADMIN_CLIENT_ID", "ricotdin-backend")
    keycloak_admin_client_secret: str = _env("KEYCLOAK_ADMIN_CLIENT_SECRET")
    set_password_link_lifespan_seconds: int = 43200  # 12 hours

    # Email: Gmail (GMAIL_USER + GMAIL_APP_PASSWORD) or any SMTP server. None set = print to console.
    gmail_user: str = _env("GMAIL_USER")
    gmail_app_password: str = _env("GMAIL_APP_PASSWORD")
    smtp_host: str = _env("SMTP_HOST")
    smtp_port: int = int(_env("SMTP_PORT", "587"))
    smtp_user: str = _env("SMTP_USER")
    smtp_pass: str = _env("SMTP_PASS")
    smtp_secure: bool = _env_bool("SMTP_SECURE", False)

    cookie_secure: bool = _env("ENV", "development") == "production"


settings = Settings()


def avatar_url(seed: str) -> str:
    return f"https://api.dicebear.com/7.x/bottts/png?seed={quote(seed)}"
