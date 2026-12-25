"""What the carpenter can do. Closed everywhere except development until there is a login."""

import os
from datetime import UTC, datetime
from decimal import Decimal
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Response
from postgrest.exceptions import APIError
from pydantic import Field

from app import links, photos
from app.customer import Shop, must_be_buildable, quote_payload
from app.database import database
from app.draft import Change, changed
from app.errors import ApiError
from app.pricing import Discount, price, totals
from app.wardrobe import Frozen, Limits, Mm, Money, Settings, Strict, Text, Wardrobe, WardrobeType

NEXT = {
    "measured": "ready_for_production",
    "ready_for_production": "in_production",
    "in_production": "ready_to_install",
    "ready_to_install": "installed",
}
CAN_BE_LOST = {
    "draft",
    "waiting_carpenter",
    "quote_sent",
    "approved",
    "measured",
    "ready_for_production",
}


def only_in_development() -> None:
    """An unknown environment is closed too: this screen shows names, phones and prices."""
    if os.getenv("RAILWAY_ENVIRONMENT_NAME", "development") != "development":
        raise ApiError(403, "closed", "מסך הנגר סגור עד שתהיה כניסה מאובטחת")


router = APIRouter(prefix="/api/workshop", dependencies=[Depends(only_in_development)])


class Correction(Strict):
    seen_status: str
    seen_version: int
    change: Change


class Measured(Strict):
    width_mm: Mm
    height_mm: Mm
    depth_mm: Mm
    note: Text(1000) | None = None


class CustomLine(Frozen):
    description: Text(100)
    amount: Money


class QuoteEdit(Frozen):
    amounts: dict[int, Money] = {}  # by position
    custom: list[CustomLine] = Field(default=[], max_length=20)
    discount: Discount | None = None


class Send(Frozen):
    total: Money


class Move(Strict):
    seen_status: str
    to: str
    lost_reason: (
        Literal["price", "time", "other_carpenter", "gave_up", "no_answer", "other"] | None
    ) = None
    lost_note: Text(500) | None = None


class ItemEdit(Frozen):
    id: str
    name: Text(80)
    price: Annotated[Money, Field(gt=0)]
    active: bool


class SettingsEdit(Settings):
    limits_mm: dict[WardrobeType, Limits] = Field(min_length=2)
    quote_valid_days: int = Field(ge=1, le=365)
    prices_approved: bool


def _run(function: str, **values) -> object:
    messages = {
        "changed_meanwhile": "הבקשה השתנתה בינתיים. פתחו אותה מחדש",
        "quote_locked": "ההצעה כבר נשלחה, ולכן היא נעולה",
        "old_prices": "המחיר חושב לפני שהמחירון אושר. צריך לחשב אותו מחדש",
        "not_measured": "אפשר להתחיל ייצור רק אחרי מדידה שהלקוח אישר",
        "still_open": "קודם סוגרים את הבקשה, ואז אפשר למחוק את הפרטים",
    }
    try:
        return database().rpc(function, values).execute().data
    except APIError as error:
        if error.message in messages:
            raise ApiError(409, error.message, messages[error.message]) from None
        raise


def _request(request_id: UUID) -> dict:
    rows = database().table("requests").select("*").eq("id", str(request_id)).execute().data
    if not rows:
        raise ApiError(404, "not_found", "הבקשה לא נמצאה")
    return rows[0]


def _rows(table: str, request_id: UUID, fields: str = "*") -> list[dict]:
    query = database().table(table).select(fields).eq("request_id", str(request_id))
    return query.order("created_at").execute().data


Found = Annotated[dict, Depends(_request)]


@router.get("/requests")
def board() -> dict:
    fields = (
        "id,status,contact_name,city,needs_call_reason,waiting_customer_since,last_activity_at,"
        "created_at,closed_at,lost_reason,draft_design,design_versions(number,design)"
    )
    query = database().table("requests").select(fields)
    # A draft is the customer's own business, unless they asked for a call.
    rows = query.or_("status.neq.draft,needs_call_reason.not.is.null").order("last_activity_at")
    cards = []
    for row in rows.execute().data:
        versions, draft = row.pop("design_versions"), row.pop("draft_design")
        latest = max(versions, key=lambda v: v["number"])["design"] if versions else draft
        cards.append({**row, "wardrobe": latest["wardrobes"][0]})
    return {"requests": cards}


@router.get("/requests/{request_id}")
def details(request_id: UUID, found: Found) -> dict:
    quotes = _rows("quotes", request_id, "*,expired,outdated,quote_lines(*)")
    versions = _rows("design_versions", request_id)
    request = {
        k: v for k, v in found.items() if k not in ("draft_design", "link_version", "caller")
    }
    for quote in quotes:
        quote["quote_lines"].sort(key=lambda line: line["position"])
    return {
        "request": request,
        "link_code": links.create(found["id"], found["link_version"]),
        "wardrobe": (versions[-1]["design"] if versions else found["draft_design"])["wardrobes"][0],
        "versions": versions,
        "quotes": quotes,
        "has_photo": bool(photos.of(found["id"])),
        "measurements": _rows("measurements", request_id),
        "conversations": _rows(
            "conversations", request_id, "id,created_at,summary,messages(role,text,position)"
        ),
        "events": _rows("request_events", request_id),
    }


