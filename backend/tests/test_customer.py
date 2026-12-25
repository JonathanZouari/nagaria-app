"""The customer's path against a real local database. Run `supabase start` first."""

import json
import subprocess
from concurrent.futures import ThreadPoolExecutor

import httpx
import pytest
from fastapi.testclient import TestClient

from app.customer import current_request
from app.database import database
from app.main import app

URL = "http://127.0.0.1:56421"  # fixed on purpose: tests must never reach a hosted project
CONTACT = {
    "contact_name": "לקוח לדוגמה",
    "phone": "050-5550101",
    "city": "חיפה",
    "floor": 3,
    "has_elevator": False,
}
api = TestClient(app)


@pytest.fixture(scope="module")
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


def opened():
    code = api.post("/api/requests").json()["link_code"]
    return {"Authorization": f"Bearer {code}"}, code.partition(".")[0]


def patch(me, **change):
    return api.patch("/api/requests/me/draft", json=change, headers=me)


def rows(table, request_id):
    return database().table(table).select("*").eq("request_id", request_id).execute().data


def test_config_never_shows_costs():
    reply = api.get("/api/config")
    assert reply.status_code == 200
    assert len(reply.json()["items"]) == 17
    assert reply.json()["price_visible"] is False
    assert "price" not in reply.text.replace("price_visible", "")
    assert "rate" not in reply.text


def test_a_new_draft_can_be_reopened_with_its_link():
    me, _ = opened()
    reply = api.get("/api/requests/me", headers=me).json()
    assert reply["status"] == "draft"
    assert reply["draft"]["wardrobes"][0]["width_mm"] == 2000


def test_a_link_opens_only_its_own_request():
    (mine, my_id), (_, other_id) = opened(), opened()
    signature = mine["Authorization"].partition(".")[2]
    for code in ["", "Bearer x", f"Bearer {my_id}", f"Bearer {other_id}.{signature}", "Bearer א.ב"]:
        reply = api.get("/api/requests/me", headers={"Authorization": code.encode()})
        assert (reply.status_code, reply.json()["error"]["code"]) == (401, "bad_link")


def test_a_replaced_link_stops_working():
    me, request_id = opened()
    database().table("requests").update({"link_version": 2}).eq("id", request_id).execute()
    assert api.get("/api/requests/me", headers=me).status_code == 401


@pytest.mark.parametrize(
    ("width", "sections"),
    [(2200, 2), (2450, 2), (2451, 2), (2452, 3), (3000, 3), (3668, 3), (1300, 2)],
)
def test_a_new_width_adjusts_sections_and_doors(width, sections):
    me, _ = opened()
    reply = patch(me, width_mm=width).json()
    w = reply["draft"]["wardrobes"][0]
    assert sum(s["width_mm"] for s in w["sections"]) + (sections + 1) * 17 == width
    assert len(w["sections"]) == sections
    assert len(w["fronts"]) == w["door_count"] >= 2
    assert {"width_mm", "sections"} <= set(reply["changed"])
    assert api.get("/api/requests/me", headers=me).json()["draft"] == reply["draft"]


def test_a_narrow_wardrobe_drops_a_section():
    me, _ = opened()
    patch(me, type="hinged")
    reply = patch(me, width_mm=450)
    assert reply.status_code == 200
    assert len(reply.json()["draft"]["wardrobes"][0]["sections"]) == 1


def test_changing_the_type_changes_the_door_hardware():
    me, _ = opened()
    w = patch(me, type="hinged").json()["draft"]["wardrobes"][0]
    assert (w["type"], w["hardware"]["door"]) == ("hinged", "hinge-basic")


