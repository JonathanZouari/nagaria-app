"""API for the workshop site (docs/06-technical-spec.md 5)."""

import logging
import os
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

import httpx
from fastapi import FastAPI, Response

from app import customer, errors, photos, retention, voice, workshop

logger = logging.getLogger("uvicorn.error")


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    with retention.daily():
        yield


app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
errors.install(app)
app.include_router(customer.router)
app.include_router(voice.router)
app.include_router(photos.router)
app.include_router(workshop.router)


def database_status() -> str:
    url, key = os.getenv("SUPABASE_URL"), os.getenv("SUPABASE_SECRET_KEY")
    if not url and not key:
        return "not_configured"
    if not url or not key:
        logger.error("Set both SUPABASE_URL and SUPABASE_SECRET_KEY")
        return "unavailable"
    try:
        reply = httpx.get(f"{url.rstrip('/')}/rest/v1/", headers={"apikey": key}, timeout=3)
    except (httpx.HTTPError, httpx.InvalidURL) as error:
        logger.error("Supabase check failed: %s", type(error).__name__)
        return "unavailable"
    if not reply.is_success:
        logger.error("Supabase check returned HTTP %s", reply.status_code)
        return "unavailable"
    return "ok"


@app.get("/api/health")
def health(response: Response) -> dict[str, str]:
    database = database_status()
    if database == "unavailable":
        response.status_code = 503
    return {
        "status": "error" if database == "unavailable" else "ok",
        "database": database,
        "environment": os.getenv("RAILWAY_ENVIRONMENT_NAME", "local"),
        "commit": os.getenv("RAILWAY_GIT_COMMIT_SHA", "unknown")[:7],
    }
