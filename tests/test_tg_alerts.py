"""The Telegram alerts, from the web request to the message, with a stand-in for Telegram and its database."""
from __future__ import annotations

import asyncio
import importlib
import json
from datetime import date, datetime, timedelta
from typing import Any

import httpx
import pytest
from fastapi.testclient import TestClient

from api.clock import IST
from api.index import app
from api.tg_alerts.client import TelegramAPIError, TelegramClient
from api.tg_alerts.config import load_config
from api.tg_alerts.engine import FIRST_CLASS, MUST_ATTEND, SAFE, plan_day
from api.tg_alerts.formatters import format_evening_alert, format_status, format_tomorrow
from api.tg_alerts.nightly import send_evening_alerts
from api.tg_alerts.snapshot import Snapshot
from api.tg_alerts.store import AlertStore, derive_student_key, mask_roll_number

from conftest import TEST_UID

router = importlib.import_module("api.tg_alerts.router")

SETTINGS = {
    "TELEGRAM_BOT_TOKEN": "123:secret-token",
    "TELEGRAM_BOT_USERNAME": "TestBot",
    "TELEGRAM_WEBHOOK_SECRET": "hook",
    "TELEGRAM_KEY_PEPPER": "pepper",
    "UPSTASH_REDIS_REST_URL": "https://redis.test",
    "UPSTASH_REDIS_REST_TOKEN": "redis-token",
    "CRON_SECRET": "cron",
    "APP_BASE_URL": "https://app.test",
}
MONDAY = date(2026, 12, 28)
SUNDAY_EVENING = datetime(2026, 12, 27, 20, 30, tzinfo=IST)


class FakeServices:
    """Answers like Upstash and Telegram, and keeps what was saved and sent."""

    def __init__(self) -> None:
        self.values: dict[str, str] = {}
        self.sets: dict[str, set[str]] = {}
        self.sent: list[tuple[int, str]] = []
        self.blocked: set[int] = set()
        self.down = ""

    def http(self) -> httpx.AsyncClient:
        return httpx.AsyncClient(transport=httpx.MockTransport(self.answer))

    def answer(self, request: httpx.Request) -> httpx.Response:
        if self.down and self.down in request.url.host:
            raise httpx.ConnectError("no connection", request=request)
        body = json.loads(request.content)
        if request.url.host == "redis.test":
            return httpx.Response(200, json={"result": self.redis(*body)})
        if request.url.path.endswith("/sendMessage"):
            if body["chat_id"] in self.blocked:
                return httpx.Response(403, json={"ok": False, "description": "Forbidden: bot was blocked"})
            self.sent.append((body["chat_id"], body["text"]))
        return httpx.Response(200, json={"ok": True, "result": {}})

    def redis(self, name: str, *args: Any) -> Any:
        if name == "SET":
            self.values[args[0]] = args[1]
        elif name == "GET":
            return self.values.get(args[0])
        elif name == "MGET":
            return [self.values.get(key) for key in args]
        elif name == "GETDEL":
            return self.values.pop(args[0], None)
        elif name == "DEL":
            return sum(self.values.pop(key, None) is not None for key in args)
        elif name == "SADD":
            self.sets.setdefault(args[0], set()).add(args[1])
        elif name == "SREM":
            self.sets.get(args[0], set()).discard(args[1])
        elif name == "SISMEMBER":
            return int(args[1] in self.sets.get(args[0], set()))
        elif name == "SMEMBERS":
            return sorted(self.sets.get(args[0], set()))
        else:
            raise AssertionError(f"Unexpected command {name}")
        return "OK"


@pytest.fixture
def services(monkeypatch):
    for name, value in SETTINGS.items():
        monkeypatch.setenv(name, value)
    fake = FakeServices()
    monkeypatch.setattr(router, "_open_http", fake.http)
    return fake


@pytest.fixture
def student_app(services, signed_in_cookies):
    return TestClient(app, cookies=signed_in_cookies)


def subject(code: str, attended: int, conducted: int, *parts: str, weight: int = 100) -> dict[str, Any]:
    return {
        "course_code": code,
        "course_name": f"Course {code}",
        "components": [{"ltps": part, "conducted": conducted} for part in parts or ("L",)],
        "modes": {
            "official": {"weighted_attended": attended * weight, "weighted_conducted": conducted * weight}
        },
    }


def slot(code: str, period: int, ltps: str = "L", **more: Any) -> dict[str, Any]:
    return {"course_code": code, "period_start": period, "period_end": period, "ltps": ltps, "room": "C1", **more}


def snapshot(subjects: list[dict[str, Any]], slots: list[dict[str, Any]], day: str = "MON", **more: Any) -> dict[str, Any]:
    return {
        "synced_at": "2026-12-27T10:00:00Z",
        "attendance": subjects,
        "timetable_weekly": {day: slots},
        **more,
    }


