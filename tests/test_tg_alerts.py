from __future__ import annotations

import asyncio
import json
import re
import secrets
from datetime import datetime, timedelta, timezone
from typing import Any

import pytest
from fastapi.testclient import TestClient

from api.index import app
from api.tg_alerts.client import TelegramBlockedError
from api.tg_alerts.engine import (
    IST,
    build_tomorrow_triage,
    classify_triage_verdict,
    get_slot_periods,
    get_staleness_tier,
    infer_slot_ltps,
    simulate_official_skip,
)
from api.tg_alerts.formatters import esc, format_nightly_alert, format_status_reply
from api.tg_alerts.router import _handle_webhook_update, run_nightly_cron
from api.tg_alerts.store import (
    derive_student_key,
    mask_roll_number,
    merge_snapshot,
    trim_snapshot,
)


class FakeStore:
    """In-memory UpstashStore drop-in with atomic GETDEL semantics."""

    def __init__(self) -> None:
        self.kv: dict[str, str] = {}
        self.sets: dict[str, set[str]] = {}

    async def save_token(
        self,
        token: str,
        student_key: str,
        roll_masked: str,
        pending_snapshot: dict[str, Any],
        ttl: int = 600,
    ) -> None:
        self.kv[f"tg:token:{token}"] = json.dumps(
            {
                "student_key": student_key,
                "roll_masked": roll_masked,
                "pending_snapshot": pending_snapshot,
            }
        )

    async def consume_token(self, token: str) -> dict[str, Any] | None:
        raw = self.kv.pop(f"tg:token:{token}", None)
        return json.loads(raw) if raw else None

    async def is_subscriber(self, student_key: str) -> bool:
        return student_key in self.sets.get("tg:subscribers", set())

    async def list_subscribers(self) -> list[str]:
        return sorted(self.sets.get("tg:subscribers", set()))

    async def get_student(self, student_key: str) -> dict[str, Any] | None:
        raw = self.kv.get(f"tg:student:{student_key}")
        return json.loads(raw) if raw else None

    async def save_student(self, student_key: str, data: dict[str, Any]) -> None:
        self.kv[f"tg:student:{student_key}"] = json.dumps(data)

    async def get_student_key_by_chat(self, chat_id: int) -> str | None:
        return self.kv.get(f"tg:chat:{chat_id}")

    async def get_snapshot(self, student_key: str) -> dict[str, Any] | None:
        raw = self.kv.get(f"tg:snap:{student_key}")
        return json.loads(raw) if raw else None

    async def save_snapshot(self, student_key: str, snap: dict[str, Any]) -> None:
        self.kv[f"tg:snap:{student_key}"] = json.dumps(snap)

    async def link_student(
        self,
        student_key: str,
        chat_id: int,
        roll_masked: str,
        pending_snapshot: dict[str, Any],
        now_iso: str | None = None,
    ) -> int | None:
        ts = now_iso or datetime.now(timezone.utc).isoformat()
        old = await self.get_student(student_key)
        old_chat: int | None = None
        if old and old.get("chat_id") is not None and int(old["chat_id"]) != int(chat_id):
            old_chat = int(old["chat_id"])
            self.kv.pop(f"tg:chat:{old_chat}", None)

        prev_key = self.kv.get(f"tg:chat:{int(chat_id)}")
        if prev_key and prev_key != student_key:
            await self.unsubscribe(prev_key)

        await self.save_student(
            student_key,
            {
                "chat_id": int(chat_id),
                "roll_masked": roll_masked,
                "muted_until": None,
                "last_synced_at": pending_snapshot.get("synced_at") or ts,
                "last_alert_date": None,
                "stale_nudged_at": None,
                "linked_at": ts,
            },
        )
        self.kv[f"tg:chat:{int(chat_id)}"] = student_key
        await self.save_snapshot(student_key, pending_snapshot)
        self.sets.setdefault("tg:subscribers", set()).add(student_key)
        return old_chat

    async def unsubscribe(self, student_key: str, chat_id: int | None = None) -> None:
        resolved = chat_id
        if resolved is None:
            st = await self.get_student(student_key)
            if st and st.get("chat_id") is not None:
                resolved = int(st["chat_id"])
        self.kv.pop(f"tg:student:{student_key}", None)
        self.kv.pop(f"tg:snap:{student_key}", None)
        if resolved is not None:
            self.kv.pop(f"tg:chat:{int(resolved)}", None)
        self.sets.setdefault("tg:subscribers", set()).discard(student_key)

    async def merge_and_sync_snapshot(
        self,
        student_key: str,
        attendance: list[dict[str, Any]] | None,
        timetable_weekly: dict[str, list[dict[str, Any]]] | None,
        synced_at: str | None = None,
    ) -> bool:
        if not await self.is_subscriber(student_key):
            return False
        existing = await self.get_snapshot(student_key)
        now_iso = synced_at or datetime.now(timezone.utc).isoformat()
        await self.save_snapshot(
            student_key,
            merge_snapshot(existing, attendance, timetable_weekly, synced_at=now_iso),
        )
        st = await self.get_student(student_key)
        if st:
            st["last_synced_at"] = now_iso
            st["stale_nudged_at"] = None
            await self.save_student(student_key, st)
        return True


