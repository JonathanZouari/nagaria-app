"""Voice conversations. The backend opens each call itself, so no OpenAI key reaches the browser."""

import hashlib
import hmac
import json
import logging
import os
import re
from datetime import UTC, datetime, timedelta
from threading import Timer
from typing import Annotated, Literal
from uuid import UUID

import httpx
from fastapi import APIRouter, BackgroundTasks, Header, Response
from postgrest.exceptions import APIError
from pydantic import Field

from app import agent, mail
from app.customer import Mine, Phone, Shop, not_a_draft
from app.database import database, required_env
from app.errors import ApiError
from app.wardrobe import Strict, Text

logger = logging.getLogger("uvicorn.error")
router = APIRouter(prefix="/api/requests/me")

CALLS = "https://api.openai.com/v1/realtime/calls"
MAX_SECONDS = 600
MAX_PER_REQUEST = 3
MAX_PER_CALLER = 10  # a day
MAX_MESSAGES = 400


class Offer(Strict):
    sdp: str = Field(min_length=1, max_length=20_000)
    notice_shown: Literal[True]  # the customer knows this is an AI agent and that it is transcribed


class Message(Strict):
    conversation_id: str
    role: Literal["customer", "agent"]
    text: Text(4000)
    position: int = Field(ge=0, le=10_000)


class Callback(Strict):
    reason: Literal[
        "asked_for_person", "complaint", "discount", "date", "unsupported", "accessibility"
    ]
    phone: Phone
    summary: Text(1000) | None = None


def _openai(url: str, **options) -> httpx.Response:
    headers = {"Authorization": f"Bearer {required_env('OPENAI_API_KEY')}"}
    headers |= options.pop("headers", {})
    return httpx.post(url, headers=headers, timeout=15, **options)


def _finish(conversation_id: str, call_id: str | None, failed: bool = False) -> None:
    """Hang up, so a forgotten tab does not keep costing money, and note when it ended."""
    if call_id:
        try:
            reply = _openai(f"{CALLS}/{call_id}/hangup")
            if not reply.is_success and reply.status_code != 404:  # 404: it already ended
                logger.error("Hangup returned HTTP %s", reply.status_code)
        except httpx.HTTPError as error:
            logger.error("Hangup failed: %s", type(error).__name__)
    ended = {"ended_at": datetime.now(UTC).isoformat(), "failed": failed}
    query = database().table("conversations").update(ended).eq("id", conversation_id)
    query.is_("ended_at", "null").execute()


def _time_is_up(conversation_id: str, call_id: str) -> None:
    try:
        _finish(conversation_id, call_id)
    except (APIError, httpx.HTTPError) as error:
        logger.error("Closing a conversation failed: %s", type(error).__name__)


def _caller(address: str) -> str | None:
    if not address:  # only without the hosting proxy: local work
        return None
    message = f"{datetime.now(UTC).date()}.{address}".encode()
    return hmac.new(required_env("LINK_SECRET").encode(), message, hashlib.sha256).hexdigest()


def _start(request_id: str, address: str) -> str:
    limits = {
        "p_request": request_id,
        "p_caller": _caller(address),
        "p_per_caller": MAX_PER_CALLER,
        "p_per_request": MAX_PER_REQUEST,
        "p_per_day": int(os.getenv("VOICE_CALLS_PER_DAY") or 30),
    }
    try:
        return database().rpc("start_conversation", limits).execute().data
    except APIError as error:
        if error.message in ("too_many_for_request", "too_many_today"):
            text = "אי אפשר לפתוח עכשיו שיחה נוספת. אפשר להמשיך בכתב"
            raise ApiError(429, error.message, text) from None
        raise


