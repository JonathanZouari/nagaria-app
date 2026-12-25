"""What a customer can do. The personal link is the only key, and it opens one request."""

from datetime import UTC, datetime, timedelta
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, Header
from postgrest.exceptions import APIError
from pydantic import Field, StringConstraints, field_validator

from app import links, mail
from app.database import Workshop, database, required_env, workshop
from app.draft import Change, changed, start
from app.errors import ApiError
from app.pricing import Quote, price
from app.wardrobe import Frozen, Strict, Text, Wardrobe, problems

router = APIRouter(prefix="/api")
MAX_OPENED_PER_CALLER = 20  # a day
Shop = Annotated[Workshop, Depends(workshop)]


# Functions, not shared instances: a raised exception keeps the caller's data alive.
def not_a_draft() -> ApiError:
    return ApiError(409, "already_submitted", "הבקשה כבר נשלחה לנגר, ולכן הארון נעול")


def changed_meanwhile() -> ApiError:
    return ApiError(409, "changed_meanwhile", "הארון השתנה בינתיים. בדקו אותו ונסו שוב")


Phone = Annotated[str, StringConstraints(strip_whitespace=True, pattern=r"^\+?[0-9][0-9 -]{7,18}$")]


class Contact(Strict):
    contact_name: Text(40)
    phone: Phone
    city: Text(60)
    floor: int = Field(ge=-5, le=100)
    has_elevator: bool
    customer_notes: Text(1000) | None = None

    @field_validator("customer_notes", mode="before")
    @classmethod
    def empty_notes_are_no_notes(cls, value: object) -> object:
        return None if isinstance(value, str) and not value.strip() else value


class Decision(Frozen):
    quote_id: UUID
    approve: bool
    note: Text(1000) | None = None


def current_request(authorization: Annotated[str, Header()] = "") -> dict:
    code = authorization.removeprefix("Bearer ")
    if request_id := links.request_id(code):
        fields = "id,status,draft_design,link_version,last_activity_at,needs_call_reason"
        rows = database().table("requests").select(fields).eq("id", request_id).execute().data
        if rows and links.opens(code, request_id, rows[0]["link_version"]):
            return rows[0]
    raise ApiError(401, "bad_link", "הקישור לא תקין או הוחלף. בקשו מהנגר קישור חדש")


Mine = Annotated[dict, Depends(current_request)]


def _draft(request: dict) -> Wardrobe:
    if request["status"] != "draft":
        raise not_a_draft()
    return Wardrobe.model_validate(request["draft_design"]["wardrobes"][0])


def must_be_buildable(w: Wardrobe, shop: Workshop) -> None:
    if found := problems(w, shop.catalog, shop.settings):
        raise ApiError(422, found[0].code, found[0].message, found[0].field)


def _quote(w: Wardrobe, shop: Workshop) -> Quote:
    must_be_buildable(w, shop)
    return price(w, shop.catalog, shop.settings)


def quote_payload(quote: Quote, shop: Workshop) -> dict:
    """What the database saves with a version."""
    low, high = quote.customer_range
    lines = [
        {
            **line.model_dump(mode="json"),
            "position": i,
            "wardrobe_id": "w1",
            "computed_amount": str(line.amount),
        }
        for i, line in enumerate(quote.lines, 1)
    ]
    return {
        "markup_rate": str(shop.settings.markup_rate),
        "vat_rate": str(shop.settings.vat_rate),
        "range_low": low,
        "range_high": high,
        "subtotal": str(quote.subtotal),
        "vat_amount": str(quote.vat),
        "total": str(quote.total),
        "lines": lines,
    }


@router.get("/config")
def config(shop: Shop) -> dict:
    # No prices. Inactive items are only for showing a wardrobe that already has them.
    fields = "id,category,name,material,color,thickness_mm,hardware_kind,tier,active"
    items = database().table("catalog_items").select(fields).order("id")
    return {
        "limits_mm": shop.settings.limits_mm,
        "items": items.execute().data,
        "price_visible": shop.prices_approved,
    }


