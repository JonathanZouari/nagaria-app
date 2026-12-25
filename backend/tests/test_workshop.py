"""The carpenter's screen, from a new request to an installed wardrobe."""

import pytest

from app import mail
from app.database import database
from tests.conftest import api, opened

CONTACT = {
    "contact_name": "לקוח לדוגמה",
    "phone": "050-5550101",
    "city": "רמת גן",
    "floor": 2,
    "has_elevator": True,
}


@pytest.fixture(autouse=True)
def mails(monkeypatch):
    sent = []
    monkeypatch.setattr(mail, "notify", sent.append)
    return sent


@pytest.fixture
def approved_prices(environment):
    """Leaves the local settings and price list exactly as they were."""
    db = database()
    settings = db.table("settings").select("*").execute().data[0]
    items = db.table("catalog_items").select("*").execute().data
    db.table("settings").update({"prices_approved_at": "2026-01-01"}).eq("id", 1).execute()
    yield settings
    db.table("settings").update(settings).eq("id", 1).execute()
    db.table("catalog_items").upsert(items).execute()


def ok(reply):
    assert reply.is_success, reply.text
    return reply.json()


def code(reply):
    return reply.json()["error"]["code"]


class Job:
    """One submitted request, seen from both sides."""

    def __init__(self):
        self.me, self.id = opened()
        ok(api.post("/api/requests/me/submit", json=CONTACT, headers=self.me))

    @property
    def path(self):
        return f"/api/workshop/requests/{self.id}"

    def see(self):
        return ok(api.get(self.path))

    def quote(self):
        return self.see()["quotes"][-1]

    def send(self):
        quote = self.quote()
        return api.post(f"/api/workshop/quotes/{quote['id']}/send", json={"total": quote["total"]})

    def send_blind(self):
        return api.post(f"/api/workshop/quotes/{self.id}/send", json={"total": 1})

    def customer(self):
        return ok(api.get("/api/requests/me", headers=self.me))

    def decide(self, approve, quote_id=None, note=None):
        quote_id = quote_id or self.customer()["quote"]["id"]
        body = {"quote_id": quote_id, "approve": approve, "note": note}
        return api.post("/api/requests/me/decision", json=body, headers=self.me)

    def move(self, seen, to, **more):
        return api.post(f"{self.path}/status", json={"seen_status": seen, "to": to, **more})

    def measure(self, **change):
        w = self.see()["wardrobe"]
        sizes = {k: w[k] for k in ("width_mm", "height_mm", "depth_mm")}
        return api.post(f"{self.path}/measurements", json={**sizes, **change})


def test_the_whole_way(approved_prices, mails):
    job = Job()
    [card] = [c for c in ok(api.get("/api/workshop/requests"))["requests"] if c["id"] == job.id]
    assert (card["status"], card["contact_name"]) == ("waiting_carpenter", "לקוח לדוגמה")
    assert job.customer()["quote"] is None  # not sent yet
    ok(job.send())
    quote = job.customer()["quote"]
    assert quote["total"] == job.quote()["total"] and not quote["expired"]
    for secret in ["markup", "lines", "discount", "range"]:
        assert secret not in str(quote)
    ok(job.decide(True))
    assert ok(job.measure()) == {"changed": False}
    steps = ["measured", "ready_for_production", "in_production", "ready_to_install", "installed"]
    for seen, to in zip(steps, steps[1:], strict=False):
        ok(job.move(seen, to))
    assert job.see()["request"]["closed_at"]
    assert mails == ["new", "approved"]


def test_a_price_is_not_sent_before_the_price_list_is_approved():
    assert code(Job().send()) == "prices_not_approved"


def test_a_correction_makes_a_new_version_and_locks_the_old_quote(approved_prices):
    job = Job()
    ok(job.send())
    old = job.customer()["quote"]["id"]
    body = {"seen_status": "quote_sent", "seen_version": 1, "change": {"width_mm": 2400}}
    ok(api.post(f"{job.path}/versions", json=body))
    seen = job.see()
    assert [v["reason"] for v in seen["versions"]] == ["customer_sent", "carpenter_edit"]
    assert [q["status"] for q in seen["quotes"]] == ["replaced", "draft"]
    assert seen["wardrobe"]["width_mm"] == 2400
    assert float(seen["quotes"][1]["total"]) > float(seen["quotes"][0]["total"])
    assert code(job.decide(True, old)) == "changed_meanwhile"  # the customer had the old page open
    assert code(api.patch(f"/api/workshop/quotes/{old}", json={})) == "quote_locked"
    assert code(api.post(f"{job.path}/versions", json=body)) == "changed_meanwhile"


def test_an_impossible_correction_is_refused():
    body = {"seen_status": "waiting_carpenter", "seen_version": 1, "change": {"width_mm": 9000}}
    assert api.post(f"{Job().path}/versions", json=body).status_code == 422