def plan(subjects, slots, day: date = MONDAY, **more: Any):
    key = ("MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN")[day.weekday()]
    return plan_day(Snapshot.model_validate(snapshot(subjects, slots, key, **more)), day)


def say(client: TestClient, text: str, chat: int = 7, secret: str = "hook", **chat_info: Any) -> httpx.Response:
    return client.post(
        "/api/telegram/webhook",
        json={"message": {"chat": {"id": chat, **chat_info}, "text": text}},
        headers={"X-Telegram-Bot-Api-Secret-Token": secret},
    )


def connect(client: TestClient, data: dict[str, Any], chat: int = 7) -> None:
    link = client.post("/api/telegram/link", json=data).json()
    assert link["url"] == f"https://t.me/TestBot?start={link['command'].split()[1]}"
    say(client, link["command"], chat)


# --- Whose data it is


def test_the_student_comes_from_the_sign_in_and_never_from_the_request(services, student_app):
    mine = snapshot([subject("A", 7, 10)], [slot("A", 1)])
    connect(student_app, mine)
    assert services.sets["tg:subscribers"] == {derive_student_key(TEST_UID, "pepper")}

    for path in ("link", "sync"):
        other = student_app.post(f"/api/telegram/{path}", json={**mine, "university_id": "2400099999"})
        assert other.status_code == 409


def test_nothing_works_without_signing_in(services):
    stranger = TestClient(app)
    data = {**snapshot([], []), "university_id": TEST_UID}
    assert stranger.post("/api/telegram/link", json=data).status_code == 401
    assert stranger.post("/api/telegram/sync", json=data).status_code == 401
    assert stranger.get("/api/telegram/status").status_code == 401
    assert stranger.delete("/api/telegram/link").status_code == 401
    assert services.values == {}


def test_only_telegram_and_the_schedule_may_call_the_bot(services, student_app):
    assert say(student_app, "/status", secret="wrong").status_code == 401
    assert student_app.get("/api/cron/erp-alerts").status_code == 401
    assert student_app.get("/api/cron/erp-alerts", headers={"Authorization": "Bearer cron"}).json()["checked"] == 0


def test_saved_data_names_nobody_and_holds_only_what_the_bot_needs(services, student_app):
    connect(student_app, {**snapshot([subject("A", 7, 10)], [slot("A", 1, faculty="Dr. X")]), "name": "Someone"})
    saved = " ".join([*services.values, *services.values.values()])
    assert TEST_UID not in saved and "Someone" not in saved and "Dr. X" not in saved
    assert mask_roll_number("2400040466") == "240004****"


# --- Connecting


def test_a_link_works_once_and_moves_the_alerts_to_the_newest_chat(services, student_app):
    data = snapshot([subject("A", 7, 10)], [slot("A", 1)])
    link = student_app.post("/api/telegram/link", json=data).json()
    say(student_app, link["command"], chat=1)
    assert "Connected" in services.sent[-1][1]
    say(student_app, link["command"], chat=2)
    assert services.sent[-1] == (2, router.format_link_expired())

    connect(student_app, data, chat=2)
    assert (1, "Your EasyKLERP alerts now go to another Telegram chat.") in services.sent
    assert student_app.get("/api/telegram/status").json()["connected"] is True
    say(student_app, "/status", chat=1)
    assert "not connected" in services.sent[-1][1]


def test_disconnecting_deletes_everything(services, student_app):
    connect(student_app, snapshot([subject("A", 7, 10)], [slot("A", 1)]))
    assert student_app.delete("/api/telegram/link").json() == {"connected": False}
    assert services.values == {} and services.sets["tg:subscribers"] == set()
    assert student_app.get("/api/telegram/status").json()["connected"] is False


def test_the_bot_stays_silent_in_groups(services, student_app):
    say(student_app, "/status", type="group")
    assert services.sent == []


def test_a_new_term_replaces_the_old_one_and_old_data_never_replaces_new(services, student_app):
    connect(student_app, snapshot([subject("OLD", 9, 10)], [slot("OLD", 1)]))
    key = derive_student_key(TEST_UID, "pepper")

    older = {**snapshot([subject("X", 1, 10)], []), "synced_at": "2026-12-20T10:00:00Z"}
    assert student_app.post("/api/telegram/sync", json=older).json() == {"synced": False}
    assert "OLD" in services.values[f"tg:snap:{key}"]

    new_term = {**snapshot([], []), "synced_at": "2026-12-28T10:00:00Z", "sem_id": "2"}
    store = AlertStore("https://redis.test", "t", services.http())
    assert asyncio.run(store.update_snapshot(key, Snapshot.model_validate(new_term))) is True
    assert "OLD" not in services.values[f"tg:snap:{key}"]


