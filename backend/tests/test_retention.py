"""Data is deleted when it was promised, and not before."""

from datetime import UTC, datetime, timedelta

import pytest

from app.database import database
from app.retention import delete_expired
from tests.conftest import opened


def ago(days):
    return (datetime.now(UTC) - timedelta(days=days)).isoformat()


def exists(table, column, value):
    return bool(database().table(table).select("id").eq(column, value).execute().data)


@pytest.mark.parametrize(("days", "kept"), [(89, True), (91, False)])
def test_a_quiet_draft_is_deleted_after_90_days(days, kept):
    _, request_id = opened()
    database().table("requests").update({"last_activity_at": ago(days)}).eq(
        "id", request_id
    ).execute()
    delete_expired()
    assert exists("requests", "id", request_id) is kept


@pytest.mark.parametrize(("closed", "kept"), [(None, True), (89, True), (91, False)])
def test_a_transcript_is_deleted_90_days_after_closing_but_the_request_stays(closed, kept):
    _, request_id = opened()
    change = {
        "status": "closed_lost",
        "lost_reason": "test",
        "closed_at": ago(closed or 0),
        "last_activity_at": ago(400),
    }
    if closed is None:  # still open: nothing to count from
        change = {
            "status": "waiting_carpenter",
            "contact_name": "x",
            "phone": "050-5550101",
            "city": "x",
            "floor": 1,
            "has_elevator": True,
            "last_activity_at": ago(400),
        }
    database().table("requests").update(change).eq("id", request_id).execute()
    row = database().table("conversations").insert({"request_id": request_id}).execute().data[0]
    line = {"conversation_id": row["id"], "role": "agent", "text": "שלום"}
    database().table("messages").insert(line).execute()
    delete_expired()
    assert exists("messages", "conversation_id", row["id"]) is kept
    assert exists("requests", "id", request_id)