def test_lines_extra_line_and_discount(approved_prices):
    job = Job()
    quote = job.quote()
    first, cost = quote["quote_lines"][0], sum(float(x["amount"]) for x in quote["quote_lines"])
    edit = {
        "amounts": {first["position"]: 1000},
        "custom": [{"description": "פירוק ארון ישן", "amount": 300.5}],
        "discount": {"type": "percent", "value": 10},
    }
    url = f"/api/workshop/quotes/{quote['id']}"
    ok(api.patch(url, json=edit))
    after = job.quote()
    want = (cost - float(first["amount"]) + 1300.5) * 1.3 * 0.9
    assert float(after["subtotal"]) == pytest.approx(want, abs=0.02)
    assert float(after["quote_lines"][0]["computed_amount"]) == float(first["amount"])
    assert after["quote_lines"][-1]["description"] == "פירוק ארון ישן"
    # Someone else changed the price since: what is sent is always what was seen.
    assert code(api.post(f"{url}/send", json={"total": quote["total"]})) == "changed_meanwhile"
    big = {"discount": {"type": "amount", "value": 9_000_000}}
    assert code(api.patch(url, json=big)) == "discount_too_big"
    ok(api.patch(url, json={**edit, "discount": None, "custom": []}))
    assert job.quote()["discount_type"] is None


def fix(job, seen="waiting_carpenter", version=1, **change):
    body = {"seen_status": seen, "seen_version": version, "change": change}
    return api.post(f"{job.path}/versions", json=body)


def test_a_price_from_before_the_approval_is_never_sent(approved_prices):
    job = Job()
    settings = ok(api.get("/api/workshop/settings"))
    for extra in ("id", "created_at", "prices_approved_at"):
        settings.pop(extra)
    for approved in (False, True):
        ok(api.put("/api/workshop/settings", json={**settings, "prices_approved": approved}))
    assert job.quote()["outdated"] and code(job.send()) == "old_prices"
    ok(fix(job))  # the same wardrobe, priced again
    ok(api.put("/api/workshop/settings", json={**settings, "prices_approved": True}))
    ok(job.send())  # saving the settings again did not make it old
    ok(job.decide(False, note="מדף נוסף"))
    priced = [q["priced_at"] for q in job.see()["quotes"]]
    assert priced[-1] == priced[-2]  # a copy is as old as its prices


def test_the_discount_and_own_lines_survive_a_correction(approved_prices):
    job = Job()
    edit = {
        "custom": [{"description": "פירוק ארון ישן", "amount": 300}],
        "discount": {"type": "percent", "value": 10},
    }
    ok(api.patch(f"/api/workshop/quotes/{job.quote()['id']}", json=edit))
    before = job.quote()
    ok(fix(job))
    after = job.quote()
    assert after["id"] != before["id"] and after["total"] == before["total"]
    assert (after["discount_type"], float(after["discount_value"])) == ("percent", 10)
    assert after["quote_lines"][-1]["description"] == "פירוק ארון ישן"


def test_an_old_screen_does_not_undo_a_correction():
    job = Job()
    ok(fix(job, height_mm=2300))
    assert code(fix(job, width_mm=1900)) == "changed_meanwhile"
    ok(fix(job, version=2, width_mm=1900))
    assert job.see()["wardrobe"]["height_mm"] == 2300


def test_a_discontinued_material_stays_in_its_wardrobe(approved_prices):
    job = Job()
    front = job.see()["wardrobe"]["fronts"][0]["item_id"]
    database().table("catalog_items").update({"active": False}).eq("id", front).execute()
    items = {i["id"]: i for i in ok(api.get("/api/config"))["items"]}
    assert items[front]["active"] is False
    ok(fix(job, height_mm=2300))
    assert job.see()["wardrobe"]["fronts"][0]["item_id"] == front


def test_a_closed_request_offers_nothing_to_approve(approved_prices):
    job = Job()
    ok(job.send())
    ok(job.move("quote_sent", "closed_lost", lost_reason="time"))
    assert job.customer()["quote"] is None


def test_an_expired_quote_can_only_be_renewed(approved_prices, mails):
    job = Job()
    ok(job.send())
    past = {"valid_until": "2026-01-01"}
    database().table("quotes").update(past).eq("request_id", job.id).execute()
    assert job.customer()["quote"]["expired"]
    assert code(job.decide(True)) == "expired"
    ok(job.decide(False, note="אפשר הצעה מעודכנת?"))
    seen = job.see()
    assert seen["request"]["status"] == "waiting_carpenter"
    assert seen["request"]["change_note"] == "אפשר הצעה מעודכנת?"
    assert [q["status"] for q in seen["quotes"]] == ["rejected", "draft"]
    assert len(seen["quotes"][0]["quote_lines"]) == len(seen["quotes"][1]["quote_lines"])
    assert mails[-1] == "change"


