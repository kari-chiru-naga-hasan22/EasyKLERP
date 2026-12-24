"""The evening job: tells students which of tomorrow's classes they can't afford to skip."""
from __future__ import annotations

import asyncio
import logging
import time
from datetime import datetime, timedelta, timezone
from typing import Any, Optional

from api.clock import IST, ist_now

from .client import TelegramAPIError, TelegramBlockedError, TelegramClient
from .engine import age_in_days, plan_day
from .formatters import OLD_AFTER_DAYS, evening_keyboard, format_evening_alert, format_old_data, open_app_keyboard
from .snapshot import Snapshot
from .store import AlertStore

logger = logging.getLogger(__name__)

GIVE_UP_AFTER_DAYS = 14
_MESSAGES_PER_SECOND = 25  # Telegram allows about 30
_TIME_LIMIT_S = 50  # The server stops the whole job after 60 seconds


def is_paused(student: dict[str, Any], now: datetime) -> bool:
    until = student.get("muted_until")
    if not until or until == "indefinite":
        return bool(until)
    try:
        return now < datetime.fromisoformat(str(until))
    except (TypeError, ValueError):
        return False


def _asked_since(student: dict[str, Any], synced_at: datetime) -> bool:
    """Whether the student was already asked to update this data."""
    try:
        return datetime.fromisoformat(str(student.get("stale_nudged_at"))) > synced_at
    except (TypeError, ValueError):
        return False


def choose_message(
    student: dict[str, Any], snapshot: Snapshot, now: datetime, app_url: str
) -> Optional[tuple[str, dict[str, Any], dict[str, Any]]]:
    """The text and buttons for this evening and what to remember about it, or None to stay silent."""
    today = now.date().isoformat()
    if is_paused(student, now) or student.get("last_alert_date") == today or not snapshot.synced_at:
        return None

    plan = plan_day(snapshot, now.date() + timedelta(days=1))
    if plan.closed and plan.closed.kind != "holiday":
        return None
    age = age_in_days(snapshot.synced_at, now) or 0
    if age >= OLD_AFTER_DAYS:
        if age > GIVE_UP_AFTER_DAYS or _asked_since(student, snapshot.synced_at):
            return None
        remember = {"stale_nudged_at": now.astimezone(timezone.utc).isoformat(), "last_alert_date": today}
        return format_old_data(age), open_app_keyboard(app_url) or {}, remember
    if not plan.has_risk:
        return None
    return format_evening_alert(plan, age), evening_keyboard(app_url), {"last_alert_date": today}


async def send_evening_alerts(
    store: AlertStore, bot: TelegramClient, app_url: str, now: Optional[datetime] = None
) -> dict[str, int]:
    now = now.astimezone(IST) if now else ist_now()
    stats = {"checked": 0, "sent": 0, "silent": 0, "blocked": 0, "errors": 0, "not_reached": 0}
    stop_at = time.monotonic() + _TIME_LIMIT_S

    async def _tell(key: str, student: dict[str, Any], text: str, buttons: dict[str, Any], remember: dict[str, Any]):
        try:
            await bot.send_message(int(student["chat_id"]), text, buttons)
            await store.save_student(key, {**student, **remember})
            stats["sent"] += 1
        except TelegramBlockedError:
            await store.disconnect(key)
            stats["blocked"] += 1
        except TelegramAPIError as exc:
            logger.warning("Could not send an evening alert: %s", exc)
            stats["errors"] += 1

    keys = await store.subscribers()
    for start in range(0, len(keys), _MESSAGES_PER_SECOND):
        if time.monotonic() > stop_at:
            stats["not_reached"] = len(keys) - start
            logger.error("The evening job ran out of time. %s students were not checked.", stats["not_reached"])
            break
        messages = []
        for key, student, snapshot in await store.load_many(keys[start : start + _MESSAGES_PER_SECOND]):
            stats["checked"] += 1
            has_chat = student is not None and student.get("chat_id") is not None
            message = choose_message(student, snapshot, now, app_url) if has_chat else None
            if message:
                messages.append(_tell(key, student, *message))
            else:
                stats["silent"] += 1
        if messages:
            for result in await asyncio.gather(*messages, return_exceptions=True):
                if isinstance(result, BaseException):
                    logger.error("An evening alert failed: %r", result)
                    stats["errors"] += 1
            if start + _MESSAGES_PER_SECOND < len(keys):
                await asyncio.sleep(1.0)
    return stats
