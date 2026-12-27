"""A real local database for every test. Run `supabase start` first."""

import json
import subprocess

import pytest
from fastapi.testclient import TestClient

from app.database import database
from app.main import app

URL = "http://127.0.0.1:26421"  # fixed on purpose: tests must never reach a hosted project
api = TestClient(app)


@pytest.fixture(scope="session")
def local_keys():
    status = subprocess.run(  # noqa: S602 - fixed command; Windows needs the shell
        "supabase status -o json",  # noqa: S607
        shell=True,
        capture_output=True,
        text=True,
        encoding="utf-8",
    ).stdout
    keys = json.loads(status[status.index("{") :]) if "{" in status else {}
    assert keys.get("API_URL") == URL, "Run `supabase start` first"
    return keys


@pytest.fixture(autouse=True)
def environment(monkeypatch, local_keys):
    monkeypatch.setenv("SUPABASE_URL", URL)
    monkeypatch.setenv("SUPABASE_SECRET_KEY", local_keys["SECRET_KEY"])
    monkeypatch.setenv("LINK_SECRET", "test-only")
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)  # tests never call the real service


made = []  # requests these tests opened


@pytest.fixture(autouse=True)
def leave_nothing_behind(environment):
    """Left-over calls would count against today's limit for whoever tries the site here."""
    yield
    if made:
        database().table("requests").delete().in_("id", made).execute()
        made.clear()


def opened():
    code = api.post("/api/requests").json()["link_code"]
    made.append(code.partition(".")[0])
    return {"Authorization": f"Bearer {code}"}, code.partition(".")[0]
