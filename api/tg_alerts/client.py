from __future__ import annotations

import asyncio
import logging
from typing import Any, Optional

import httpx

# httpx writes every address it calls to the log at this level, and Telegram's hold the bot's token
logging.getLogger("httpx").setLevel(logging.WARNING)

TELEGRAM_API_URL = "https://api.telegram.org"


class TelegramAPIError(Exception):
    """Telegram did not accept a message or did not answer."""


class TelegramBlockedError(TelegramAPIError):
    """The student blocked the bot or deleted the chat."""


class TelegramClient:
    def __init__(self, bot_token: str, http: httpx.AsyncClient) -> None:
        self._address = f"{TELEGRAM_API_URL}/bot{bot_token}"
        self._http = http

    async def call(self, method: str, payload: dict[str, Any], *, try_again: bool = True) -> dict[str, Any]:
        try:
            response = await self._http.post(f"{self._address}/{method}", json=payload)
            data = response.json()
        except (httpx.HTTPError, ValueError) as exc:
            # Only the kind of failure, because the full text can hold the address with the token
            raise TelegramAPIError(type(exc).__name__) from None
        if data.get("ok"):
            return data

        reason = str(data.get("description") or f"HTTP {response.status_code}")
        if response.status_code == 403 or "chat not found" in reason.lower():
            raise TelegramBlockedError(reason)
        if response.status_code == 429 and try_again:
            await asyncio.sleep(min(int((data.get("parameters") or {}).get("retry_after") or 1), 5))
            return await self.call(method, payload, try_again=False)
        raise TelegramAPIError(reason)

    async def send_message(self, chat_id: int, text: str, keyboard: Optional[dict[str, Any]] = None) -> None:
        await self.call("sendMessage", self._message(chat_id, text, keyboard))

    async def edit_message(self, chat_id: int, message_id: int, text: str) -> None:
        await self.call("editMessageText", {**self._message(chat_id, text), "message_id": message_id})

    async def answer_button(self, callback_id: str, text: str = "") -> None:
        await self.call("answerCallbackQuery", {"callback_query_id": callback_id, "text": text})

    @staticmethod
    def _message(chat_id: int, text: str, keyboard: Optional[dict[str, Any]] = None) -> dict[str, Any]:
        message: dict[str, Any] = {
            "chat_id": chat_id,
            "text": text,
            "parse_mode": "HTML",
            "link_preview_options": {"is_disabled": True},
        }
        if keyboard:
            message["reply_markup"] = keyboard
        return message
