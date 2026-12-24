"""Where the alerts are saved: an Upstash Redis database, reached over HTTPS."""
from __future__ import annotations

import hashlib
import hmac
import json
from datetime import datetime, timezone
from typing import Any, Optional

import httpx

from .snapshot import Snapshot

TOKEN_TTL_SECONDS = 600
SNAPSHOT_TTL_SECONDS = 180 * 86400  # Data of students who stopped using the app is deleted
SUBSCRIBERS_KEY = "tg:subscribers"


class AlertStoreError(Exception):
    """The database did not answer or refused a command."""


def derive_student_key(university_id: str, pepper: str) -> str:
    """The name a student's data is saved under. The university ID can't be read from it."""
    normalized = university_id.strip().upper().encode()
    return hmac.new(pepper.encode(), normalized, hashlib.sha256).hexdigest()[:32]


def mask_roll_number(university_id: str) -> str:
    uid = university_id.strip().upper()
    if len(uid) >= 7:
        return f"{uid[:6]}****"
    return f"{uid[:2]}****{uid[-2:]}" if len(uid) > 2 else "****"


def _load(raw: Any) -> Optional[dict[str, Any]]:
    try:
        data = json.loads(raw) if raw else None
    except (TypeError, ValueError):
        return None
    return data if isinstance(data, dict) else None


def _load_snapshot(raw: Any) -> Snapshot:
    return Snapshot.model_validate(_load(raw) or {})


class AlertStore:
    def __init__(self, redis_url: str, redis_token: str, http: httpx.AsyncClient) -> None:
        self._url = redis_url
        self._headers = {"Authorization": f"Bearer {redis_token}"}
        self._http = http

    async def command(self, *args: Any) -> Any:
        try:
            response = await self._http.post(self._url, headers=self._headers, json=list(args))
            answer = response.json()
        except (httpx.HTTPError, ValueError) as exc:
            raise AlertStoreError(type(exc).__name__) from exc
        if response.status_code != 200 or answer.get("error"):
            raise AlertStoreError(f"HTTP {response.status_code}: {answer.get('error')}")
        return answer.get("result")

    async def save_token(self, token: str, student_key: str, roll_masked: str, snapshot: Snapshot) -> None:
        pending = {
            "student_key": student_key,
            "roll_masked": roll_masked,
            "pending_snapshot": snapshot.model_dump(mode="json"),
        }
        await self.command("SET", f"tg:token:{token}", json.dumps(pending), "EX", TOKEN_TTL_SECONDS)

    async def use_token(self, token: str) -> Optional[dict[str, Any]]:
        """What a link was made for. Works once."""
        return _load(await self.command("GETDEL", f"tg:token:{token}"))

    async def subscribers(self) -> list[str]:
        return [str(key) for key in await self.command("SMEMBERS", SUBSCRIBERS_KEY) or []]

    async def student(self, student_key: str) -> Optional[dict[str, Any]]:
        return _load(await self.command("GET", f"tg:student:{student_key}"))

    async def save_student(self, student_key: str, student: dict[str, Any]) -> None:
        await self.command("SET", f"tg:student:{student_key}", json.dumps(student))

    async def student_of_chat(self, chat_id: int) -> str:
        return str(await self.command("GET", f"tg:chat:{chat_id}") or "")

    async def snapshot(self, student_key: str) -> Snapshot:
        return _load_snapshot(await self.command("GET", f"tg:snap:{student_key}"))

    async def save_snapshot(self, student_key: str, snapshot: Snapshot) -> None:
        text = snapshot.model_dump_json(exclude_defaults=True)
        await self.command("SET", f"tg:snap:{student_key}", text, "EX", SNAPSHOT_TTL_SECONDS)

    async def load_many(self, student_keys: list[str]) -> list[tuple[str, Optional[dict[str, Any]], Snapshot]]:
        names = [f"tg:{kind}:{key}" for key in student_keys for kind in ("student", "snap")]
        values = await self.command("MGET", *names) or []
        return [
            (key, _load(values[2 * i]), _load_snapshot(values[2 * i + 1])) for i, key in enumerate(student_keys)
        ]

    async def connect(self, student_key: str, chat_id: int, roll_masked: str, snapshot: Snapshot) -> Optional[int]:
        """Connects a student to a chat. Returns the chat that got their messages before, if it was another one."""
        before = await self.student(student_key)
        old_chat = int(before["chat_id"]) if before and before.get("chat_id") is not None else None
        if old_chat == chat_id:
            old_chat = None
        if old_chat is not None:
            await self.command("DEL", f"tg:chat:{old_chat}")

        other_student = await self.student_of_chat(chat_id)
        if other_student and other_student != student_key:
            await self.disconnect(other_student)

        await self.save_student(
            student_key,
            {
                "chat_id": chat_id,
                "roll_masked": roll_masked,
                "muted_until": None,
                "last_alert_date": None,
                "stale_nudged_at": None,
                "linked_at": datetime.now(timezone.utc).isoformat(),
            },
        )
        await self.command("SET", f"tg:chat:{chat_id}", student_key)
        await self.save_snapshot(student_key, snapshot)
        await self.command("SADD", SUBSCRIBERS_KEY, student_key)
        return old_chat

    async def disconnect(self, student_key: str) -> Optional[int]:
        """Deletes everything saved about a student. Returns the chat they were connected to."""
        student = await self.student(student_key)
        chat_id = int(student["chat_id"]) if student and student.get("chat_id") is not None else None
        names = [f"tg:student:{student_key}", f"tg:snap:{student_key}"]
        if chat_id is not None:
            names.append(f"tg:chat:{chat_id}")
        await self.command("DEL", *names)
        await self.command("SREM", SUBSCRIBERS_KEY, student_key)
        return chat_id

    async def update_snapshot(self, student_key: str, snapshot: Snapshot) -> bool:
        """Saves newer data of a connected student. A phone with old data never replaces newer data."""
        if not await self.command("SISMEMBER", SUBSCRIBERS_KEY, student_key):
            return False
        saved = await self.snapshot(student_key)
        if saved.synced_at and snapshot.synced_at and snapshot.synced_at <= saved.synced_at:
            return False
        await self.save_snapshot(student_key, snapshot)
        return True
