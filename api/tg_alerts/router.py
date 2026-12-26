from __future__ import annotations

import hmac
import logging
import secrets
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from typing import Any, AsyncIterator

import httpx
from fastapi import APIRouter, HTTPException, Request, Response

from api.auth import KLERPClient
from api.clock import ist_now

from .client import TelegramAPIError, TelegramBlockedError, TelegramClient
from .config import TgConfig, load_config
from .engine import age_in_days, plan_day
from .formatters import (
    OLD_AFTER_DAYS,
    format_connected,
    format_help,
    format_link_expired,
    format_not_connected,
    format_status,
    format_tomorrow,
    open_app_keyboard,
    pause_keyboard,
)
from .nightly import is_paused, send_evening_alerts
from .snapshot import Snapshot, Text
from .store import TOKEN_TTL_SECONDS, AlertStore, AlertStoreError, derive_student_key, mask_roll_number

logger = logging.getLogger(__name__)
router = APIRouter()

_PAUSES = {
    "mute:3": (3, "Paused for 3 days."),
    "mute:7": (7, "Paused for 7 days."),
    "mute:forever": (None, "Paused until you send /unmute."),
}


class AppSnapshot(Snapshot):
    """A snapshot as the app sends it, with the student it belongs to."""

    university_id: Text = ""


def _default_open_http() -> httpx.AsyncClient:
    return httpx.AsyncClient(timeout=10.0)


_open_http = _default_open_http


@asynccontextmanager
async def _services(config: TgConfig) -> AsyncIterator[tuple[AlertStore, TelegramClient]]:
    """
    The database and the bot for one request. Their failures get their own answer, so the app never
    tells students that the ERP is down because Telegram is.
    """
    from api.http_pool import get_external_http, get_redis_http

    if _open_http is not _default_open_http:
        # Respect test hooks that monkeypatch _open_http
        async with _open_http() as http:
            try:
                yield (
                    AlertStore(config.redis_url, config.redis_token, http),
                    TelegramClient(config.bot_token, http),
                )
            except (AlertStoreError, TelegramAPIError) as exc:
                logger.error("Telegram alerts failed: %r", exc)
                raise HTTPException(
                    status_code=502, detail="Telegram alerts are not answering right now. Try again in a minute."
                ) from None
        return

    try:
        yield (
            AlertStore(config.redis_url, config.redis_token, get_redis_http()),
            TelegramClient(config.bot_token, get_external_http()),
        )
    except (AlertStoreError, TelegramAPIError) as exc:
        logger.error("Telegram alerts failed: %r", exc)
        raise HTTPException(
            status_code=502, detail="Telegram alerts are not answering right now. Try again in a minute."
        ) from None


def _required_config() -> TgConfig:
    config = load_config()
    if not config.is_configured():
        raise HTTPException(status_code=503, detail="Telegram alerts are not set up on this site.")
    return config


def _signed_in_student(request: Request, response: Response, claimed_id: str = "") -> str:
    """The student of this session. What the app says never decides whose data is read or changed."""
    username = KLERPClient(request, response).username.strip()
    if not username or username == "student":
        raise HTTPException(status_code=401, detail="Sign in to manage Telegram alerts.")
    if claimed_id and claimed_id.upper() != username.upper():
        raise HTTPException(status_code=409, detail="This data belongs to another student.")
    return username


def _checked(payload: AppSnapshot) -> Snapshot:
    snapshot = Snapshot(**{name: getattr(payload, name) for name in Snapshot.model_fields})
    now = datetime.now(timezone.utc)
    if snapshot.synced_at is None or snapshot.synced_at > now:
        snapshot.synced_at = now
    return snapshot


def _check_secret(given: str, expected: str) -> None:
    if not hmac.compare_digest(given.encode(), expected.encode()):
        raise HTTPException(status_code=401, detail="Unauthorized")


@router.get("/api/telegram/status")
async def telegram_status(request: Request, response: Response):
    """Whether this site offers alerts and whether this student gets them."""
    config = load_config()
    missing = config.missing()
    if missing:
        if config.bot_token or config.bot_username:
            logger.warning("Telegram alerts are off, because these are not set: %s", ", ".join(missing))
        return {"configured": False, "connected": False}
    key = derive_student_key(_signed_in_student(request, response), config.key_pepper)
    async with _services(config) as (store, _bot):
        student = await store.student(key)
        snapshot = await store.snapshot(key) if student else None
    return {
        "configured": True,
        "connected": student is not None,
        "paused": bool(student and is_paused(student, ist_now())),
        "synced_at": snapshot.synced_at if snapshot else None,
        "bot_username": config.bot_username,
    }


@router.post("/api/telegram/link")
async def telegram_link(payload: AppSnapshot, request: Request, response: Response):
    """A link that connects this student to the Telegram account that opens it. Works once."""
    config = _required_config()
    username = _signed_in_student(request, response, payload.university_id)
    token = secrets.token_urlsafe(16)
    async with _services(config) as (store, _bot):
        await store.save_token(
            token, derive_student_key(username, config.key_pepper), mask_roll_number(username), _checked(payload)
        )
    return {
        "url": f"https://t.me/{config.bot_username}?start={token}",
        "command": f"/start {token}",
        "bot_username": config.bot_username,
        "expires_in_seconds": TOKEN_TTL_SECONDS,
    }


@router.delete("/api/telegram/link")
async def telegram_unlink(request: Request, response: Response):
    config = _required_config()
    key = derive_student_key(_signed_in_student(request, response), config.key_pepper)
    async with _services(config) as (store, bot):
        chat_id = await store.disconnect(key)
        if chat_id is not None:
            await _send_quietly(bot, chat_id, "Alerts were turned off in EasyKLERP, and your data here is deleted.")
    return {"connected": False}


