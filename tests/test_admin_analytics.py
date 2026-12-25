from __future__ import annotations

import time
from typing import Any
from unittest.mock import AsyncMock, patch

import pytest
from fastapi.testclient import TestClient

from api.admin.auth import (
    ADMIN_COOKIE_NAME,
    create_admin_token,
    reset_local_rate_limits,
)
from api.analytics.store import (
    ist_day_str,
    ist_month_str,
    record_api_health,
    record_login_failure,
    record_login_success,
    record_pageview,
    set_analytics_store_override,
)
from api.auth import COOKIE_PREAUTH, encrypt_payload
from api.index import app


class FakeUpstashPipelineStore:
    """In-memory fake matching Upstash REST /pipeline semantics for tests."""

    def __init__(self, should_fail: bool = False) -> None:
        self.should_fail = should_fail
        self.commands_log: list[list[Any]] = []
        self.strings: dict[str, str] = {}
        self.sets: dict[str, set[str]] = {}
        self.hlls: dict[str, set[str]] = {}
        self.hashes: dict[str, dict[str, int]] = {}
        self.lists: dict[str, list[str]] = {}
        self.zsets: dict[str, dict[str, float]] = {}
        self.ttls: dict[str, int] = {}

    async def pipeline(self, commands: list[list[Any]], timeout: float = 3.0) -> list[Any]:
        if self.should_fail:
            raise RuntimeError("Simulated Upstash outage")
        self.commands_log.extend(commands)
        out: list[Any] = []
        for cmd in commands:
            op = str(cmd[0]).upper()
            if op == "PFADD":
                key, member = str(cmd[1]), str(cmd[2])
                s = self.hlls.setdefault(key, set())
                before = len(s)
                s.add(member)
                out.append(1 if len(s) > before else 0)
            elif op == "PFCOUNT":
                union: set[str] = set()
                for k in cmd[1:]:
                    union.update(self.hlls.get(str(k), set()))
                out.append(len(union))
            elif op == "INCR":
                key = str(cmd[1])
                val = int(self.strings.get(key, "0")) + 1
                self.strings[key] = str(val)
                out.append(val)
            elif op == "GET":
                out.append(self.strings.get(str(cmd[1])))
            elif op == "DEL":
                deleted = 0
                for k in cmd[1:]:
                    sk = str(k)
                    if sk in self.strings:
                        del self.strings[sk]
                        deleted += 1
                    if sk in self.lists:
                        del self.lists[sk]
                        deleted += 1
                    self.ttls.pop(sk, None)
                out.append(deleted)
            elif op == "EXPIRE":
                self.ttls[str(cmd[1])] = int(cmd[2])
                out.append(1)
            elif op == "TTL":
                out.append(self.ttls.get(str(cmd[1]), -1))
            elif op == "HINCRBY":
                key, field, delta = str(cmd[1]), str(cmd[2]), int(cmd[3])
                h = self.hashes.setdefault(key, {})
                h[field] = h.get(field, 0) + delta
                out.append(h[field])
            elif op == "HSET":
                key, field, val = str(cmd[1]), str(cmd[2]), str(cmd[3])
                h = self.hashes.setdefault(key, {})
                h[field] = val  # type: ignore[assignment]
                out.append(1)
            elif op == "HDEL":
                key = str(cmd[1])
                h = self.hashes.get(key, {})
                deleted = 0
                for field in cmd[2:]:
                    if str(field) in h:
                        del h[str(field)]
                        deleted += 1
                out.append(deleted)
            elif op == "HGETALL":
                h = self.hashes.get(str(cmd[1]), {})
                flat: list[Any] = []
                for k, v in h.items():
                    flat.extend([k, str(v)])
                out.append(flat)
            elif op == "ZADD":
                key, score, member = str(cmd[1]), float(cmd[2]), str(cmd[3])
                z = self.zsets.setdefault(key, {})
                z[member] = score
                out.append(1)
            elif op == "ZREMRANGEBYSCORE":
                key = str(cmd[1])
                max_score = float(cmd[3])
                z = self.zsets.get(key, {})
                to_del = [m for m, sc in z.items() if sc <= max_score]
                for m in to_del:
                    del z[m]
                out.append(len(to_del))
            elif op == "ZCARD":
                out.append(len(self.zsets.get(str(cmd[1]), {})))
            elif op == "SADD":
                key, member = str(cmd[1]), str(cmd[2])
                s = self.sets.setdefault(key, set())
                s.add(member)
                out.append(1)
            elif op == "SCARD":
                out.append(len(self.sets.get(str(cmd[1]), set())))
            elif op == "LPUSH":
                key, val = str(cmd[1]), str(cmd[2])
                lst = self.lists.setdefault(key, [])
                lst.insert(0, val)
                out.append(len(lst))
            elif op == "LTRIM":
                key, start, end = str(cmd[1]), int(cmd[2]), int(cmd[3])
                if key in self.lists:
                    self.lists[key] = self.lists[key][start : end + 1]
                out.append("OK")
            elif op == "LRANGE":
                key, start, end = str(cmd[1]), int(cmd[2]), int(cmd[3])
                out.append(list(self.lists.get(key, [])[start : end + 1]))
            else:
                out.append(None)
        return out