@router.get("/requests/{request_id}/photo")
def photo(found: Found) -> Response:
    rows = photos.of(found["id"])
    if not rows:
        raise ApiError(404, "not_found", "אין תמונה לבקשה הזו")
    headers = {"Cache-Control": "no-store"}
    return Response(photos.read(rows[-1]), media_type="image/jpeg", headers=headers)


def _latest(request_id: UUID) -> tuple[int, Wardrobe]:
    versions = _rows("design_versions", request_id)
    if not versions:
        raise ApiError(409, "not_submitted", "הלקוח עוד לא שלח את הארון")
    latest = versions[-1]
    return latest["number"], Wardrobe.model_validate(latest["design"]["wardrobes"][0])


def _with_items_of(w: Wardrobe, shop: Shop) -> Shop:
    """A wardrobe that was already ordered keeps its materials, even discontinued ones."""
    hardware = w.hardware.model_dump().values()
    kept = {w.body.item_id, w.back.item_id, *(f.item_id for f in w.fronts), *hardware}
    return shop._replace(
        catalog={
            key: item.model_copy(update={"active": True}) if key in kept else item
            for key, item in shop.catalog.items()
        }
    )


def _recomputed(
    lines: list[dict], custom: list[CustomLine], rates: dict, discount: Discount | None
) -> tuple[dict, list[dict]]:
    """The totals and all the lines, with the carpenter's own lines last."""
    lines = lines + [
        {
            "position": len(lines) + i,
            "kind": "custom",
            "description": extra.description,
            "quantity": 1,
            "unit": "unit",
            "unit_cost": str(extra.amount),
            "amount": str(extra.amount),
        }
        for i, extra in enumerate(custom, 1)
    ]
    cost = sum(Decimal(str(line["amount"])) for line in lines)
    markup, vat = (Decimal(str(rates[name])) for name in ("markup_rate", "vat_rate"))
    try:
        result = totals(cost, markup, vat, discount)
    except ValueError:
        raise ApiError(422, "discount_too_big", "ההנחה גדולה מהמחיר", "discount") from None
    saved = {
        "subtotal": str(result.subtotal),
        "vat_amount": str(result.vat),
        "total": str(result.total),
        "discount_type": discount and discount.type,
        "discount_value": discount and str(discount.value),
    }
    return saved, lines


def _new_quote(request_id: UUID, w: Wardrobe, shop: Shop) -> dict:
    """Priced again from the price list. The discount and the carpenter's own lines stay."""
    must_be_buildable(w, shop)
    payload = quote_payload(price(w, shop.catalog, shop.settings), shop)
    old = _rows("quotes", request_id, "*,quote_lines(*)")[-1]
    custom = [
        CustomLine(description=line["description"], amount=line["amount"])
        for line in sorted(old["quote_lines"], key=lambda line: line["position"])
        if line["kind"] == "custom"
    ]
    discount = None
    if old["discount_type"]:
        discount = Discount(type=old["discount_type"], value=old["discount_value"])
    saved, lines = _recomputed(payload["lines"], custom, payload, discount)
    return {**payload, **saved, "lines": lines}


def _save_version(
    request_id: UUID,
    seen: tuple[str, int],
    reason: str,
    w: Wardrobe | None,
    quote: dict | None,
    measured: dict | None = None,
) -> None:
    status, number = seen
    _run(
        "save_version",
        p_request=str(request_id),
        p_seen=status,
        p_seen_version=number,
        p_reason=reason,
        p_design=w and {"wardrobes": [w.model_dump()]},
        p_quote=quote,
        p_measured=measured,
    )


@router.post("/requests/{request_id}/versions")
def correct(request_id: UUID, correction: Correction, found: Found, shop: Shop) -> dict:
    """An empty change only prices the same wardrobe again."""
    _, before = _latest(request_id)
    after = changed(before, correction.change, shop)
    quote = _new_quote(request_id, after, _with_items_of(before, shop))
    seen = correction.seen_status, correction.seen_version
    _save_version(request_id, seen, "carpenter_edit", after, quote)
    return {"saved": True}


@router.post("/requests/{request_id}/measurements")
def measure(request_id: UUID, measured: Measured, found: Found, shop: Shop) -> dict:
    number, before = _latest(request_id)
    after = changed(before, Change(**measured.model_dump(exclude={"note"})), shop)
    differs = after != before
    quote = _new_quote(request_id, after, _with_items_of(before, shop)) if differs else None
    seen, sizes = ("approved", number), measured.model_dump()
    _save_version(request_id, seen, "measurement", after if differs else None, quote, sizes)
    return {"changed": differs}


