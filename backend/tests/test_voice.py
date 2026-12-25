"""Voice calls, with OpenAI replaced by a recorder: tests cost nothing."""

from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4

import httpx
import pytest

from app import agent, voice
from app.database import database, workshop
from tests.conftest import api, opened

OFFER = {"sdp": "v=0 offer", "notice_shown": True}


class OpenAI:
    def __init__(self):
        self.meanwhile = None
        self.calls, self.status, self.location = [], 201, "/v1/realtime/calls/rtc_test1"

    def post(self, url, **options):
        self.calls.append((url, options))
        if self.meanwhile and not url.endswith("/hangup"):
            self.meanwhile()
        if self.status is None:
            raise httpx.ConnectTimeout("slow")
        return httpx.Response(self.status, text="v=0 answer", headers={"Location": self.location})


class Timers:
    def __init__(self):
        self.made = []

    def __call__(self, seconds, work, args):
        self.made.append((seconds, work, args))
        return self

    daemon = False

    def start(self):
        pass


@pytest.fixture(autouse=True)
def openai(monkeypatch):
    fake = OpenAI()
    monkeypatch.setattr(voice.httpx, "post", fake.post)
    monkeypatch.setenv("OPENAI_API_KEY", "sk-test")
    monkeypatch.setenv("VOICE_CALLS_PER_DAY", "100000")
    return fake


@pytest.fixture(autouse=True)
def timers(monkeypatch):
    fake = Timers()
    monkeypatch.setattr(voice, "Timer", fake)
    return fake


def start(me, **change):
    return api.post("/api/requests/me/voice", json={**OFFER, **change}, headers=me)


def conversations(request_id):
    query = database().table("conversations").select("*").eq("request_id", request_id)
    return query.execute().data


def test_a_call_is_opened_by_the_backend(openai, timers):
    me, request_id = opened()
    reply = start(me)
    assert reply.status_code == 201
    assert reply.json()["sdp"] == "v=0 answer"
    assert "sk-test" not in reply.text
    [(url, options)] = openai.calls
    assert url == "https://api.openai.com/v1/realtime/calls"
    assert options["headers"]["Authorization"] == "Bearer sk-test"
    assert request_id not in str(options["headers"])
    assert [row["call_id"] for row in conversations(request_id)] == ["rtc_test1"]
    assert timers.made[0][0] == reply.json()["max_seconds"] == 600


def test_the_agent_gets_no_prices_and_no_tool_that_sets_one():
    session = str(agent.session(workshop()))
    for secret in ["hourly", "markup", "price", "vat"]:
        assert secret not in session
    names = {t["name"] for t in agent.tools(workshop())}
    assert names == {"update_wardrobe", "show_summary", "confirm_summary", "request_callback"}


def test_the_time_limit_hangs_up(openai, timers):
    me, request_id = opened()
    start(me)
    _, work, args = timers.made[0]
    work(*args)
    assert openai.calls[-1][0].endswith("/realtime/calls/rtc_test1/hangup")
    assert conversations(request_id)[0]["ended_at"]


def test_stopping_hangs_up_once(openai):
    me, request_id = opened()
    start(me)
    for _ in range(2):
        assert api.delete("/api/requests/me/voice", headers=me).status_code == 204
    assert [url.endswith("/hangup") for url, _ in openai.calls] == [False, True]
    assert conversations(request_id)[0]["ended_at"]


def test_three_calls_per_request_even_at_once():
    me, _ = opened()
    with ThreadPoolExecutor(5) as pool:
        codes = sorted(r.status_code for r in pool.map(lambda _: start(me), range(5)))
    assert codes == [201, 201, 201, 429, 429]


def test_giving_up_while_it_opens_leaves_no_live_call(openai):
    me, request_id = opened()
    openai.meanwhile = lambda: api.delete("/api/requests/me/voice", headers=me)
    for _ in range(3):
        assert start(me).json()["error"]["code"] == "call_cancelled"
        assert openai.calls[-1][0].endswith("/hangup")
    assert start(me).json()["error"]["code"] == "too_many_for_request"  # each one cost money


def test_one_address_cannot_use_up_all_the_calls():
    from_there = {"X-Real-IP": f"203.0.113.7-{uuid4()}"}
    codes = []
    for _ in range(4):
        me, _ = opened()
        codes += [start({**me, **from_there}).status_code for _ in range(3)]
    assert codes == [201] * 10 + [429] * 2
    me, _ = opened()
    assert start({**me, "X-Real-IP": f"other-{uuid4()}"}).status_code == 201


def test_a_transcript_cannot_grow_forever(monkeypatch):
    monkeypatch.setattr(voice, "MAX_MESSAGES", 2)
    me, _ = opened()
    line = {"role": "agent", "text": "x", "conversation_id": start(me).json()["conversation_id"]}
    send = lambda n: api.post(  # noqa: E731
        "/api/requests/me/messages", json={**line, "position": n}, headers=me
    )
    assert [send(n).status_code for n in range(3)] == [201, 201, 409]


def test_the_daily_limit_covers_everyone(monkeypatch):
    me, _ = opened()
    monkeypatch.setenv("VOICE_CALLS_PER_DAY", "0")
    assert start(me).json()["error"]["code"] == "too_many_today"


@pytest.mark.parametrize(("status", "location"), [(None, ""), (500, ""), (201, "/nothing")])
def test_a_failed_call_is_explained_and_not_counted(openai, status, location):
    me, request_id = opened()
    openai.status, openai.location = status, location
    for _ in range(4):
        reply = start(me)
        assert (reply.status_code, reply.json()["error"]["code"]) == (502, "voice_failed")
    assert all(c["ended_at"] and c["failed"] for c in conversations(request_id))


def test_no_call_without_the_notice_a_key_or_a_link(monkeypatch, openai):
    me, request_id = opened()
    assert start(me, notice_shown=False).status_code == 422
    assert start({}).status_code == 401
    monkeypatch.delenv("OPENAI_API_KEY")
    assert start(me).json()["error"]["code"] == "not_configured"
    assert openai.calls == conversations(request_id) == []


def test_the_transcript_is_saved_only_in_your_own_conversation():
    me, request_id = opened()
    other, _ = opened()
    line = {
        "conversation_id": start(me).json()["conversation_id"],
        "role": "customer",
        "text": "רוחב שתיים ארבעים",
        "position": 1,
    }
    assert api.post("/api/requests/me/messages", json=line, headers=me).status_code == 201
    assert api.post("/api/requests/me/messages", json=line, headers=other).status_code == 404
    bad = {**line, "conversation_id": "x"}
    assert api.post("/api/requests/me/messages", json=bad, headers=me).status_code == 404
    query = database().table("messages").select("role,text")
    saved = query.eq("conversation_id", line["conversation_id"]).execute().data
    assert saved == [{"role": "customer", "text": "רוחב שתיים ארבעים"}]


def test_a_callback_request_reaches_the_carpenter():
    me, request_id = opened()
    start(me)
    body = {"reason": "discount", "phone": "050-5550101", "summary": "רוצה הנחה"}
    for _ in range(2):
        assert api.post("/api/requests/me/call", json=body, headers=me).status_code == 200
    assert conversations(request_id)[0]["summary"] == "רוצה הנחה"
    query = database().table("request_events").select("type").eq("request_id", request_id)
    assert query.execute().data == [{"type": "needs_call"}]
    row = database().table("requests").select("*").eq("id", request_id).execute().data[0]
    assert (row["needs_call_reason"], row["phone"]) == ("discount", "050-5550101")
    assert (
        api.post("/api/requests/me/call", json={**body, "phone": "x"}, headers=me).status_code
        == 422
    )