@pytest.fixture()
def fake_store():
    store = FakeUpstashPipelineStore()
    set_analytics_store_override(store)
    reset_local_rate_limits()
    yield store
    set_analytics_store_override(None)
    reset_local_rate_limits()


@pytest.fixture()
def admin_env(monkeypatch):
    monkeypatch.setenv("ADMIN_SECRET", "super-secret-admin-pass-12345")
    monkeypatch.setenv("EASYKLERP_SECRET_KEY", "test-fernet-base-secret-key")
    monkeypatch.setenv("TELEGRAM_KEY_PEPPER", "test-pepper-value")


def test_unconfigured_admin_secret_fails_closed(monkeypatch, fake_store):
    monkeypatch.delenv("ADMIN_SECRET", raising=False)
    client = TestClient(app)

    r_sess = client.get("/api/admin/session")
    assert r_sess.status_code == 200
    assert r_sess.json() == {"authenticated": False, "configured": False, "expiresAt": None}
    assert r_sess.headers.get("X-Robots-Tag") == "noindex, nofollow, noarchive"
    assert r_sess.headers.get("Cache-Control") == "no-store"

    r_login = client.post("/api/admin/login", json={"secret": "anything-at-all"})
    assert r_login.status_code == 503

    r_stats = client.get("/api/admin/stats")
    assert r_stats.status_code == 503

    # Too-short secret also fails closed
    monkeypatch.setenv("ADMIN_SECRET", "short")
    assert client.get("/api/admin/session").json()["configured"] is False
    assert client.post("/api/admin/login", json={"secret": "short"}).status_code == 503


def test_wrong_secret_returns_401_and_locks_out_after_5_attempts(admin_env, fake_store):
    client = TestClient(app)
    headers = {"x-vercel-forwarded-for": "203.0.113.42"}

    for attempt in range(4):
        resp = client.post("/api/admin/login", json={"secret": f"wrong-{attempt}"}, headers=headers)
        assert resp.status_code == 401

    resp_5 = client.post("/api/admin/login", json={"secret": "wrong-4"}, headers=headers)
    assert resp_5.status_code == 429
    assert int(resp_5.headers.get("Retry-After", "0")) > 0
    assert resp_5.json()["retryAfter"] > 0

    # Even the correct secret is blocked while locked out
    resp_6 = client.post(
        "/api/admin/login",
        json={"secret": "super-secret-admin-pass-12345"},
        headers=headers,
    )
    assert resp_6.status_code == 429


def test_correct_secret_sets_strict_cookie_and_allows_stats(admin_env, fake_store):
    client = TestClient(app)
    resp = client.post("/api/admin/login", json={"secret": "super-secret-admin-pass-12345"})
    assert resp.status_code == 200
    assert resp.json()["authenticated"] is True

    set_cookie = resp.headers.get("set-cookie", "")
    assert f"{ADMIN_COOKIE_NAME}=" in set_cookie
    assert "HttpOnly" in set_cookie
    assert "SameSite=strict" in set_cookie or "SameSite=Strict" in set_cookie
    assert "Path=/api" in set_cookie

    r_sess = client.get("/api/admin/session")
    assert r_sess.status_code == 200
    assert r_sess.json()["authenticated"] is True

    r_stats = client.get("/api/admin/stats?days=7")
    assert r_stats.status_code == 200
    assert r_stats.headers.get("X-Robots-Tag") == "noindex, nofollow, noarchive"
    assert r_stats.headers.get("Cache-Control") == "no-store"
    body = r_stats.json()
    assert body["days"] == 7
    assert body["redisConnected"] is True
    assert len(body["dailySeries"]) == 7


