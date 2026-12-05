import os

# Must be set before the app (and its engine) is imported.
os.environ["DATABASE_URL"] = os.environ.get(
    "TEST_DATABASE_URL", "postgresql+psycopg://imarah:imarah@localhost:5433/imarah_m3_test"
)
os.environ["WEATHER_ENABLED"] = "false"
os.environ["ALERT_CLEAR_AFTER_S"] = "0"
os.environ["DEVICE_ID"] = "node-1"
os.environ["DEVICE_KEY"] = "test-device-key"
os.environ["ADMIN_EMAIL"] = "admin@test.local"
os.environ["ADMIN_PASSWORD"] = "admin-pass-123"
os.environ["JWT_SECRET"] = "test-secret-test-secret-test-secret"

from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.db import engine
from app.main import app

DEVICE_HEADERS = {"X-Device-Key": "test-device-key"}


@pytest.fixture(scope="session", autouse=True)
def _schema():
    cfg = Config(str(Path(__file__).resolve().parents[1] / "alembic.ini"))
    cfg.attributes["database_url"] = os.environ["DATABASE_URL"]
    with engine.begin() as conn:
        conn.execute(text("DROP SCHEMA public CASCADE; CREATE SCHEMA public;"))
    command.upgrade(cfg, "head")


@pytest.fixture(autouse=True)
def _clean():
    with engine.begin() as conn:
        conn.execute(
            text("TRUNCATE alerts, readings, weather, devices, users RESTART IDENTITY CASCADE")
        )


@pytest.fixture
def client():
    with TestClient(app) as c:  # runs lifespan: creates admin + device
        yield c


@pytest.fixture
def authed(client):
    r = client.post(
        "/api/auth/login", json={"email": "admin@test.local", "password": "admin-pass-123"}
    )
    assert r.status_code == 200
    return client


def post_reading(client, **values):
    body = {"device_id": "node-1", **values}
    return client.post("/api/readings", json=body, headers=DEVICE_HEADERS)