@pytest.mark.parametrize(
    ("change", "code", "field"),
    [
        ({"height_mm": 9000}, "out_of_range", "height_mm"),
        ({"back": {"item_id": "gold"}}, "unavailable_item", "back"),
        ({"width_mm": "2000"}, "invalid", "width_mm"),
        ({"width_mm": 40}, "out_of_range", "width_mm"),
        ({"price": 1}, "invalid", "price"),
        ({"name": "a\u0000b"}, "invalid", "name"),
        ({"back": {"item_id": "x" * 61}}, "invalid", "back.item_id"),
    ],
)
def test_a_bad_change_is_explained_and_not_saved(change, code, field):
    me, _ = opened()
    before = api.get("/api/requests/me", headers=me).json()
    reply = patch(me, **change)
    assert reply.status_code == 422
    assert (reply.json()["error"]["code"], reply.json()["error"]["field"]) == (code, field)
    assert api.get("/api/requests/me", headers=me).json() == before


@pytest.fixture
def stale():
    """The request as it was read just before someone else changed it."""

    def pretend(me, request_id, **other_change):
        fields = "id,status,draft_design,link_version,last_activity_at"
        old = database().table("requests").select(fields).eq("id", request_id).execute().data[0]
        assert patch(me, **other_change).status_code == 200
        app.dependency_overrides[current_request] = lambda: old

    yield pretend
    app.dependency_overrides.clear()


def test_a_stale_change_does_not_erase_a_newer_one(stale):
    me, request_id = opened()
    stale(me, request_id, height_mm=2300)
    reply = patch(me, depth_mm=620)
    assert (reply.status_code, reply.json()["error"]["code"]) == (409, "changed_meanwhile")
    app.dependency_overrides.clear()
    w = api.get("/api/requests/me", headers=me).json()["draft"]["wardrobes"][0]
    assert (w["height_mm"], w["depth_mm"]) == (2300, 600)


def test_a_price_for_an_older_draft_is_not_sent(stale):
    me, request_id = opened()
    stale(me, request_id, height_mm=2300)
    reply = api.post("/api/requests/me/submit", json=CONTACT, headers=me)
    assert (reply.status_code, reply.json()["error"]["code"]) == (409, "changed_meanwhile")
    assert rows("quotes", request_id) == []


def test_changes_at_the_same_moment_are_never_lost():
    me, _ = opened()
    with ThreadPoolExecutor(4) as pool:
        jobs = [
            pool.submit(patch, me, **c)
            for c in [{"height_mm": 2300}, {"depth_mm": 620}, {"name": "חדר"}, {"width_mm": 1900}]
        ]
    w = api.get("/api/requests/me", headers=me).json()["draft"]["wardrobes"][0]
    for job in jobs:
        reply = job.result()
        assert reply.status_code in (200, 409)
        if reply.status_code == 200:
            saved = reply.json()
            field = saved["changed"][0]
            assert w[field] == saved["draft"]["wardrobes"][0][field]


def test_no_price_is_shown_before_the_carpenter_approves_prices():
    me, _ = opened()
    reply = api.post("/api/requests/me/confirm", headers=me)
    assert (reply.status_code, reply.json()) == (200, {"price_range": None})


def test_an_approved_price_list_shows_a_range():
    settings = database().table("settings")
    settings.update({"prices_approved_at": "2026-01-01T00:00:00Z"}).eq("id", 1).execute()
    try:
        me, _ = opened()
        low, high = api.post("/api/requests/me/confirm", headers=me).json()["price_range"]
        assert 0 < low < high
    finally:
        database().table("settings").update({"prices_approved_at": None}).eq("id", 1).execute()