def test_tampered_and_expired_cookie_return_401_and_logout_clears(admin_env, fake_store):
    client = TestClient(app)

    # Tampered cookie
    client.cookies.set(ADMIN_COOKIE_NAME, "tampered.invalid-signature", path="/api")
    assert client.get("/api/admin/stats").status_code == 401

    # Expired cookie
    expired_token, _ = create_admin_token(now_ts=int(time.time()) - 50000)
    client.cookies.set(ADMIN_COOKIE_NAME, expired_token, path="/api")
    assert client.get("/api/admin/stats").status_code == 401

    # Login then logout
    client.cookies.clear()
    assert client.post("/api/admin/login", json={"secret": "super-secret-admin-pass-12345"}).status_code == 200
    assert client.get("/api/admin/stats").status_code == 200

    logout_resp = client.post("/api/admin/logout")
    assert logout_resp.status_code == 200
    assert logout_resp.json()["authenticated"] is False
    assert client.get("/api/admin/stats").status_code == 401


def test_telemetry_beacon_skips_admin_and_bots(admin_env, fake_store):
    client = TestClient(app)

    # Bot user-agent skipped
    r_bot = client.post(
        "/api/t",
        json={"vid": "visitor-bot-1", "view": "dashboard", "device": "desktop"},
        headers={"User-Agent": "Mozilla/5.0 (compatible; Googlebot/2.1)"},
    )
    assert r_bot.status_code == 204
    assert len(fake_store.commands_log) == 0

    # Admin cookie skipped
    token, _ = create_admin_token()
    client.cookies.set(ADMIN_COOKIE_NAME, token, path="/api")
    r_admin = client.post(
        "/api/t",
        json={"vid": "visitor-admin-1", "view": "dashboard", "device": "desktop"},
        headers={"User-Agent": "Mozilla/5.0 Chrome/130.0"},
    )
    assert r_admin.status_code == 204
    assert len(fake_store.commands_log) == 0

    # Normal student visit recorded
    client.cookies.clear()
    r_ok = client.post(
        "/api/t",
        json={"vid": "visitor-student-1", "view": "attendance", "device": "mobile"},
        headers={"User-Agent": "Mozilla/5.0 iPhone Safari/605.1.15"},
    )
    assert r_ok.status_code == 204
    assert len(fake_store.commands_log) > 0


def test_student_login_telemetry_hashes_university_id(admin_env, fake_store):
    raw_uid = "2300031234"
    client = TestClient(app)
    client.cookies.set(COOKIE_PREAUTH, encrypt_payload({"csrf": "c", "cookies": {}}))

    with patch("api.auth.perform_klerp_login", new=AsyncMock(return_value={"PHPSESSID": "abc"})):
        resp = client.post(
            "/api/auth/login",
            json={
                "username": raw_uid,
                "password": "secret-password",
                "captcha": "abcd",
                "auto_solve_captcha": False,
                "remember_me": False,
            },
        )
    assert resp.status_code == 200

    # Ensure raw student ID and password NEVER appear in any Redis command/key
    serialized = repr(fake_store.commands_log)
    assert raw_uid not in serialized
    assert "secret-password" not in serialized
    assert "analytics:hll:students:all" in serialized


