"""The customer's personal link. It is computed, never stored, and a new version cancels it."""

import hashlib
import hmac
from datetime import UTC, datetime
from uuid import UUID

from app.database import required_env


def _signature(request_id: str, version: int) -> str:
    message = f"{request_id}.{version}".encode()
    return hmac.new(required_env("LINK_SECRET").encode(), message, hashlib.sha256).hexdigest()


def create(request_id: str, version: int) -> str:
    return f"{request_id}.{_signature(request_id, version)}"


def request_id(code: str) -> str | None:
    """Which request the code claims to open. Check it with `opens` before trusting it."""
    try:
        return str(UUID(code.partition(".")[0]))
    except ValueError:
        return None


def opens(code: str, request_id: str, version: int) -> bool:
    return hmac.compare_digest(code.encode(), create(request_id, version).encode())


def caller(address: str) -> str | None:
    """The same address on the same day, without keeping the address."""
    if not address:  # only without the hosting proxy: local work
        return None
    message = f"{datetime.now(UTC).date()}.{address}".encode()
    return hmac.new(required_env("LINK_SECRET").encode(), message, hashlib.sha256).hexdigest()