def test_other_measurements_need_a_new_approval(approved_prices):
    job = Job()
    ok(job.send())
    ok(job.decide(True))
    assert ok(job.measure(width_mm=1950, note="קיר עקום")) == {"changed": True}
    assert job.see()["request"]["status"] == "waiting_carpenter"
    ok(job.send())
    assert ok(job.decide(True))["status"] == "measured"  # no second measuring
    ok(job.move("measured", "ready_for_production"))


def test_steps_cannot_be_skipped(approved_prices):
    job = Job()
    assert code(job.move("waiting_carpenter", "in_production")) == "wrong_order"
    assert code(job.move("measured", "ready_for_production")) == "changed_meanwhile"  # not true
    assert code(job.measure()) == "changed_meanwhile"
    assert code(job.move("waiting_carpenter", "closed_lost")) == "reason_needed"
    ok(job.move("waiting_carpenter", "closed_lost", lost_reason="price"))


def test_a_customer_cannot_decide_for_another(approved_prices):
    job, other = Job(), Job()
    ok(job.send())
    ok(other.send())
    assert code(other.decide(True, job.customer()["quote"]["id"])) == "changed_meanwhile"


def test_question_call_and_link():
    job = Job()
    ok(api.post(f"{job.path}/question"))
    assert job.see()["request"]["waiting_customer_since"]
    ok(api.delete(f"{job.path}/question"))
    assert not job.see()["request"]["waiting_customer_since"]
    call = {"reason": "date", "phone": "050-5550101"}
    ok(api.post("/api/requests/me/call", json=call, headers=job.me))
    ok(api.delete(f"{job.path}/call"))
    assert not job.see()["request"]["needs_call_reason"]
    link = ok(api.post(f"{job.path}/link"))["link_code"]
    assert api.get("/api/requests/me", headers=job.me).status_code == 401
    new = {"Authorization": f"Bearer {link}"}
    assert api.get("/api/requests/me", headers=new).status_code == 200


def test_a_draft_reaches_the_board_only_when_it_asks_for_a_call():
    me, request_id = opened()

    def on_board():
        return request_id in {r["id"] for r in ok(api.get("/api/workshop/requests"))["requests"]}

    assert not on_board()
    call = {"reason": "unsupported", "phone": "050-5550101"}
    ok(api.post("/api/requests/me/call", json=call, headers=me))
    assert on_board()
    ok(api.get(f"/api/workshop/requests/{request_id}"))


def test_personal_data_is_deleted_only_after_closing():
    job = Job()
    assert code(api.delete(f"{job.path}/personal-data")) == "still_open"
    ok(job.move("waiting_carpenter", "closed_lost", lost_reason="other", lost_note="לקוח לדוגמה"))
    ok(api.delete(f"{job.path}/personal-data"))
    seen = api.get(job.path).text
    assert "לקוח לדוגמה" not in seen and "5550101" not in seen and "רמת גן" not in seen
    assert job.quote()["total"]


def test_price_list_and_settings(approved_prices):
    items = ok(api.get("/api/workshop/catalog"))["items"]
    body = next(i for i in items if i["category"] == "body")
    before = Job()
    old = before.quote()["total"]
    edit = {k: body[k] for k in ("id", "name", "active")}
    boards = [i for i in items if i["category"] == "body"]
    dearer = [{**{k: i[k] for k in edit}, "price": 999} for i in boards]
    ok(api.put("/api/workshop/catalog", json=dearer))
    assert before.quote()["total"] == old  # an existing quote keeps its prices
    assert Job().quote()["total"] > old
    missing = {**edit, "id": "x", "price": 1}
    assert code(api.put("/api/workshop/catalog", json=[missing])) == "unknown_item"
    assert api.put("/api/workshop/catalog", json=[{**edit, "price": 0}]).status_code == 422
    settings = ok(api.get("/api/workshop/settings"))
    for extra in ("id", "created_at", "prices_approved_at"):
        settings.pop(extra)
    ok(api.put("/api/workshop/settings", json={**settings, "prices_approved": False}))
    assert ok(api.get("/api/config"))["price_visible"] is False
    limits = settings["limits_mm"]
    limits["sliding"]["width"] = [3000, 1000]
    assert api.put("/api/workshop/settings", json=settings).status_code == 422


@pytest.mark.parametrize("name", ["production", "staging", ""])
def test_the_workshop_is_closed_outside_development(monkeypatch, name):
    job = Job()
    monkeypatch.setenv("RAILWAY_ENVIRONMENT_NAME", name)
    for reply in [api.get("/api/workshop/requests"), api.get(job.path), job.send_blind()]:
        assert (reply.status_code, code(reply)) == (403, "closed")
