from __future__ import annotations

import asyncio
import hmac
import logging
import secrets
from datetime import datetime, timedelta, timezone
from typing import Any

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

from .client import TelegramAPIError, TelegramBlockedError, TelegramClient
from .config import load_config
from .engine import (
    build_tomorrow_triage,
    get_staleness_tier,
    is_muted,
    to_ist,
)
from .formatters import (
    format_linked_welcome,
    format_nightly_alert,
    format_stale_nudge,
    format_start_unlinked,
    format_status_reply,
    format_token_expired,
    format_tomorrow_reply,
    mute_options_keyboard,
    nightly_alert_keyboard,
    refresh_keyboard,
)
from .store import (
    TOKEN_TTL_SECONDS,
    UpstashStore,
    derive_student_key,
    mask_roll_number,
    trim_snapshot,
)

logger = logging.getLogger(__name__)
router = APIRouter()


class LinkRequest(BaseModel):
    university_id: str = Field(..., min_length=1)
    attendance: list[dict[str, Any]] = Field(default_factory=list)
    timetable_weekly: dict[str, list[dict[str, Any]]] = Field(default_factory=dict)
    synced_at: str | None = None


class SyncRequest(BaseModel):
    university_id: str = Field(..., min_length=1)
    attendance: list[dict[str, Any]] | None = None
    timetable_weekly: dict[str, list[dict[str, Any]]] | None = None
    synced_at: str | None = None


def _get_store() -> UpstashStore:
    cfg = load_config()
    return UpstashStore(cfg.redis_url, cfg.redis_token)


def _get_tg() -> TelegramClient:
    cfg = load_config()
    return TelegramClient(cfg.bot_token)


@router.post("/api/telegram/link")
async def telegram_link(payload: LinkRequest):
    cfg = load_config()
    if not cfg.is_link_configured():
        raise HTTPException(status_code=503, detail="Telegram alerts not configured")

    uid = payload.university_id.strip()
    if not uid:
        raise HTTPException(status_code=400, detail="university_id is required")

    student_key = derive_student_key(uid, cfg.key_pepper)
    roll_masked = mask_roll_number(uid)
    pending_snapshot = trim_snapshot(
        payload.attendance, payload.timetable_weekly, synced_at=payload.synced_at
    )
    token = secrets.token_urlsafe(16)

    store = _get_store()
    await store.save_token(
        token=token,
        student_key=student_key,
        roll_masked=roll_masked,
        pending_snapshot=pending_snapshot,
        ttl=TOKEN_TTL_SECONDS,
    )

    return {
        "deep_link_url": f"https://t.me/{cfg.bot_username}?start={token}",
        "tg_app_url": f"tg://resolve?domain={cfg.bot_username}&start={token}",
        "start_command": f"/start {token}",
        "bot_username": cfg.bot_username,
        "expires_in_seconds": TOKEN_TTL_SECONDS,
    }


@router.post("/api/telegram/sync")
async def telegram_sync(payload: SyncRequest):
    cfg = load_config()
    if not cfg.is_sync_configured():
        return {"synced": False, "reason": "unconfigured"}

    uid = payload.university_id.strip()
    if not uid:
        return {"synced": False, "reason": "missing_uid"}

    student_key = derive_student_key(uid, cfg.key_pepper)
    store = _get_store()
    try:
        written = await store.merge_and_sync_snapshot(
            student_key=student_key,
            attendance=payload.attendance,
            timetable_weekly=payload.timetable_weekly,
            synced_at=payload.synced_at,
        )
    except Exception:
        logger.exception("telegram_sync failed")
        return {"synced": False, "reason": "error"}

    return {"synced": written}


async def _apply_mute(
    store: UpstashStore,
    student_key: str,
    action: str,
) -> str:
    student = await store.get_student(student_key)
    if not student:
        return "Not connected yet."
    if action == "mute:3":
        until = (datetime.now(timezone.utc) + timedelta(days=3)).isoformat()
        student["muted_until"] = until
        label = "Muted nightly alerts for 3 days."
    elif action == "mute:7":
        until = (datetime.now(timezone.utc) + timedelta(days=7)).isoformat()
        student["muted_until"] = until
        label = "Muted nightly alerts for 7 days."
    elif action == "mute:forever":
        student["muted_until"] = "indefinite"
        label = "Muted nightly alerts until you send /unmute."
    else:
        student["muted_until"] = None
        label = "Alerts resumed! You'll get 8:30 PM IST alerts when needed."
    await store.save_student(student_key, student)
    return label


