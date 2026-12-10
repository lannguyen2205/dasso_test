import os
import sys
import tempfile
from pathlib import Path

# Settings are read at import time: point the app at a throwaway SQLite file first
_db_dir = tempfile.mkdtemp(prefix="ricotdin-test-")
os.environ["DATABASE_URL"] = f"sqlite:///{Path(_db_dir) / 'test.db'}"
os.environ["EXPOSE_OTP_IN_RESPONSE"] = "true"
os.environ["KEYCLOAK_URL"] = "http://keycloak.test"
os.environ["KEYCLOAK_REALM"] = "dasso"
for name in ("GMAIL_USER", "GMAIL_APP_PASSWORD", "SMTP_HOST", "KEYCLOAK_ALLOWED_CLIENTS"):
    os.environ.pop(name, None)

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402


@pytest.fixture(scope="session")
def client():
    with TestClient(app) as c:  # runs the lifespan: create tables + seed testuser
        yield c
