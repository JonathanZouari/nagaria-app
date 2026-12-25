"""The photo of the wall that a customer may add. It is stored in a private bucket."""

import logging
from datetime import UTC, datetime, timedelta
from typing import Annotated
from uuid import uuid4

import httpx
from fastapi import APIRouter, Depends, Request, Response
from postgrest.exceptions import APIError
from storage3.exceptions import StorageException

from app.customer import Mine, not_a_draft
from app.database import database
from app.errors import ApiError

logger = logging.getLogger("uvicorn.error")
router = APIRouter(prefix="/api/requests/me")
MAX_BYTES = 10 * 1024 * 1024
FAILED = (APIError, StorageException, httpx.HTTPError)


async def _jpeg(request: Request) -> bytes:
    """Read by hand: a body that is too big is refused before all of it arrives."""
    body = bytearray()
    async for part in request.stream():
        body += part
        if len(body) > MAX_BYTES:
            raise ApiError(413, "photo_too_big", "התמונה גדולה מדי. אפשר עד 10 מגה-בייט")
    if not body.startswith(b"\xff\xd8\xff"):
        raise ApiError(422, "not_a_photo", "הקובץ הזה הוא לא תמונה שאפשר לפתוח")
    return bytes(body)


def _bucket():
    return database().storage.from_("wall")


def remove(rows: list[dict]) -> None:
    """The rows go last: if the storage does not answer, the daily run tries again."""
    if not rows:
        return
    try:
        _bucket().remove([row["storage_key"] for row in rows])
        ids = [row["id"] for row in rows]
        database().table("files").delete().in_("id", ids).execute()
    except FAILED as error:
        logger.error("Deleting photos failed: %s", type(error).__name__)


def remove_ownerless() -> None:
    # A new photo has no owner until its upload ends, so a fresh row is left alone.
    old = (datetime.now(UTC) - timedelta(hours=1)).isoformat()
    query = database().table("files").select("id,storage_key").is_("request_id", "null")
    remove(query.lt("created_at", old).limit(500).execute().data)


def _detach(request_id: str, except_for: str | None = None) -> None:
    """Without an owner first: whatever is not deleted now, the daily run deletes."""
    query = database().table("files").update({"request_id": None}).eq("request_id", request_id)
    remove((query.neq("id", except_for) if except_for else query).execute().data)


def of(request_id: str) -> list[dict]:
    query = database().table("files").select("id,storage_key").eq("request_id", request_id)
    return query.order("created_at").execute().data


def read(row: dict) -> bytes:
    try:
        return _bucket().download(row["storage_key"])
    except (StorageException, httpx.HTTPError) as error:
        logger.error("Reading a photo failed: %s", type(error).__name__)
        raise ApiError(503, "unavailable", "התמונה לא נפתחה. נסו שוב") from None


@router.post("/files", status_code=201)
def add_photo(mine: Mine, photo: Annotated[bytes, Depends(_jpeg)]) -> dict:
    """A new photo replaces the previous one."""
    if mine["status"] != "draft":
        raise not_a_draft()
    files = database().table("files")
    row = {"kind": "wall", "storage_key": f"{uuid4()}.jpg"}
    row = files.insert(row).execute().data[0]
    try:
        _bucket().upload(row["storage_key"], photo, {"content-type": "image/jpeg"})
    except (StorageException, httpx.HTTPError) as error:
        logger.error("Saving a photo failed: %s", type(error).__name__)
        raise ApiError(503, "unavailable", "התמונה לא נשמרה. נסו שוב, או שלחו בלי תמונה") from None
    database().table("files").update({"request_id": mine["id"]}).eq("id", row["id"]).execute()
    _detach(mine["id"], except_for=row["id"])
    return {"id": row["id"]}


@router.delete("/files", status_code=204)
def remove_photo(mine: Mine) -> Response:
    if mine["status"] != "draft":
        raise not_a_draft()
    _detach(mine["id"])
    return Response(status_code=204)