async def _handle_webhook_update(
    update: dict[str, Any],
    store: UpstashStore,
    tg: TelegramClient,
    app_base_url: str,
) -> None:
    callback = update.get("callback_query")
    if isinstance(callback, dict):
        cb_id = str(callback.get("id") or "")
        data = str(callback.get("data") or "")
        msg = callback.get("message") or {}
        chat = msg.get("chat") or {}
        chat_id = chat.get("id")
        message_id = msg.get("message_id")
        if chat_id is None:
            return
        chat_id = int(chat_id)
        student_key = await store.get_student_key_by_chat(chat_id)
        if not student_key:
            if cb_id:
                await tg.answer_callback_query(cb_id, "Account not linked.")
            return
        if data in ("mute:3", "mute:7", "mute:forever", "unmute"):
            reply_text = await _apply_mute(store, student_key, data)
            if cb_id:
                await tg.answer_callback_query(cb_id, reply_text)
            if message_id is not None:
                try:
                    await tg.edit_message_text(chat_id, int(message_id), reply_text)
                except TelegramAPIError:
                    await tg.send_message(chat_id, reply_text)
            else:
                await tg.send_message(chat_id, reply_text)
        elif cb_id:
            await tg.answer_callback_query(cb_id)
        return

    message = update.get("message")
    if not isinstance(message, dict):
        return
    chat = message.get("chat") or {}
    chat_id = chat.get("id")
    if chat_id is None:
        return
    chat_id = int(chat_id)
    text = str(message.get("text") or "").strip()
    if not text:
        return

    parts = text.split(maxsplit=1)
    cmd = parts[0].split("@")[0].lower()
    arg = parts[1].strip() if len(parts) > 1 else ""

    if cmd == "/start":
        if not arg:
            await tg.send_message(
                chat_id,
                format_start_unlinked(),
                reply_markup=refresh_keyboard(app_base_url),
            )
            return

        token_data = await store.consume_token(arg)
        if not token_data:
            await tg.send_message(
                chat_id,
                format_token_expired(),
                reply_markup=refresh_keyboard(app_base_url),
            )
            return

        student_key = str(token_data["student_key"])
        roll_masked = str(token_data.get("roll_masked") or "****")
        pending = token_data.get("pending_snapshot") or {}

        old_chat_id = await store.link_student(
            student_key=student_key,
            chat_id=chat_id,
            roll_masked=roll_masked,
            pending_snapshot=pending,
        )
        if old_chat_id is not None:
            try:
                await tg.send_message(
                    old_chat_id,
                    "Your EasyKLERP alerts were moved to another Telegram chat.",
                )
            except (TelegramBlockedError, TelegramAPIError):
                pass

        await tg.send_message(chat_id, format_linked_welcome(roll_masked))
        return

    student_key = await store.get_student_key_by_chat(chat_id)
    if not student_key:
        await tg.send_message(
            chat_id,
            format_start_unlinked(),
            reply_markup=refresh_keyboard(app_base_url),
        )
        return

    if cmd == "/tomorrow":
        snap = await store.get_snapshot(student_key) or {}
        student = await store.get_student(student_key) or {}
        _, age_days = get_staleness_tier(student.get("last_synced_at") or snap.get("synced_at"))
        plan = build_tomorrow_triage(snap.get("timetable_weekly"), snap.get("attendance"))
        await tg.send_message(
            chat_id,
            format_tomorrow_reply(plan, age_days=age_days),
            reply_markup=refresh_keyboard(app_base_url) if age_days >= 4 else None,
        )
    elif cmd == "/status":
        snap = await store.get_snapshot(student_key) or {}
        student = await store.get_student(student_key) or {}
        _, age_days = get_staleness_tier(student.get("last_synced_at") or snap.get("synced_at"))
        await tg.send_message(
            chat_id,
            format_status_reply(snap.get("attendance") or [], age_days=age_days),
            reply_markup=refresh_keyboard(app_base_url) if age_days >= 4 else None,
        )
    elif cmd == "/mute":
        await tg.send_message(
            chat_id,
            "How long should I pause nightly alerts?",
            reply_markup=mute_options_keyboard(),
        )
    elif cmd == "/unmute":
        msg_text = await _apply_mute(store, student_key, "unmute")
        await tg.send_message(chat_id, msg_text)
    elif cmd == "/stop":
        await store.unsubscribe(student_key, chat_id=chat_id)
        await tg.send_message(
            chat_id,
            "Disconnected and deleted all your EasyKLERP alert data.",
        )


