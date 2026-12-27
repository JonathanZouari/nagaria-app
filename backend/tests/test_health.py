import httpx
import pytest
from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)
URL = "https://example.supabase.co"


@pytest.fixture(autouse=True)
def clean_env(monkeypatch):
    for name in ("SUPABASE_URL", "SUPABASE_SECRET_KEY", "RAILWAY_ENVIRONMENT_NAME"):
        monkeypatch.delenv(name, raising=False)


def configure(monkeypatch, reply):
    monkeypatch.setenv("SUPABASE_URL", URL)
    monkeypatch.setenv("SUPABASE_SECRET_KEY", "test-only")
    monkeypatch.setattr(httpx, "get", reply)


def test_works_before_a_database_exists(monkeypatch):
    monkeypatch.setenv("RAILWAY_ENVIRONMENT_NAME", "development")
    reply = client.get("/api/health")
    assert reply.status_code == 200
    assert reply.json()["database"] == "not_configured"
    assert reply.json()["environment"] == "development"


def test_reports_a_working_database(monkeypatch):
    seen = {}

    def answer(url, headers, timeout):
        seen.update(url=url, **headers)
        return httpx.Response(200)

    configure(monkeypatch, answer)
    assert client.get("/api/health").json()["database"] == "ok"
    assert seen == {"url": f"{URL}/rest/v1/", "apikey": "test-only"}


def raise_timeout(*_, **__):
    raise httpx.ConnectTimeout("slow")


@pytest.mark.parametrize("reply", [raise_timeout, lambda *_, **__: httpx.Response(401)])
def test_database_failure_is_503_and_leaks_nothing(monkeypatch, reply):
    configure(monkeypatch, reply)
    result = client.get("/api/health")
    assert result.status_code == 503
    assert "test-only" not in result.text and URL not in result.text


def test_half_configured_database_is_an_error(monkeypatch):
    monkeypatch.setenv("SUPABASE_URL", URL)
    assert client.get("/api/health").status_code == 503
