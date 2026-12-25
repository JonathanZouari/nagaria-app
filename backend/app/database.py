"""The connection to Supabase, and the prices and limits every calculation needs."""

import os
from functools import lru_cache
from typing import NamedTuple

import httpx
from supabase import Client, ClientOptions, create_client

from app.errors import ApiError
from app.wardrobe import CatalogItem, Settings


class Workshop(NamedTuple):
    settings: Settings
    catalog: dict[str, CatalogItem]
    prices_approved: bool  # until then customers must not see a price


def required_env(name: str) -> str:
    if value := os.getenv(name):
        return value
    raise ApiError(503, "not_configured", "השמירה עוד לא פעילה בסביבה הזו")


@lru_cache(maxsize=1)
def _client(url: str, key: str) -> Client:
    return create_client(url, key, ClientOptions(httpx_client=httpx.Client(timeout=5)))


def database() -> Client:
    return _client(required_env("SUPABASE_URL"), required_env("SUPABASE_SECRET_KEY"))


def workshop() -> Workshop:
    db = database()
    fields = ",".join([*Settings.model_fields, "prices_approved_at"])
    rows = db.table("settings").select(fields).execute().data
    if not rows:
        raise ApiError(503, "not_configured", "הנגרייה עוד לא הגדירה מחירון")
    approved = rows[0].pop("prices_approved_at") is not None
    items = db.table("catalog_items").select(",".join(CatalogItem.model_fields)).execute().data
    return Workshop(
        Settings.model_validate(rows[0]), {i["id"]: CatalogItem(**i) for i in items}, approved
    )