@router.post("/api/telegram/webhook")
async def telegram_webhook(request: Request):
    cfg = load_config()
    if not cfg.is_webhook_configured():
        raise HTTPException(status_code=503, detail="Telegram webhook not configured")

    secret = request.headers.get("X-Telegram-Bot-Api-Secret-Token", "")
    if not secret or not hmac.compare_digest(secret, cfg.webhook_secret):
        raise HTTPException(status_code=401, detail="Unauthorized")

    try:
        update = await request.json()
    except Exception:
        return {"ok": True}

    store = _get_store()
    tg = _get_tg()
    try:
        await _handle_webhook_update(update, store, tg, cfg.app_base_url)
    except TelegramBlockedError:
        pass
    except Exception:
        logger.exception("Webhook update handling failed")
    return {"ok": True}


async def run_nightly_cron(
    store: UpstashStore,
    tg: TelegramClient,
    app_base_url: str,
    now: datetime | None = None,
    chunk_size: int = 20,
) -> dict[str, int]:
    stats = {
        "checked": 0,
        "sent_alerts": 0,
        "sent_stale": 0,
        "skipped_safe": 0,
        "skipped_muted": 0,
        "pruned_blocked": 0,
        "errors": 0,
    }
    now_ist = to_ist(now)
    today_ymd = now_ist.strftime("%Y-%m-%d")
    subscribers = await store.list_subscribers()
    if not subscribers:
        return stats

    async def process_one(student_key: str) -> None:
        stats["checked"] += 1
        student = await store.get_student(student_key)
        if not student or student.get("chat_id") is None:
            return
        chat_id = int(student["chat_id"])

        if is_muted(student, now=now_ist):
            stats["skipped_muted"] += 1
            return

        if student.get("last_alert_date") == today_ymd:
            stats["skipped_safe"] += 1
            return

        snap = await store.get_snapshot(student_key) or {}
        last_synced = student.get("last_synced_at") or snap.get("synced_at")
        tier, age_days = get_staleness_tier(last_synced, now=now_ist)

        if tier == "silent":
            stats["skipped_safe"] += 1
            return

        if tier == "stale_nudge":
            if student.get("stale_nudged_at"):
                stats["skipped_safe"] += 1
                return
            try:
                await tg.send_message(
                    chat_id,
                    format_stale_nudge(age_days),
                    reply_markup=refresh_keyboard(app_base_url),
                )
                student["stale_nudged_at"] = now_ist.isoformat()
                student["last_alert_date"] = today_ymd
                await store.save_student(student_key, student)
                stats["sent_stale"] += 1
            except TelegramBlockedError:
                await store.unsubscribe(student_key, chat_id=chat_id)
                stats["pruned_blocked"] += 1
            except Exception:
                logger.exception("Failed sending stale nudge")
                stats["errors"] += 1
            return

        plan = build_tomorrow_triage(
            snap.get("timetable_weekly"), snap.get("attendance"), now=now_ist
        )
        if plan.is_sunday or not plan.slots or not plan.has_risk:
            stats["skipped_safe"] += 1
            return

        try:
            await tg.send_message(
                chat_id,
                format_nightly_alert(plan, age_days=age_days),
                reply_markup=nightly_alert_keyboard(app_base_url),
            )
            student["last_alert_date"] = today_ymd
            await store.save_student(student_key, student)
            stats["sent_alerts"] += 1
        except TelegramBlockedError:
            await store.unsubscribe(student_key, chat_id=chat_id)
            stats["pruned_blocked"] += 1
        except Exception:
            logger.exception("Failed sending nightly alert")
            stats["errors"] += 1

    for i in range(0, len(subscribers), chunk_size):
        chunk = subscribers[i : i + chunk_size]
        await asyncio.gather(*(process_one(sk) for sk in chunk), return_exceptions=True)
        if i + chunk_size < len(subscribers):
            await asyncio.sleep(1.0)

    return stats


@router.get("/api/cron/erp-alerts")
async def cron_erp_alerts(request: Request):
    cfg = load_config()
    if not cfg.is_cron_configured():
        raise HTTPException(status_code=503, detail="Telegram cron not configured")

    auth = request.headers.get("Authorization", "")
    expected = f"Bearer {cfg.cron_secret}"
    if not auth or not hmac.compare_digest(auth, expected):
        raise HTTPException(status_code=401, detail="Unauthorized")

    store = _get_store()
    tg = _get_tg()
    return await run_nightly_cron(store, tg, cfg.app_base_url)
