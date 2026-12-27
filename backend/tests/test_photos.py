"""The photo of the wall: private, replaceable, and really deleted."""

import pytest
from storage3.exceptions import StorageException

from app import customer, photos
from app.database import database
from app.retention import delete_expired
from tests.conftest import api, made, opened

JPEG = b"\xff\xd8\xff\xe0 a synthetic photo"


@pytest.fixture(autouse=True)
def no_photos_left(leave_nothing_behind):
    before = {row["id"] for row in database().table("files").select("id").execute().data}
    yield
    rows = database().table("files").select("id,storage_key").execute().data
    photos.remove([row for row in rows if row["id"] not in before])


def send(me, body=JPEG):
    return api.post("/api/requests/me/files", content=body, headers=me)


def test_a_photo_reaches_only_the_workshop_and_a_new_one_replaces_it():
    me, request_id = opened()
    assert send(me).status_code == 201
    [first] = photos.of(request_id)
    assert send(me, JPEG + b" 2").status_code == 201
    reply = api.get(f"/api/workshop/requests/{request_id}/photo")
    assert (reply.content, reply.headers["content-type"]) == (JPEG + b" 2", "image/jpeg")
    assert api.get(f"/api/workshop/requests/{request_id}").json()["has_photo"]
    with pytest.raises(StorageException):
        database().storage.from_("wall").download(first["storage_key"])
    assert api.post("/api/requests/me/files", content=JPEG).status_code == 401


def test_a_photo_can_be_taken_back_until_it_is_sent():
    me, request_id = opened()
    send(me)
    assert api.delete("/api/requests/me/files", headers=me).status_code == 204
    assert photos.of(request_id) == []


def test_a_replaced_photo_is_deleted_later_when_the_storage_fails(monkeypatch):
    me, request_id = opened()
    send(me)
    [first] = photos.of(request_id)
    monkeypatch.setattr(photos, "remove", lambda rows: None)
    assert send(me).status_code == 201
    assert len(photos.of(request_id)) == 1
    row = database().table("files").select("request_id").eq("id", first["id"]).execute().data[0]
    assert row["request_id"] is None  # the daily run takes it from here


def test_other_files_and_big_files_are_refused():
    me, request_id = opened()
    assert send(me, b"<svg onload=alert(1)>").status_code == 422
    assert send(me, JPEG + b"0" * photos.MAX_BYTES).status_code == 413
    assert photos.of(request_id) == []
    assert api.get(f"/api/workshop/requests/{request_id}/photo").status_code == 404


def test_deleting_a_draft_deletes_its_photo():
    me, request_id = opened()
    send(me)
    [row] = photos.of(request_id)
    assert api.delete(f"/api/workshop/requests/{request_id}/personal-data").status_code == 200
    with pytest.raises(StorageException):
        photos._bucket().download(row["storage_key"])


def test_the_daily_run_deletes_photos_without_an_owner():
    me, request_id = opened()
    send(me)
    [row] = photos.of(request_id)
    old = {"request_id": None, "created_at": "2026-01-01"}
    database().table("files").update(old).eq("id", row["id"]).execute()
    delete_expired()
    assert not database().table("files").select("id").eq("id", row["id"]).execute().data


def test_one_address_cannot_open_endless_requests(monkeypatch):
    monkeypatch.setattr(customer, "MAX_OPENED_PER_CALLER", 2)
    here = {"X-Real-IP": "192.0.2.77"}
    replies = [api.post("/api/requests", headers=here) for _ in range(3)]
    made.extend(r.json()["link_code"].partition(".")[0] for r in replies[:2])
    assert [r.status_code for r in replies] == [201, 201, 429]
    me, _ = opened()  # someone else
    assert api.get("/api/requests/me", headers=me).status_code == 200