def test_redis_failure_fails_open_on_beacon_and_login(admin_env):
    failing_store = FakeUpstashPipelineStore(should_fail=True)
    set_analytics_store_override(failing_store)
    try:
        client = TestClient(app)
        r_beacon = client.post(
            "/api/t",
            json={"vid": "visitor-failopen", "view": "dashboard", "device": "desktop"},
            headers={"User-Agent": "Mozilla/5.0 Chrome/130.0"},
        )
        assert r_beacon.status_code == 204

        client.cookies.set(COOKIE_PREAUTH, encrypt_payload({"csrf": "c", "cookies": {}}))
        with patch("api.auth.perform_klerp_login", new=AsyncMock(return_value={"PHPSESSID": "ok"})):
            r_login = client.post(
                "/api/auth/login",
                json={
                    "username": "2300039999",
                    "password": "pw",
                    "captcha": "1234",
                    "auto_solve_captcha": False,
                    "remember_me": False,
                },
            )
        assert r_login.status_code == 200
    finally:
        set_analytics_store_override(None)


@pytest.mark.anyio
async def test_admin_stats_accuracy(admin_env, fake_store):
    now = int(time.time())
    today = ist_day_str(now)
    month = ist_month_str(now)

    # Seed Telegram subscriber set
    fake_store.sets["tg:subscribers"] = {"sub_a", "sub_b", "sub_c"}

    # Record visitors, logins, failures, and API health
    await record_pageview("v1", "dashboard", "mobile", now_ts=now)
    await record_pageview("v1", "attendance", "mobile", now_ts=now)
    await record_pageview("v2", "attendance", "desktop", now_ts=now)
    await record_login_success("2300030001", now_ts=now)
    await record_login_success("2300030001", now_ts=now)  # duplicate student
    await record_login_success("2300030002", now_ts=now)
    await record_login_failure(now_ts=now)
    await record_api_health("ok", 200, now_ts=now)
    await record_api_health("ok", 400, now_ts=now)
    await record_api_health("timeout", 12000, now_ts=now)

    from api.analytics.store import fetch_admin_stats

    stats = await fetch_admin_stats(days=7, now_ts=now)
    assert stats["redisConnected"] is True
    assert stats["activeNow"] == 2
    assert stats["today"]["date"] == today
    assert stats["today"]["visitors"] == 2
    assert stats["today"]["pageviews"] == 3
    assert stats["today"]["uniqueStudents"] == 2
    assert stats["today"]["logins"] == 3
    assert stats["today"]["failedLogins"] == 1
    assert stats["today"]["mobileViews"] == 2
    assert stats["today"]["desktopViews"] == 1
    assert stats["thisMonth"]["month"] == month
    assert stats["thisMonth"]["visitors"] == 2
    assert stats["thisMonth"]["uniqueStudents"] == 2
    assert stats["allTime"]["telegramSubscribers"] == 3
    assert stats["featureBreakdown"][0]["view"] == "attendance"
    assert stats["featureBreakdown"][0]["count"] == 2
    assert stats["upstreamHealth"]["today"]["ok"] == 2
    assert stats["upstreamHealth"]["today"]["timeout"] == 1
    assert stats["upstreamHealth"]["today"]["total"] == 3
    assert stats["upstreamHealth"]["today"]["uptimePct"] == 66.67