@router.post("/voice", status_code=201)
def start_call(
    offer: Offer, mine: Mine, shop: Shop, x_real_ip: Annotated[str, Header()] = ""
) -> dict:
    if mine["status"] != "draft":
        raise not_a_draft()
    required_env("OPENAI_API_KEY")  # before counting a call that cannot happen
    conversation_id = _start(mine["id"], x_real_ip)
    parts = {
        "sdp": (None, offer.sdp, "application/sdp"),
        "session": (None, json.dumps(agent.session(shop)), "application/json"),
    }
    person = hashlib.sha256(mine["id"].encode()).hexdigest()
    try:
        reply = _openai(CALLS, files=parts, headers={"OpenAI-Safety-Identifier": person})
    except httpx.HTTPError as error:
        reply = None
        logger.error("Opening a call failed: %s", type(error).__name__)
    found = re.search(r"/(rtc_[\w-]+)$", reply.headers.get("Location", "")) if reply else None
    if not reply or not reply.is_success or not found:
        if reply is not None:
            logger.error("Opening a call returned HTTP %s", reply.status_code)
        _finish(conversation_id, None, failed=True)
        raise ApiError(502, "voice_failed", "השיחה לא נפתחה. אפשר לנסות שוב או להמשיך בכתב")
    call_id = found[1]
    # shortcut: the timer dies with the process, then only the browser's timer and OpenAI's
    # 60 minute limit are left. Move to a scheduled job when the backend has one.
    timer = Timer(MAX_SECONDS, _time_is_up, (conversation_id, call_id))
    timer.daemon = True
    timer.start()
    query = database().table("conversations").update({"call_id": call_id})
    if not query.eq("id", conversation_id).is_("ended_at", "null").execute().data:
        _finish(conversation_id, call_id)  # the customer gave up while it was opening
        raise ApiError(409, "call_cancelled", "השיחה בוטלה")
    return {"sdp": reply.text, "conversation_id": conversation_id, "max_seconds": MAX_SECONDS}


@router.delete("/voice", status_code=204)
def end_call(mine: Mine) -> Response:
    query = database().table("conversations").select("id,call_id").eq("request_id", mine["id"])
    for row in query.is_("ended_at", "null").execute().data:
        _finish(row["id"], row["call_id"])
    return Response(status_code=204)


@router.post("/messages", status_code=201)
def save_message(message: Message, mine: Mine) -> dict:
    try:
        conversation_id = str(UUID(message.conversation_id))
    except ValueError:
        conversation_id = None
    fields = "ended_at,messages(count)"
    query = database().table("conversations").select(fields).eq("request_id", mine["id"])
    owned = conversation_id and query.eq("id", conversation_id).execute().data
    if not owned:
        raise ApiError(404, "not_found", "השיחה לא נמצאה")
    ended = owned[0]["ended_at"]
    late = ended and datetime.now(UTC) - datetime.fromisoformat(ended) > timedelta(minutes=1)
    if late or owned[0]["messages"][0]["count"] >= MAX_MESSAGES:
        raise ApiError(409, "conversation_over", "השיחה הסתיימה")
    row = {**message.model_dump(), "conversation_id": conversation_id}
    database().table("messages").insert(row).execute()
    return {"saved": True}


@router.post("/call")
def ask_for_callback(callback: Callback, mine: Mine, later: BackgroundTasks) -> dict:
    change = {
        "needs_call_reason": callback.reason,
        "phone": callback.phone,
        "last_activity_at": datetime.now(UTC).isoformat(),
    }
    database().table("requests").update(change).eq("id", mine["id"]).execute()
    if callback.summary:
        latest = database().table("conversations").select("id").eq("request_id", mine["id"])
        for row in latest.order("created_at", desc=True).limit(1).execute().data:
            summary = {"summary": callback.summary}
            database().table("conversations").update(summary).eq("id", row["id"]).execute()
    if not mine["needs_call_reason"]:  # asking again only corrects the details
        event = {"request_id": mine["id"], "type": "needs_call", "actor": "customer"}
        database().table("request_events").insert(event).execute()
        later.add_task(mail.notify, "call")
    return {"saved": True}