def test_sending_saves_the_version_the_quote_and_the_log():
    me, request_id = opened()
    reply = api.post("/api/requests/me/submit", json=CONTACT, headers=me)
    assert (reply.status_code, reply.json()) == (200, {"status": "waiting_carpenter", "version": 1})
    [quote] = rows("quotes", request_id)
    lines = database().table("quote_lines").select("*").eq("quote_id", quote["id"]).execute().data
    cost = sum(line["amount"] for line in lines)
    saved = database().table("requests").select("*").eq("id", request_id).execute().data[0]
    assert {k: saved[k] for k in CONTACT} == CONTACT
    assert quote["vat_amount"] == pytest.approx(quote["subtotal"] * quote["vat_rate"], abs=0.01)
    assert quote["range_low"] < quote["total"] < quote["range_high"]
    assert quote["subtotal"] == pytest.approx(cost * (1 + quote["markup_rate"]), abs=0.01)
    assert len(rows("design_versions", request_id)) == len(rows("request_events", request_id)) == 1


def test_a_sent_request_is_locked():
    me, request_id = opened()
    api.post("/api/requests/me/submit", json=CONTACT, headers=me)
    for reply in [
        api.post("/api/requests/me/submit", json=CONTACT, headers=me),
        api.post("/api/requests/me/confirm", headers=me),
        patch(me, height_mm=2300),
    ]:
        assert (reply.status_code, reply.json()["error"]["code"]) == (409, "already_submitted")
    assert len(rows("quotes", request_id)) == 1


def test_sending_twice_at_once_creates_one_quote():
    me, request_id = opened()
    with ThreadPoolExecutor(2) as pool:
        send = lambda _: api.post("/api/requests/me/submit", json=CONTACT, headers=me)  # noqa: E731
        codes = sorted(r.status_code for r in pool.map(send, range(2)))
    assert codes == [200, 409]
    assert len(rows("quotes", request_id)) == 1


@pytest.mark.parametrize("bad", [{"phone": "abc"}, {"contact_name": "  "}, {"floor": None}])
def test_missing_contact_details_are_refused(bad):
    me, request_id = opened()
    reply = api.post("/api/requests/me/submit", json={**CONTACT, **bad}, headers=me)
    assert (reply.status_code, reply.json()["error"]["field"]) == (422, next(iter(bad)))
    assert rows("quotes", request_id) == []


def test_empty_notes_do_not_block_sending():
    me, _ = opened()
    reply = api.post("/api/requests/me/submit", json={**CONTACT, "customer_notes": " "}, headers=me)
    assert reply.status_code == 200


def test_the_public_key_reaches_nothing(local_keys):
    headers = {
        "apikey": local_keys["ANON_KEY"],
        "Authorization": f"Bearer {local_keys['ANON_KEY']}",
    }
    for table in [
        "settings",
        "catalog_items",
        "requests",
        "design_versions",
        "quotes",
        "quote_lines",
        "request_events",
    ]:
        assert httpx.get(f"{URL}/rest/v1/{table}", headers=headers).status_code == 401, table
    body = {"p_request": None, "p_contact": {}, "p_design": {}, "p_quote": {}}
    reply = httpx.post(f"{URL}/rest/v1/rpc/submit_request", headers=headers, json=body)
    assert reply.status_code == 401


def test_nothing_is_saved_when_links_cannot_be_made(monkeypatch):
    monkeypatch.delenv("LINK_SECRET")

    def count():
        return database().table("requests").select("id", count="exact").execute().count

    before = count()
    assert api.post("/api/requests").json()["error"]["code"] == "not_configured"
    assert count() == before


def test_a_price_list_without_a_needed_item_is_explained():
    items = database().table("catalog_items")
    items.update({"active": False}).eq("hardware_kind", "rail").execute()
    try:
        assert api.post("/api/requests").json()["error"]["code"] == "not_configured"
    finally:
        items = database().table("catalog_items")
        items.update({"active": True}).eq("hardware_kind", "rail").execute()


def test_an_unknown_address_uses_the_same_error_format():
    assert api.get("/api/nothing").json()["error"]["code"] == "not_found"


def test_without_a_database_the_customer_gets_a_clear_message(monkeypatch):
    monkeypatch.delenv("SUPABASE_URL")
    reply = api.post("/api/requests")
    assert (reply.status_code, reply.json()["error"]["code"]) == (503, "not_configured")