def test_live_journeys_allowlist_no_raw_vid_and_stale_pruning(admin_env, fake_store):
    import json

    from api.analytics.store import SESSIONS_LIVE_KEY

    client = TestClient(app)
    raw_vid = "super-secret-visitor-uuid-987654"

    # Non-allowlisted pages are ignored
    for bad in ("/admin", "../../etc/passwd", "attendance?x=1"):
        r = client.post(
            "/api/t",
            json={"vid": raw_vid, "page": bad, "mode": "student", "trail": [bad]},
        )
        assert r.status_code == 204
    assert len(fake_store.commands_log) == 0

    # Valid trail > 10 entries is capped to 10; raw vid never exposed in sessions hash or /admin/stats
    long_trail = [
        "login", "home", "attendance", "timetable", "cgpa",
        "courses", "exams", "hall-ticket", "fees", "library",
        "counselling", "profile",
    ]
    r_ok = client.post(
        "/api/t",
        json={"vid": raw_vid, "page": "profile", "mode": "student", "trail": long_trail},
    )
    assert r_ok.status_code == 204

    sessions_hash = fake_store.hashes.get(SESSIONS_LIVE_KEY, {})
    assert len(sessions_hash) == 1
    assert raw_vid not in repr(sessions_hash)
    (tag, raw_entry) = next(iter(sessions_hash.items()))
    assert len(tag) == 4
    entry = json.loads(str(raw_entry))
    assert len(entry["trail"]) == 10
    assert entry["trail"][-1] == "profile"

    # Seed a stale (>30m) session and a home-only student session
    now = int(time.time())
    fake_store.hashes[SESSIONS_LIVE_KEY]["dead"] = json.dumps(  # type: ignore[assignment]
        {"tag": "dead", "mode": "guest", "current": "login", "trail": ["login"], "lastSeen": now - 2500}
    )
    fake_store.hashes[SESSIONS_LIVE_KEY]["beef"] = json.dumps(  # type: ignore[assignment]
        {"tag": "beef", "mode": "student", "current": "home", "trail": ["login", "home"], "lastSeen": now - 400}
    )

    token, _ = create_admin_token()
    client.cookies.set(ADMIN_COOKIE_NAME, token, path="/api")
    stats = client.get("/api/admin/stats?days=7").json()

    assert raw_vid not in json.dumps(stats)
    assert "staleSessionTags" not in stats
    # Stale "dead" session was lazily pruned by background HDEL
    assert "dead" not in fake_store.hashes.get(SESSIONS_LIVE_KEY, {})

    active_pages = {p["page"]: p["count"] for p in stats["activePages"]}
    assert active_pages == {"profile": 1, "home": 1}

    recent = stats["recentSessions"]
    assert len(recent) == 2
    by_tag = {s["tag"]: s for s in recent}
    assert by_tag[tag]["isLive"] is True
    assert by_tag[tag]["homeOnly"] is False
    assert by_tag["beef"]["isLive"] is False
    assert by_tag["beef"]["homeOnly"] is True

    assert stats["explorationDepth"]["studentVisitors"] == 1
    assert stats["explorationDepth"]["exploredBeyondHome"] == 1
    assert stats["explorationDepth"]["pct"] == 100.0
    assert stats["pagePopularity"][0]["page"] == "profile"


def test_exception_handler_504_and_503_recorded_in_api_health(admin_env, fake_store):
    from api.auth import KlerpTimeoutError, KlerpUnavailableError

    today = ist_day_str()
    client = TestClient(app)

    with (
        patch("api.index.KLERPClient"),
        patch("api.index.get_cached", return_value=None),
        patch(
            "api.index.fetch_attendance",
            new=AsyncMock(side_effect=KlerpTimeoutError("timed out", latency_ms=12000)),
        ),
    ):
        r504 = client.get("/api/attendance?year_id=29&sem_id=1")
    assert r504.status_code == 504

    with (
        patch("api.index.KLERPClient"),
        patch("api.index.get_cached", return_value=None),
        patch(
            "api.index.fetch_attendance",
            new=AsyncMock(
                side_effect=KlerpUnavailableError("down", upstream_status=503, latency_ms=800)
            ),
        ),
    ):
        r503 = client.get("/api/attendance?year_id=29&sem_id=1")
    assert r503.status_code == 503

    api_hash = fake_store.hashes.get(f"analytics:api:day:{today}", {})
    assert api_hash.get("timeout") == 1
    assert api_hash.get("unavailable") == 1
    assert api_hash.get("latency_count") == 2


def test_origin_check_allows_local_loopback_and_rejects_prod_cross_origin(
    monkeypatch, admin_env, fake_store
):
    client = TestClient(app)

    # Local dev (no VERCEL env): localhost:5173 -> 127.0.0.1:8000 allowed
    monkeypatch.delenv("VERCEL", raising=False)
    r_local = client.post(
        "/api/admin/login",
        json={"secret": "super-secret-admin-pass-12345"},
        headers={"Origin": "http://localhost:5173", "Host": "127.0.0.1:8000"},
    )
    assert r_local.status_code == 200

    # Prod (VERCEL=1): cross-origin rejected with 403
    monkeypatch.setenv("VERCEL", "1")
    r_cross = client.post(
        "/api/admin/login",
        json={"secret": "super-secret-admin-pass-12345"},
        headers={"Origin": "https://evil.example.com", "Host": "easyklerp.vercel.app"},
    )
    assert r_cross.status_code == 403