@router.patch("/quotes/{quote_id}")
def edit_quote(quote_id: UUID, edit: QuoteEdit) -> dict:
    query = database().table("quotes").select("*,quote_lines(*)").eq("id", str(quote_id))
    rows = query.execute().data
    if not rows:
        raise ApiError(404, "not_found", "ההצעה לא נמצאה")
    kept = sorted(
        (line for line in rows[0]["quote_lines"] if line["kind"] != "custom"),
        key=lambda line: line["position"],
    )
    lines = [
        {**line, "amount": str(edit.amounts.get(line["position"], line["amount"]))} for line in kept
    ]
    saved, lines = _recomputed(lines, edit.custom, rows[0], edit.discount)
    _run("update_quote", p_quote=str(quote_id), p_totals=saved, p_lines=lines)
    return {key: saved[key] for key in ("subtotal", "vat_amount", "total")}


@router.post("/quotes/{quote_id}/send")
def send_quote(quote_id: UUID, send: Send, shop: Shop) -> dict:
    if not shop.prices_approved:
        text = "קודם מאשרים במחירון שהמחירים אמיתיים. בלי זה אסור להציג מחיר ללקוח"
        raise ApiError(409, "prices_not_approved", text)
    _run("send_quote", p_quote=str(quote_id), p_total=str(send.total))
    return {"status": "quote_sent"}


def _touch(found: dict, event: str, **values) -> dict:
    db = database()
    db.table("requests").update(values).eq("id", found["id"]).execute()
    row = {"request_id": found["id"], "type": event, "actor": "carpenter"}
    db.table("request_events").insert(row).execute()
    return {"saved": True}


@router.post("/requests/{request_id}/question")
def question_sent(found: Found) -> dict:
    return _touch(found, "question", waiting_customer_since=datetime.now(UTC).isoformat())


@router.delete("/requests/{request_id}/question")
def question_answered(found: Found) -> dict:
    return _touch(found, "question_answered", waiting_customer_since=None)


@router.delete("/requests/{request_id}/call")
def called_back(found: Found) -> dict:
    return _touch(found, "called_back", needs_call_reason=None)


@router.post("/requests/{request_id}/link")
def new_link(found: Found) -> dict:
    version = found["link_version"] + 1
    _touch(found, "new_link", link_version=version)
    return {"link_code": links.create(found["id"], version)}


@router.post("/requests/{request_id}/status")
def move(move: Move, found: Found) -> dict:
    if move.to == "closed_lost":
        if not move.lost_reason:
            raise ApiError(422, "reason_needed", "צריך לבחור סיבה", "lost_reason")
        allowed = move.seen_status in CAN_BE_LOST
    else:
        allowed = NEXT.get(move.seen_status) == move.to
    if not allowed:
        raise ApiError(409, "wrong_order", "אי אפשר לעבור לשלב הזה עכשיו")
    lost = move.to == "closed_lost"
    _run(
        "set_status",
        p_request=found["id"],
        p_from=move.seen_status,
        p_to=move.to,
        p_reason=move.lost_reason if lost else None,
        p_note=move.lost_note if lost else None,
    )
    return {"status": move.to}


@router.delete("/requests/{request_id}/personal-data")
def delete_personal_data(found: Found) -> dict:
    rows = photos.of(found["id"])
    _run("delete_personal_data", p_request=found["id"])
    photos.remove(rows)
    return {"deleted": True}


@router.get("/catalog")
def catalog() -> dict:
    query = database().table("catalog_items").select("*").order("category").order("id")
    return {"items": query.execute().data}


@router.put("/catalog")
def save_catalog(items: Annotated[list[ItemEdit], Field(min_length=1, max_length=200)]) -> dict:
    db = database()
    known = {row["id"]: row for row in db.table("catalog_items").select("*").execute().data}
    if unknown := [item.id for item in items if item.id not in known]:
        raise ApiError(422, "unknown_item", "הפריט לא נמצא במחירון", unknown[0])
    # One statement: every price is saved, or none.
    rows = [{**known[item.id], **item.model_dump(mode="json")} for item in items]
    db.table("catalog_items").upsert(rows).execute()
    return {"saved": True}


@router.get("/settings")
def settings() -> dict:
    row = database().table("settings").select("*").execute().data[0]
    return {**row, "prices_approved": row["prices_approved_at"] is not None}


@router.put("/settings")
def save_settings(edit: SettingsEdit) -> dict:
    for name, limits in edit.limits_mm.items():
        for field, (low, high) in limits:
            if low >= high:
                text = "המינימום צריך להיות קטן מהמקסימום"
                raise ApiError(422, "invalid", text, f"limits_mm.{name}.{field}")
    values = edit.model_dump(mode="json", exclude={"prices_approved"})
    table = database().table("settings")
    # The time of the first approval stays: quotes priced before it are never sent.
    since = table.select("prices_approved_at").execute().data[0]["prices_approved_at"]
    approved = (since or datetime.now(UTC).isoformat()) if edit.prices_approved else None
    values = {**values, "prices_approved_at": approved}
    database().table("settings").update(values).eq("id", 1).execute()
    return {"saved": True}
