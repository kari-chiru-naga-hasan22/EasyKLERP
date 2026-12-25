from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from api.auth import COOKIE_SESSION, encrypt_payload
from api.index import app
from api.preferences.store import set_preferences_store_override


class FakePrefsRedisStore:
    def __init__(self, should_fail: bool = False) -> None:
        self.should_fail = should_fail
        self.data: dict[str, str] = {}

    async def get_raw(self, key: str) -> str | None:
        if self.should_fail:
            raise RuntimeError("Simulated Redis outage")
        return self.data.get(key)

    async def set_raw(self, key: str, value: str) -> None:
        if self.should_fail:
            raise RuntimeError("Simulated Redis outage")
        self.data[key] = value


@pytest.fixture()
def fake_prefs_store():
    store = FakePrefsRedisStore()
    set_preferences_store_override(store)
    yield store
    set_preferences_store_override(None)


def _session_cookie(username: str) -> str:
    return encrypt_payload({"cookies": {"PHPSESSID": "ok"}, "username": username})


def test_avatar_prefs_require_authentication(fake_prefs_store):
    client = TestClient(app)
    assert client.get("/api/preferences/avatar").status_code == 401
    assert client.put("/api/preferences/avatar", json={"type": "photo"}).status_code == 401


def test_avatar_prefs_strictly_isolated_per_student_and_no_pii_in_redis(fake_prefs_store):
    client = TestClient(app)
    uid_a = "2300031111"
    uid_b = "2300032222"

    # Student A saves an AniList character
    client.cookies.set(COOKIE_SESSION, _session_cookie(uid_a))
    payload_a = {
        "type": "anilist",
        "id": 64769,
        "name": "Shouyou Hinata",
        "imageUrl": "https://s4.anilist.co/file/anilistcdn/character/large/b64769-x.png",
        "fallbackImageUrl": "https://s4.anilist.co/file/anilistcdn/character/medium/b64769-x.png",
        "animeTitle": "Haikyuu!!",
    }
    r_put_a = client.put("/api/preferences/avatar", json=payload_a)
    assert r_put_a.status_code == 200
    assert r_put_a.json()["synced"] is True
    assert r_put_a.headers.get("Cache-Control") == "private, no-store"
    assert "Cookie" in (r_put_a.headers.get("Vary") or "")

    # Confirm zero raw university_id in Redis keys OR values
    serialized = repr(fake_prefs_store.data)
    assert uid_a not in serialized
    assert any(k.startswith("prefs:avatar:") for k in fake_prefs_store.data)

    # Student B has default photo (no bleed from Student A!)
    client.cookies.clear()
    client.cookies.set(COOKIE_SESSION, _session_cookie(uid_b))
    r_get_b = client.get("/api/preferences/avatar")
    assert r_get_b.status_code == 200
    assert r_get_b.json() == {"avatar": {"type": "photo"}, "synced": True}

    # Student A still gets their own avatar (simulating another device)
    client.cookies.clear()
    client.cookies.set(COOKIE_SESSION, _session_cookie(uid_a))
    r_get_a = client.get("/api/preferences/avatar")
    assert r_get_a.status_code == 200
    assert r_get_a.json()["avatar"]["id"] == 64769
    assert r_get_a.json()["avatar"]["name"] == "Shouyou Hinata"

    # Student A resets to photo
    r_reset_a = client.put("/api/preferences/avatar", json={"type": "photo"})
    assert r_reset_a.status_code == 200
    assert client.get("/api/preferences/avatar").json() == {"avatar": {"type": "photo"}, "synced": True}


def test_avatar_prefs_rejects_non_anilist_or_insecure_urls(fake_prefs_store):
    client = TestClient(app)
    client.cookies.set(COOKIE_SESSION, _session_cookie("2300031111"))

    bad_urls = [
        "http://s4.anilist.co/file/anilistcdn/character/large/x.png",
        "https://cdn.myanimelist.net/images/characters/1/1.webp",
        "https://evil.example.com/avatar.png",
        "javascript:alert(1)",
    ]
    for url in bad_urls:
        resp = client.put(
            "/api/preferences/avatar",
            json={"type": "anilist", "id": 1, "name": "Test", "imageUrl": url},
        )
        assert resp.status_code == 422, f"Expected 422 for {url}"


def test_avatar_prefs_fails_open_when_redis_is_down():
    failing = FakePrefsRedisStore(should_fail=True)
    set_preferences_store_override(failing)
    try:
        client = TestClient(app)
        client.cookies.set(COOKIE_SESSION, _session_cookie("2300031111"))

        r_get = client.get("/api/preferences/avatar")
        assert r_get.status_code == 200
        assert r_get.json() == {"avatar": {"type": "photo"}, "synced": False}

        r_put = client.put("/api/preferences/avatar", json={"type": "photo"})
        assert r_put.status_code == 200
        assert r_put.json()["synced"] is False
    finally:
        set_preferences_store_override(None)
