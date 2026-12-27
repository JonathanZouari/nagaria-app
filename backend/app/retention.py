"""Keeps the promise made before the microphone opens: old conversations and drafts are deleted."""

import logging
import os
from collections.abc import Iterator
from contextlib import contextmanager
from threading import Event, Thread

import httpx
from postgrest.exceptions import APIError

from app import photos
from app.database import database

logger = logging.getLogger("uvicorn.error")
DAY = 24 * 60 * 60


def delete_expired() -> None:
    try:
        database().rpc("delete_expired", {}).execute()
        photos.remove_ownerless()
    except (APIError, httpx.HTTPError) as error:
        logger.error("Deleting expired data failed: %s", type(error).__name__)


@contextmanager
def daily() -> Iterator[None]:
    """Once at start and then every day, for as long as the backend runs."""
    stop = Event()

    def work() -> None:
        while not stop.is_set():
            delete_expired()
            stop.wait(DAY)

    if os.getenv("SUPABASE_URL") and os.getenv("SUPABASE_SECRET_KEY"):
        Thread(target=work, daemon=True).start()
    yield
    stop.set()
