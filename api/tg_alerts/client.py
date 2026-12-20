from __future__ import annotations

from typing import Any

import httpx


class TelegramBlockedError(Exception):
    """Raised when the user blocked the bot (HTTP 403)."""


class TelegramAPIError(Exception):
    """Raised on non-403 Telegram Bot API errors."""

    def __init__(self, status_code: int, message: str) -> None:
        super().__init__(f"Telegram API {status_code}: {message}")
        self.status_code = status_code
        self.message = message


class TelegramClient:
    """Async Telegram Bot API wrapper using httpx."""

    def __init__(self, bot_token: str, timeout: float = 10.0) -> None:
        self.base_url = f"https://api.telegram.org/bot{bot_token}"
        self.timeout = timeout

    async def _post(self, method: str, payload: dict[str, Any]) -> dict[str, Any]:
        async with httpx.AsyncClient(timeout=self.timeout) as client:
            resp = await client.post(f"{self.base_url}/{method}", json=payload)
            if resp.status_code == 403:
                raise TelegramBlockedError("Bot was blocked by the user")
            data = resp.json() if resp.content else {}
            if resp.status_code >= 400 or not data.get("ok", False):
                desc = data.get("description") if isinstance(data, dict) else resp.text
                if resp.status_code == 403 or "blocked" in str(desc).lower():
                    raise TelegramBlockedError(str(desc))
                raise TelegramAPIError(resp.status_code, str(desc))
            return data

    async def send_message(
        self,
        chat_id: int,
        text: str,
        reply_markup: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "chat_id": int(chat_id),
            "text": text,
            "parse_mode": "HTML",
            "disable_web_page_preview": True,
        }
        if reply_markup:
            payload["reply_markup"] = reply_markup
        return await self._post("sendMessage", payload)

    async def edit_message_text(
        self,
        chat_id: int,
        message_id: int,
        text: str,
        reply_markup: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "chat_id": int(chat_id),
            "message_id": int(message_id),
            "text": text,
            "parse_mode": "HTML",
            "disable_web_page_preview": True,
        }
        if reply_markup:
            payload["reply_markup"] = reply_markup
        return await self._post("editMessageText", payload)

    async def answer_callback_query(
        self,
        callback_query_id: str,
        text: str | None = None,
    ) -> dict[str, Any]:
        payload: dict[str, Any] = {"callback_query_id": callback_query_id}
        if text:
            payload["text"] = text
        return await self._post("answerCallbackQuery", payload)