def test_a_site_without_the_settings_offers_no_alerts(monkeypatch, signed_in_cookies):
    for name in (*SETTINGS, "KV_REST_API_URL", "KV_REST_API_TOKEN"):
        monkeypatch.delenv(name, raising=False)
    client = TestClient(app, cookies=signed_in_cookies)
    assert client.get("/api/telegram/status").json() == {"configured": False, "connected": False}
    assert client.post("/api/telegram/link", json=snapshot([], [])).status_code == 503


@pytest.mark.parametrize("service", ["redis", "telegram"])
def test_a_telegram_problem_is_not_reported_as_an_erp_problem(services, student_app, service):
    connect(student_app, snapshot([subject("A", 7, 10)], [slot("A", 1)]))
    services.down = service
    answer = student_app.get("/api/telegram/status")
    if service == "redis":
        assert answer.status_code == 502
        assert "error_code" not in answer.json()
    assert say(student_app, "/status").json() == {"ok": True}


def test_the_database_of_vercel_is_found_under_its_other_names(monkeypatch):
    for name in ("UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN", "APP_BASE_URL"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("KV_REST_API_URL", "https://example.upstash.io/")
    monkeypatch.setenv("KV_REST_API_TOKEN", "kv-token")
    monkeypatch.setenv("VERCEL_PROJECT_PRODUCTION_URL", "easyklerp.vercel.app")
    config = load_config()
    assert (config.redis_url, config.redis_token) == ("https://example.upstash.io", "kv-token")
    assert config.app_base_url == "https://easyklerp.vercel.app"


# --- The numbers


def test_skipping_uses_the_same_weights_and_rounding_as_the_app():
    # 85 of 100: one lecture more keeps 85% (84.16 rounded up), two make 84% (83.34 rounded up)
    day = plan([subject("A", 85, 100)], [slot("A", 1), slot("A", 4)])
    assert [(c.now_pct, c.skip_pct, c.verdict) for c in day.classes] == [(85, 85, SAFE), (85, 85, SAFE)]
    assert [(s.classes, s.skip_pct) for s in day.adds_up] == [(2, 84)]
    assert day.has_risk

    # Two practical hours count as much as one lecture
    practical = plan([subject("A", 85, 100)], [slot("A", 1, "P", period_end=2)])
    assert (practical.classes[0].periods, practical.classes[0].skip_pct) == (2, 85)
    # 55 of 100 is 55%, not 56%
    assert plan([subject("A", 55, 100)], [slot("A", 1)]).classes[0].now_pct == 55


def test_a_subject_without_counted_classes_is_no_risk():
    day = plan([subject("NEW", 0, 0)], [slot("NEW", 3)])
    assert day.classes[0].verdict == FIRST_CLASS
    assert not day.has_risk
    assert "0%" not in format_tomorrow(day)
    assert "No classes counted yet: Course NEW." in format_status(Snapshot.model_validate(snapshot([subject("NEW", 0, 0)], [])))


def test_late_periods_have_no_made_up_time_and_come_last():
    day = plan([subject("A", 9, 10), subject("B", 9, 10)], [slot("B", 15, period_end=16), slot("A", 3)])
    assert [c.time for c in day.classes] == ["09:20", "Period 15–16"]


@pytest.mark.parametrize(
    ("day", "kind"),
    [
        (date(2026, 12, 25), "holiday"),
        (date(2026, 12, 27), "sunday"),
        (date(2027, 2, 9), "exam"),
        (date(2027, 4, 15), "after"),
        (date(2026, 12, 21), "before"),
    ],
)
def test_days_without_classes(day, kind):
    calendar = {
        "classworkStart": "2026-12-22",
        "lastInstructionDay": "2027-04-14",
        "holidays": [
            {"name": "Christmas", "date": "2026-12-25", "enabled": True},
            {"name": "Cancelled", "date": "2026-12-28", "enabled": False},
        ],
        "exclusions": [
            {"name": "SEM IN-1 Exams", "startDate": "2027-02-08", "endDate": "2027-02-13", "appliesTo": "all"},
            {"name": "Mid term", "startDate": "2026-12-28", "endDate": "2026-12-28", "alongWithClasswork": True},
        ],
    }
    new_term = [subject("A", 0, 0)]
    assert plan(new_term, [slot("A", 1)], day, calendar=calendar).closed.kind == kind
    assert plan(new_term, [slot("A", 1)], MONDAY, calendar=calendar).closed is None


def test_only_practicals_stop_during_lab_exams_and_counted_classes_beat_a_wrong_start_date():
    calendar = {
        "classworkStart": "2027-01-05",
        "lastInstructionDay": "2027-04-14",
        "exclusions": [{"name": "Lab exams", "startDate": "2026-12-28", "endDate": "2026-12-29", "appliesTo": "p_only"}],
    }
    day = plan([subject("A", 7, 10)], [slot("A", 1), slot("A", 3, "P")], calendar=calendar)
    assert [c.ltps for c in day.classes] == ["L"]


# --- The messages


def test_the_evening_message_says_what_to_do_and_escapes_names():
    risky = {**subject("A", 7, 10), "course_name": "OS & Networks <Lab>"}
    day = plan([risky, subject("B", 86, 100), subject("C", 100, 100)], [slot("A", 1), slot("B", 3), slot("C", 5)])
    text = format_evening_alert(day, age_days=2)
    assert text.startswith("<b>Tomorrow, Monday 28 December</b>")
    assert "OS &amp; Networks &lt;Lab&gt;" in text
    assert "70% now, 64% if you skip" in text
    assert "2 other classes are safe to skip." in text
    assert "These numbers are from 2 days ago." in text


def test_the_status_counts_in_the_class_type_the_subject_has():
    text = format_status(Snapshot.model_validate(snapshot([subject("SK", 0, 2, "S", weight=25)], [])))
    assert "Attend 6 skill hours in a row to reach 75%." in text


def evening(services: FakeServices, students: dict[str, tuple[int, dict[str, Any]]], now: datetime) -> dict[str, int]:
    async def _run() -> dict[str, int]:
        async with services.http() as http:
            store = AlertStore("https://redis.test", "t", http)
            for key, (chat, data) in students.items():
                await store.connect(key, chat, "2400****", Snapshot.model_validate(data))
            return await send_evening_alerts(store, TelegramClient("t", http), "https://app.test", now)

    return asyncio.run(_run())


def aged(data: dict[str, Any], days: int) -> dict[str, Any]:
    return {**data, "synced_at": (SUNDAY_EVENING - timedelta(days=days)).isoformat()}


def test_the_evening_job(services):
    services.blocked = {9}
    risky = snapshot([subject("A", 7, 10)], [slot("A", 1)])
    students = {
        "risky": (1, aged(risky, 1)),
        "safe": (2, aged(snapshot([subject("A", 100, 100)], [slot("A", 1)]), 1)),
        "old": (3, aged(risky, 5)),
        "gone": (4, aged(risky, 20)),
        "blocked": (9, aged(risky, 1)),
    }
    stats = evening(services, students, SUNDAY_EVENING)
    assert (stats["checked"], stats["sent"], stats["blocked"], stats["errors"]) == (5, 2, 1, 0)
    assert {chat for chat, _ in services.sent} == {1, 3}
    assert "5 days old" in dict(services.sent)[3]
    assert "blocked" not in services.sets["tg:subscribers"]

    # A second run on the same evening sends nothing, and old data is mentioned only once
    assert evening(services, {}, SUNDAY_EVENING)["sent"] == 0
    assert 3 not in {chat for chat, _ in services.sent[2:]}
    evening(services, {}, SUNDAY_EVENING + timedelta(days=1))
    assert [chat for chat, _ in services.sent].count(3) == 1


def test_no_message_before_a_holiday(services):
    friday = snapshot([subject("A", 7, 10)], [slot("A", 1)], day="FRI", synced_at="2026-12-24T09:00:00Z")
    assert evening(services, {"s": (1, friday)}, datetime(2026, 12, 24, 20, 30, tzinfo=IST))["sent"] == 0


def test_a_pause_is_kept_when_new_data_arrives(services, student_app):
    connect(student_app, snapshot([subject("A", 7, 10)], [slot("A", 1)]))
    button = {"id": "1", "data": "mute:7", "message": {"chat": {"id": 7}, "message_id": 3}}
    student_app.post(
        "/api/telegram/webhook",
        json={"callback_query": button},
        headers={"X-Telegram-Bot-Api-Secret-Token": "hook"},
    )
    assert services.sent[-1] == (7, "Paused for 7 days.")
    newer = {**snapshot([subject("A", 8, 10)], []), "synced_at": "2099-01-01T10:00:00Z"}
    assert student_app.post("/api/telegram/sync", json=newer).json() == {"synced": True}
    assert student_app.get("/api/telegram/status").json()["paused"] is True
    say(student_app, "/unmute")
    assert student_app.get("/api/telegram/status").json()["paused"] is False


def test_the_token_of_the_bot_stays_out_of_errors(services):
    services.down = "telegram"

    async def _send() -> None:
        async with services.http() as http:
            await TelegramClient("123:secret-token", http).send_message(1, "Hello")

    with pytest.raises(TelegramAPIError) as failure:
        asyncio.run(_send())
    assert "secret-token" not in repr(failure.value) and failure.value.__cause__ is None