@router.post("/requests", status_code=201)
def create_request(shop: Shop, x_real_ip: Annotated[str, Header()] = "") -> dict:
    required_env("LINK_SECRET")  # before saving: a draft without a link is lost
    if caller := links.caller(x_real_ip):
        # shortcut: calls at the same moment can pass together. Count in SQL if it is abused.
        since = (datetime.now(UTC) - timedelta(days=1)).isoformat()
        query = database().table("requests").select("id").eq("caller", caller)
        if len(query.gt("created_at", since).execute().data) >= MAX_OPENED_PER_CALLER:
            raise ApiError(429, "too_many_today", "נפתחו היום יותר מדי ארונות. נסו שוב מחר")
    draft = {"wardrobes": [start(shop).model_dump()]}
    row = (
        database()
        .table("requests")
        .insert({"draft_design": draft, "caller": caller})
        .execute()
        .data[0]
    )
    return {"link_code": links.create(row["id"], row["link_version"]), "draft": draft}


@router.get("/requests/me")
def my_request(mine: Mine) -> dict:
    """The customer sees the price that was sent, never costs, markup or an unsent correction."""
    quote = None
    if mine["status"] not in ("draft", "waiting_carpenter", "closed_lost"):
        fields = (
            "id,status,subtotal,vat_amount,total,valid_until,expired,design_versions(number,design)"
        )
        query = database().table("quotes").select(fields).eq("request_id", mine["id"])
        rows = query.in_("status", ["sent", "approved"]).execute().data
        if rows:
            version = rows[0].pop("design_versions")
            quote = {**rows[0], "wardrobe": version["design"]["wardrobes"][0]}
    return {"status": mine["status"], "draft": mine["draft_design"], "quote": quote}


@router.post("/requests/me/decision")
def decide(decision: Decision, mine: Mine, later: BackgroundTasks) -> dict:
    values = {
        "p_request": mine["id"],
        "p_quote": str(decision.quote_id),
        "p_approve": decision.approve,
        "p_note": None if decision.approve else decision.note,
    }
    try:
        status = database().rpc("decide_quote", values).execute().data
    except APIError as error:
        if error.message == "expired":
            raise ApiError(409, "expired", "תוקף ההצעה נגמר. אפשר לבקש הצעה מעודכנת") from None
        if error.message == "changed_meanwhile":
            text = "ההצעה השתנתה בינתיים. טענו את העמוד מחדש"
            raise ApiError(409, "changed_meanwhile", text) from None
        raise
    later.add_task(mail.notify, "approved" if decision.approve else "change")
    return {"status": status}


@router.patch("/requests/me/draft")
def change_draft(change: Change, mine: Mine, shop: Shop) -> dict:
    before = _draft(mine)
    after = changed(before, change, shop)
    must_be_buildable(after, shop)
    draft = {"wardrobes": [after.model_dump()]}
    saved = (
        database()
        .table("requests")
        .update({"draft_design": draft, "last_activity_at": datetime.now(UTC).isoformat()})
        .eq("id", mine["id"])
        .eq("status", "draft")
        # Voice and buttons can write at once. Without this the later one erases the earlier.
        .eq("last_activity_at", mine["last_activity_at"])
        .execute()
    )
    if not saved.data:
        raise changed_meanwhile()
    fields = [f for f in Wardrobe.model_fields if getattr(before, f) != getattr(after, f)]
    return {"draft": draft, "changed": fields}


@router.post("/requests/me/confirm")
def confirm(mine: Mine, shop: Shop) -> dict:
    quote = _quote(_draft(mine), shop)
    return {"price_range": quote.customer_range if shop.prices_approved else None}


@router.post("/requests/me/submit")
def submit(contact: Contact, mine: Mine, shop: Shop, later: BackgroundTasks) -> dict:
    quote = _quote(_draft(mine), shop)
    payload = {
        "p_request": mine["id"],
        "p_contact": contact.model_dump(),
        "p_design": mine["draft_design"],
        "p_quote": quote_payload(quote, shop),
    }
    try:
        version = database().rpc("submit_request", payload).execute().data
    except APIError as error:
        if error.message == "already_submitted":
            raise not_a_draft() from None
        if error.message == "draft_changed":
            raise changed_meanwhile() from None
        raise
    later.add_task(mail.notify, "new")
    return {"status": "waiting_carpenter", "version": version}