class FakeTgClient:
    def __init__(self, blocked_chats: set[int] | None = None) -> None:
        self.sent: list[tuple[int, str, dict[str, Any] | None]] = []
        self.callbacks: list[tuple[str, str | None]] = []
        self.blocked_chats = blocked_chats or set()

    async def send_message(
        self, chat_id: int, text: str, reply_markup: dict[str, Any] | None = None
    ) -> dict[str, Any]:
        if chat_id in self.blocked_chats:
            raise TelegramBlockedError("blocked")
        self.sent.append((chat_id, text, reply_markup))
        return {"ok": True}

    async def edit_message_text(
        self, chat_id: int, message_id: int, text: str, reply_markup: dict[str, Any] | None = None
    ) -> dict[str, Any]:
        self.sent.append((chat_id, text, reply_markup))
        return {"ok": True}

    async def answer_callback_query(self, callback_query_id: str, text: str | None = None) -> dict[str, Any]:
        self.callbacks.append((callback_query_id, text))
        return {"ok": True}


def _make_subject(code: str, name: str, att: int, con: int) -> dict[str, Any]:
    return {
        "course_code": code,
        "course_name": name,
        "components": [{"ltps": "L", "conducted": con, "attended": att, "absent": con - att, "tcbr": 0, "fr_date": "N"}],
        "modes": {
            "official": {
                "weighted_attended": att * 100,
                "weighted_conducted": con * 100,
                "effective_conducted": con,
                "attended": att,
                "absent": con - att,
                "tcbr": 0,
                "percentage": int(-((-att * 100) // con)) if con else 0,
                "status": "safe",
                "bunk_85": {"L": {"skippable": 0, "recover": 0}},
                "bunk_75": {"L": {"skippable": 0, "recover": 0}},
            }
        },
    }


def test_student_key_hmac_and_masking():
    k1 = derive_student_key("2400040466", "pepper-1")
    k2 = derive_student_key("  2400040466  ", "pepper-1")
    k3 = derive_student_key("2400040466", "pepper-2")
    assert len(k1) == 32
    assert k1 == k2
    assert k1 != k3
    assert mask_roll_number("2400040466") == "240004****"
    assert mask_roll_number("AB1234") == "AB****34"


def test_token_url_safety_and_single_use_getdel():
    tok = secrets.token_urlsafe(16)
    assert len(tok) < 64
    assert re.fullmatch(r"[A-Za-z0-9_-]+", tok)

    store = FakeStore()
    asyncio.run(store.save_token(tok, "sk1", "240004****", {"synced_at": "2026-12-20T00:00:00Z"}))
    first = asyncio.run(store.consume_token(tok))
    second = asyncio.run(store.consume_token(tok))
    assert first is not None and first["student_key"] == "sk1"
    assert second is None


def test_ist_sunday_skip_and_weekday_rollover():
    subjects = [_make_subject("24CS101", "Algorithms", 7, 10)]  # 70% -> must_attend
    weekly = {
        "MON": [{"period_start": 1, "period_end": 1, "course_code": "24CS101", "ltps": "L", "room": "R101"}],
        "SUN": [{"period_start": 1, "period_end": 1, "course_code": "24CS101", "ltps": "L", "room": "R101"}],
    }
    # Saturday 8:30 PM IST -> tomorrow is Sunday
    sat_ist = datetime(2026, 12, 19, 20, 30, tzinfo=IST)
    sat_plan = build_tomorrow_triage(weekly, subjects, now=sat_ist)
    assert sat_plan.is_sunday is True
    assert sat_plan.has_risk is False

    # Sunday 8:30 PM IST -> tomorrow is Monday
    sun_ist = datetime(2026, 12, 20, 20, 30, tzinfo=IST)
    sun_plan = build_tomorrow_triage(weekly, subjects, now=sun_ist)
    assert sun_plan.is_sunday is False
    assert sun_plan.tomorrow_day_key == "MON"
    assert sun_plan.must_attend_count == 1
    assert sun_plan.has_risk is True


def test_morning_triage_parity_ltps_and_compounding():
    assert classify_triage_verdict(85) == "safe"
    assert classify_triage_verdict(84) == "condoned"
    assert classify_triage_verdict(75) == "condoned"
    assert classify_triage_verdict(74) == "must_attend"

    assert infer_slot_ltps({"label": "Lab (P)"}) == "P"
    assert get_slot_periods({"period_start": 3, "period_end": 4}) == 2

    # 85/100 = 85%. Skip 1L (100): ceil(8500/10100)=85 safe.
    # Skip 2P (2*50=100): ceil(8500/10100)=85 safe.
    # Skip 1L + 1L (200): ceil(8500/10200)=84 condoned (compounding!).
    assert simulate_official_skip(8500, 10000, {"L": 1}) == 85
    assert simulate_official_skip(8500, 10000, {"P": 2}) == 85
    assert simulate_official_skip(8500, 10000, {"L": 2}) == 84
    assert simulate_official_skip(8500, 10000, {"S": 1}) == 85  # weight 25 -> 8500/10025=84.78->85

    subjects = [_make_subject("24CS202", "OS & Networks <Lab>", 85, 100)]
    weekly = {
        "MON": [
            {"period_start": 1, "period_end": 1, "course_code": "24CS202", "ltps": "L", "room": "C201"},
            {"period_start": 4, "period_end": 4, "course_code": "24CS202", "ltps": "L", "room": "C201"},
        ]
    }
    sun_ist = datetime(2026, 12, 20, 20, 30, tzinfo=IST)
    plan = build_tomorrow_triage(weekly, subjects, now=sun_ist)
    assert plan.safe_count == 2
    assert len(plan.compounded) == 1
    assert plan.compounded[0].compounds_worse is True
    assert plan.compounded[0].after_all_skipped_pct == 84
    assert plan.compounded[0].after_verdict == "condoned"
    assert plan.has_risk is True

    msg = format_nightly_alert(plan)
    assert "OS &amp; Networks &lt;Lab&gt;" in msg
    assert "<Lab>" not in msg


def test_staleness_tiers_and_cron_idempotency():
    now = datetime(2026, 12, 20, 20, 30, tzinfo=IST)  # Sunday -> tomorrow is Monday
    assert get_staleness_tier((now - timedelta(days=3)).isoformat(), now=now)[0] == "active"
    assert get_staleness_tier((now - timedelta(days=5)).isoformat(), now=now)[0] == "stale_nudge"
    assert get_staleness_tier((now - timedelta(days=16)).isoformat(), now=now)[0] == "silent"

    store = FakeStore()
    tg = FakeTgClient(blocked_chats={999})
    risky_subj = [_make_subject("24CS101", "DBMS", 7, 10)]
    weekly = {"MON": [{"period_start": 1, "period_end": 1, "course_code": "24CS101", "ltps": "L"}]}

    async def setup_and_run():
        await store.link_student("sk_active", 101, "240001****", trim_snapshot(risky_subj, weekly, (now - timedelta(days=2)).isoformat()))
        await store.link_student("sk_stale", 102, "240002****", trim_snapshot(risky_subj, weekly, (now - timedelta(days=5)).isoformat()))
        await store.link_student("sk_silent", 103, "240003****", trim_snapshot(risky_subj, weekly, (now - timedelta(days=16)).isoformat()))
        await store.link_student("sk_blocked", 999, "240004****", trim_snapshot(risky_subj, weekly, (now - timedelta(days=1)).isoformat()))

        res1 = await run_nightly_cron(store, tg, "https://easyklerp.example", now=now)
        # Second run same day: idempotent for active & stale
        res2 = await run_nightly_cron(store, tg, "https://easyklerp.example", now=now)

        # Next day for stale student: stale_nudged_at already set -> stays silent
        res3 = await run_nightly_cron(store, tg, "https://easyklerp.example", now=now + timedelta(days=1))
        return res1, res2, res3, await store.is_subscriber("sk_blocked")

    r1, r2, r3, blocked_still_sub = asyncio.run(setup_and_run())
    assert r1["sent_alerts"] == 1
    assert r1["sent_stale"] == 1
    assert r1["pruned_blocked"] == 1
    assert blocked_still_sub is False

    assert r2["sent_alerts"] == 0
    assert r2["sent_stale"] == 0

    assert r3["sent_stale"] == 0


def test_relink_takeover_and_partial_sync_merge():
    store = FakeStore()
    tg = FakeTgClient()
    base_subj = [_make_subject("24CS101", "AI", 9, 10)]
    base_tt = {"MON": [{"period_start": 1, "period_end": 1, "course_code": "24CS101", "ltps": "L"}]}

    async def scenario():
        await store.save_token("tok1", "sk1", "240001****", trim_snapshot(base_subj, base_tt, "2026-12-19T00:00:00Z"))
        await _handle_webhook_update({"message": {"chat": {"id": 111}, "text": "/start tok1"}}, store, tg, "https://app")

        # Relink same student on new chat 222
        await store.save_token("tok2", "sk1", "240001****", trim_snapshot(base_subj, base_tt, "2026-12-19T01:00:00Z"))
        await _handle_webhook_update({"message": {"chat": {"id": 222}, "text": "/start tok2"}}, store, tg, "https://app")

        old_lookup = await store.get_student_key_by_chat(111)
        new_lookup = await store.get_student_key_by_chat(222)

        # Partial sync omitting timetable_weekly preserves existing timetable
        updated_subj = [_make_subject("24CS101", "AI", 8, 10)]
        wrote = await store.merge_and_sync_snapshot("sk1", updated_subj, {})
        snap = await store.get_snapshot("sk1")

        # Unsubscribed student sync is ignored
        unsub_wrote = await store.merge_and_sync_snapshot("unknown", updated_subj, {})
        return old_lookup, new_lookup, wrote, snap, unsub_wrote

    old_lookup, new_lookup, wrote, snap, unsub_wrote = asyncio.run(scenario())
    assert old_lookup is None
    assert new_lookup == "sk1"
    assert wrote is True
    assert snap is not None and "MON" in snap["timetable_weekly"]
    assert snap["attendance"][0]["modes"]["official"]["attended"] == 8
    assert unsub_wrote is False
    assert any(chat == 111 and "moved to another Telegram chat" in text for chat, text, _ in tg.sent)


def test_html_escaping_and_unconfigured_graceful_fallback(monkeypatch):
    assert esc("A & B <C> D") == "A &amp; B &lt;C&gt; D"
    status_msg = format_status_reply([_make_subject("24CS101", "Algo <1> & 2", 8, 10)])
    assert "Algo &lt;1&gt; &amp; 2" in status_msg

    # Ensure unconfigured env doesn't crash API routes
    for var in (
        "TELEGRAM_BOT_TOKEN",
        "TELEGRAM_BOT_USERNAME",
        "TELEGRAM_WEBHOOK_SECRET",
        "TELEGRAM_KEY_PEPPER",
        "UPSTASH_REDIS_REST_URL",
        "UPSTASH_REDIS_REST_TOKEN",
        "CRON_SECRET",
    ):
        monkeypatch.delenv(var, raising=False)

    client = TestClient(app)
    r_sync = client.post("/api/telegram/sync", json={"university_id": "2400040466"})
    assert r_sync.status_code == 200
    assert r_sync.json() == {"synced": False, "reason": "unconfigured"}

    r_link = client.post("/api/telegram/link", json={"university_id": "2400040466"})
    assert r_link.status_code == 503


def test_kv_rest_env_fallback(monkeypatch):
    from api.tg_alerts.config import load_config

    for var in (
        "UPSTASH_REDIS_REST_URL",
        "UPSTASH_REDIS_REST_TOKEN",
        "APP_BASE_URL",
    ):
        monkeypatch.delenv(var, raising=False)

    monkeypatch.setenv("KV_REST_API_URL", "https://example.upstash.io/")
    monkeypatch.setenv("KV_REST_API_TOKEN", "kv-token")
    monkeypatch.setenv("VERCEL_PROJECT_PRODUCTION_URL", "easyklerp.vercel.app")
    cfg = load_config()
    assert cfg.redis_url == "https://example.upstash.io"
    assert cfg.redis_token == "kv-token"
    assert cfg.app_base_url == "https://easyklerp.vercel.app"


def test_link_endpoint_returns_app_and_manual_fallback(monkeypatch):
    monkeypatch.setenv("TELEGRAM_BOT_USERNAME", "EasyKLERPBot")
    monkeypatch.setenv("TELEGRAM_KEY_PEPPER", "test-pepper")
    monkeypatch.setenv("UPSTASH_REDIS_REST_URL", "https://example.upstash.io")
    monkeypatch.setenv("UPSTASH_REDIS_REST_TOKEN", "test-token")

    import importlib

    fake_store = FakeStore()
    tg_router_module = importlib.import_module("api.tg_alerts.router")
    monkeypatch.setattr(tg_router_module, "_get_store", lambda: fake_store)

    client = TestClient(app)
    res = client.post(
        "/api/telegram/link",
        json={
            "university_id": "2400040466",
            "attendance": [_make_subject("24CS101", "Algorithms", 8, 10)],
            "timetable_weekly": {"MON": [{"period_start": 1, "period_end": 1, "course_code": "24CS101", "ltps": "L"}]},
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert body["bot_username"] == "EasyKLERPBot"
    assert body["expires_in_seconds"] == 600
    assert body["start_command"].startswith("/start ")

    token = body["start_command"].split(" ", 1)[1]
    assert len(token) < 64
    assert body["deep_link_url"] == f"https://t.me/EasyKLERPBot?start={token}"
    assert body["tg_app_url"] == f"tg://resolve?domain=EasyKLERPBot&start={token}"

    consumed = asyncio.run(fake_store.consume_token(token))
    assert consumed is not None
    assert consumed["roll_masked"] == "240004****"
