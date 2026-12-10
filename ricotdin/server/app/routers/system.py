from datetime import UTC, datetime

from fastapi import APIRouter

from ..config import settings
from ..responses import ok

router = APIRouter(tags=["System"])


def _now() -> str:
    return datetime.now(UTC).isoformat()


@router.get("/", summary="Welcome message")
def hello():
    return ok(f"{settings.app_name} is running smoothly!")


@router.get("/health", summary="Service health check")
def health():
    return ok({"status": "healthy", "service": settings.service_id, "appName": settings.app_name, "timestamp": _now()})


@router.get("/api/v1/auth/status", summary="Backend status for Ricotdin")
def status():
    return ok(
        {
            "service": settings.app_name,
            "serviceId": settings.service_id,
            "status": "active",
            "authMethods": ["email_otp_verification", "password_login", "jwt_bearer", "keycloak_sso_bearer"],
            "keycloak": {"url": settings.keycloak_public_url, "realm": settings.keycloak_realm},
            "port": settings.port,
            "timestamp": _now(),
        }
    )