@router.post("/api/telegram/sync")
async def telegram_sync(payload: AppSnapshot, request: Request, response: Response):
    """Newer attendance for the evening message. Ignored for students without alerts."""
    config = _required_config()
    username = _signed_in_student(request, response, payload.university_id)
    async with _services(config) as (store, _bot):
        saved = await store.update_snapshot(derive_student_key(username, config.key_pepper), _checked(payload))
    return {"synced": saved}


async def _send_quietly(bot: TelegramClient, chat_id: int, text: str) -> None:
    """For messages that are only a courtesy."""
    try:
        await bot.send_message(chat_id, text)
    except TelegramAPIError as exc:
        logger.info("Could not send a message: %s", exc)


async def _set_pause(store: AlertStore, key: str, action: str) -> str:
    student = await store.student(key)
    if student is None:
        return "This chat is not connected."
    days, answer = _PAUSES.get(action, (0, "The evening message is on again."))
    if days is None:
        student["muted_until"] = "indefinite"
    else:
        student["muted_until"] = (datetime.now(timezone.utc) + timedelta(days=days)).isoformat() if days else None
    await store.save_student(key, student)
    return answer


async def _handle_button(callback: dict[str, Any], store: AlertStore, bot: TelegramClient) -> None:
    message = callback.get("message") or {}
    chat_id = (message.get("chat") or {}).get("id")
    if chat_id is None:
        return
    key = await store.student_of_chat(int(chat_id))
    action = str(callback.get("data") or "")
    known = action in _PAUSES or action == "unmute"
    answer = "This chat is not connected."
    if key:
        answer = await _set_pause(store, key, action) if known else ""
    await bot.answer_button(str(callback.get("id") or ""), answer)
    if key and known:
        # Said in the chat too, so the student can see it later
        await bot.send_message(int(chat_id), answer)


async def _handle_start(token: str, chat_id: int, store: AlertStore, bot: TelegramClient, app_url: str) -> None:
    pending = await store.use_token(token) if token else None
    if pending is None:
        text = format_link_expired() if token else format_not_connected()
        await bot.send_message(chat_id, text, open_app_keyboard(app_url))
        return
    roll = str(pending.get("roll_masked") or "****")
    snapshot = Snapshot.model_validate(pending.get("pending_snapshot") or {})
    old_chat = await store.connect(str(pending["student_key"]), chat_id, roll, snapshot)
    if old_chat is not None:
        await _send_quietly(bot, old_chat, "Your EasyKLERP alerts now go to another Telegram chat.")
    await bot.send_message(chat_id, format_connected(roll))


async def _handle_message(message: dict[str, Any], store: AlertStore, bot: TelegramClient, app_url: str) -> None:
    chat = message.get("chat") or {}
    text = str(message.get("text") or "").strip()
    # In a group everyone would see the student's attendance
    if chat.get("id") is None or chat.get("type", "private") != "private" or not text:
        return
    chat_id = int(chat["id"])
    command, _, argument = text.partition(" ")
    command = command.split("@")[0].lower()
    if command == "/start":
        await _handle_start(argument.strip(), chat_id, store, bot, app_url)
        return

    key = await store.student_of_chat(chat_id)
    if not key:
        await bot.send_message(chat_id, format_not_connected(), open_app_keyboard(app_url))
        return
    if command in ("/tomorrow", "/status"):
        now = ist_now()
        snapshot = await store.snapshot(key)
        age = age_in_days(snapshot.synced_at, now) or 0
        if command == "/status" or not snapshot.attendance:
            answer = format_status(snapshot, age)
        else:
            answer = format_tomorrow(plan_day(snapshot, now.date() + timedelta(days=1)), age)
        needs_update = age >= OLD_AFTER_DAYS or not snapshot.attendance
        await bot.send_message(chat_id, answer, open_app_keyboard(app_url) if needs_update else None)
    elif command == "/mute":
        await bot.send_message(chat_id, "How long should the evening message pause?", pause_keyboard())
    elif command == "/unmute":
        await bot.send_message(chat_id, await _set_pause(store, key, "unmute"))
    elif command == "/stop":
        await store.disconnect(key)
        await bot.send_message(chat_id, "This chat is disconnected, and your data here is deleted.")
    else:
        await bot.send_message(chat_id, format_help())


@router.post("/api/telegram/webhook")
async def telegram_webhook(request: Request):
    """Telegram calls this for every message to the bot."""
    config = _required_config()
    _check_secret(request.headers.get("X-Telegram-Bot-Api-Secret-Token", ""), config.webhook_secret)
    try:
        update = await request.json()
    except ValueError:
        return {"ok": True}
    # Always answered with success, because Telegram would send the same update again and again
    try:
        async with _services(config) as (store, bot):
            try:
                if isinstance(update.get("callback_query"), dict):
                    await _handle_button(update["callback_query"], store, bot)
                elif isinstance(update.get("message"), dict):
                    await _handle_message(update["message"], store, bot, config.app_base_url)
            except TelegramBlockedError:
                pass
    except HTTPException:
        pass  # Already in the log
    except Exception:
        logger.exception("Could not answer a Telegram message")
    return {"ok": True}


@router.get("/api/cron/erp-alerts")
async def cron_erp_alerts(request: Request):
    """Called every evening by the schedule in vercel.json."""
    config = _required_config()
    _check_secret(request.headers.get("Authorization", ""), f"Bearer {config.cron_secret}")
    async with _services(config) as (store, bot):
        return await send_evening_alerts(store, bot, config.app_base_url)
