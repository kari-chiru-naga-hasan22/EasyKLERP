from __future__ import annotations

import hashlib
import hmac
import json
from datetime import datetime, timezone
from typing import Any

import httpx

TOKEN_TTL_SECONDS = 600
SUBSCRIBERS_KEY = "tg:subscribers"


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def derive_student_key(university_id: str, pepper: str) -> str:
    normalized = (university_id or "").strip().upper().encode("utf-8")
    key = (pepper or "").encode("utf-8")
    return hmac.new(key, normalized, hashlib.sha256).hexdigest()[:32]


def mask_roll_number(university_id: str) -> str:
    uid = (university_id or "").strip().upper()
    if not uid:
        return "****"
    if len(uid) >= 7:
        return f"{uid[:6]}****"
    if len(uid) <= 2:
        return "****"
    return f"{uid[:2]}****{uid[-2:]}"


def _trim_official_mode(mode: dict[str, Any] | None) -> dict[str, Any]:
    if not isinstance(mode, dict):
        return {}
    return {
        "weighted_attended": mode.get("weighted_attended", 0),
        "weighted_conducted": mode.get("weighted_conducted", 0),
        "effective_conducted": mode.get("effective_conducted", 0),
        "attended": mode.get("attended", 0),
        "absent": mode.get("absent", 0),
        "tcbr": mode.get("tcbr", 0),
        "percentage": mode.get("percentage", 0),
        "status": mode.get("status", "safe"),
        "bunk_85": mode.get("bunk_85") or {},
        "bunk_75": mode.get("bunk_75") or {},
    }


def _trim_component(comp: dict[str, Any]) -> dict[str, Any]:
    return {
        "ltps": comp.get("ltps", "L"),
        "conducted": comp.get("conducted", 0),
        "attended": comp.get("attended", 0),
        "absent": comp.get("absent", 0),
        "tcbr": comp.get("tcbr", 0),
        "fr_date": comp.get("fr_date", "N"),
    }


def trim_attendance(attendance: list[dict[str, Any]] | None) -> list[dict[str, Any]]:
    if not isinstance(attendance, list):
        return []
    out: list[dict[str, Any]] = []
    for subj in attendance:
        if not isinstance(subj, dict):
            continue
        code = str(subj.get("course_code") or "").strip()
        if not code:
            continue
        modes = subj.get("modes") or {}
        comps = subj.get("components") or []
        out.append(
            {
                "course_code": code,
                "course_name": str(subj.get("course_name") or code).strip(),
                "components": [
                    _trim_component(c) for c in comps if isinstance(c, dict)
                ],
                "modes": {
                    "official": _trim_official_mode(modes.get("official")),
                },
            }
        )
    return out


def trim_timetable_weekly(
    weekly: dict[str, list[dict[str, Any]]] | None,
) -> dict[str, list[dict[str, Any]]]:
    if not isinstance(weekly, dict):
        return {}
    out: dict[str, list[dict[str, Any]]] = {}
    for day, slots in weekly.items():
        if not isinstance(slots, list):
            continue
        day_key = str(day).strip().upper()[:3]
        if not day_key:
            continue
        trimmed_slots: list[dict[str, Any]] = []
        for s in slots:
            if not isinstance(s, dict):
                continue
            trimmed_slots.append(
                {
                    "period_start": int(s.get("period_start") or 0),
                    "period_end": int(s.get("period_end") or 0),
                    "periods": s.get("periods"),
                    "start_time": str(s.get("start_time") or ""),
                    "end_time": str(s.get("end_time") or ""),
                    "course_code": str(s.get("course_code") or "").strip(),
                    "course_name": str(s.get("course_name") or "").strip(),
                    "label": str(s.get("label") or "").strip(),
                    "room": str(s.get("room") or "").strip(),
                    "ltps": str(s.get("ltps") or "").strip(),
                }
            )
        out[day_key] = trimmed_slots
    return out


def trim_snapshot(
    attendance: list[dict[str, Any]] | None,
    timetable_weekly: dict[str, list[dict[str, Any]]] | None,
    synced_at: str | None = None,
) -> dict[str, Any]:
    return {
        "synced_at": synced_at or _now_iso(),
        "attendance": trim_attendance(attendance),
        "timetable_weekly": trim_timetable_weekly(timetable_weekly),
    }


def merge_snapshot(
    existing: dict[str, Any] | None,
    attendance: list[dict[str, Any]] | None,
    timetable_weekly: dict[str, list[dict[str, Any]]] | None,
    synced_at: str | None = None,
) -> dict[str, Any]:
    base = existing if isinstance(existing, dict) else {}
    trimmed_att = trim_attendance(attendance) if attendance is not None else []
    trimmed_tt = (
        trim_timetable_weekly(timetable_weekly)
        if timetable_weekly is not None
        else {}
    )
    return {
        "synced_at": synced_at or _now_iso(),
        "attendance": trimmed_att if trimmed_att else (base.get("attendance") or []),
        "timetable_weekly": (
            trimmed_tt if trimmed_tt else (base.get("timetable_weekly") or {})
        ),
    }


class UpstashStore:
    """Minimal Upstash Redis REST client using POST JSON-array commands."""

    def __init__(self, redis_url: str, redis_token: str, timeout: float = 10.0) -> None:
        self.redis_url = redis_url.rstrip("/")
        self.redis_token = redis_token
        self.timeout = timeout

    async def command(self, *args: Any) -> Any:
        async with httpx.AsyncClient(timeout=self.timeout) as client:
            resp = await client.post(
                self.redis_url,
                headers={
                    "Authorization": f"Bearer {self.redis_token}",
                    "Content-Type": "application/json",
                },
                json=[str(a) if not isinstance(a, (int, float)) else a for a in args],
            )
            resp.raise_for_status()
            payload = resp.json()
            if isinstance(payload, dict) and payload.get("error"):
                raise RuntimeError(f"Upstash Redis error: {payload['error']}")
            return payload.get("result") if isinstance(payload, dict) else None

    async def get_str(self, key: str) -> str | None:
        res = await self.command("GET", key)
        return str(res) if res is not None else None

    async def get_json(self, key: str) -> dict[str, Any] | None:
        raw = await self.get_str(key)
        if not raw:
            return None
        try:
            data = json.loads(raw)
            return data if isinstance(data, dict) else None
        except json.JSONDecodeError:
            return None

    async def set_str(self, key: str, value: str, ex: int | None = None) -> None:
        if ex is not None:
            await self.command("SET", key, value, "EX", int(ex))
        else:
            await self.command("SET", key, value)

    async def set_json(self, key: str, data: dict[str, Any], ex: int | None = None) -> None:
        await self.set_str(key, json.dumps(data, separators=(",", ":")), ex=ex)

    async def getdel_json(self, key: str) -> dict[str, Any] | None:
        res = await self.command("GETDEL", key)
        if not res:
            return None
        try:
            data = json.loads(str(res))
            return data if isinstance(data, dict) else None
        except json.JSONDecodeError:
            return None

    async def delete(self, *keys: str) -> int:
        if not keys:
            return 0
        res = await self.command("DEL", *keys)
        return int(res or 0)

    async def sadd(self, key: str, member: str) -> None:
        await self.command("SADD", key, member)

    async def srem(self, key: str, member: str) -> None:
        await self.command("SREM", key, member)

    async def sismember(self, key: str, member: str) -> bool:
        res = await self.command("SISMEMBER", key, member)
        return bool(int(res or 0))

    async def smembers(self, key: str) -> list[str]:
        res = await self.command("SMEMBERS", key)
        if not isinstance(res, list):
            return []
        return [str(m) for m in res]

    # --- High-level domain helpers ---

    async def save_token(
        self,
        token: str,
        student_key: str,
        roll_masked: str,
        pending_snapshot: dict[str, Any],
        ttl: int = TOKEN_TTL_SECONDS,
    ) -> None:
        await self.set_json(
            f"tg:token:{token}",
            {
                "student_key": student_key,
                "roll_masked": roll_masked,
                "pending_snapshot": pending_snapshot,
            },
            ex=ttl,
        )

    async def consume_token(self, token: str) -> dict[str, Any] | None:
        return await self.getdel_json(f"tg:token:{token}")

    async def is_subscriber(self, student_key: str) -> bool:
        return await self.sismember(SUBSCRIBERS_KEY, student_key)

    async def list_subscribers(self) -> list[str]:
        return await self.smembers(SUBSCRIBERS_KEY)

    async def get_student(self, student_key: str) -> dict[str, Any] | None:
        return await self.get_json(f"tg:student:{student_key}")

    async def save_student(self, student_key: str, data: dict[str, Any]) -> None:
        await self.set_json(f"tg:student:{student_key}", data)

    async def get_student_key_by_chat(self, chat_id: int) -> str | None:
        return await self.get_str(f"tg:chat:{chat_id}")

    async def get_snapshot(self, student_key: str) -> dict[str, Any] | None:
        return await self.get_json(f"tg:snap:{student_key}")

    async def save_snapshot(self, student_key: str, snap: dict[str, Any]) -> None:
        await self.set_json(f"tg:snap:{student_key}", snap)

    async def link_student(
        self,
        student_key: str,
        chat_id: int,
        roll_masked: str,
        pending_snapshot: dict[str, Any],
        now_iso: str | None = None,
    ) -> int | None:
        """Bind student_key <-> chat_id atomically enough for takeover cleanup.

        Returns previous chat_id if student was previously linked to another chat.
        """
        ts = now_iso or _now_iso()
        old_student = await self.get_student(student_key)
        old_chat_id: int | None = None
        if old_student and old_student.get("chat_id") is not None:
            prev = int(old_student["chat_id"])
            if prev != int(chat_id):
                old_chat_id = prev
                await self.delete(f"tg:chat:{prev}")

        # If this chat was previously linked to a different student_key, detach it
        prev_key_for_chat = await self.get_student_key_by_chat(int(chat_id))
        if prev_key_for_chat and prev_key_for_chat != student_key:
            await self.unsubscribe(prev_key_for_chat, chat_id=None)

        student_record = {
            "chat_id": int(chat_id),
            "roll_masked": roll_masked,
            "muted_until": None,
            "last_synced_at": pending_snapshot.get("synced_at") or ts,
            "last_alert_date": None,
            "stale_nudged_at": None,
            "linked_at": ts,
        }
        await self.save_student(student_key, student_record)
        await self.set_str(f"tg:chat:{int(chat_id)}", student_key)
        await self.save_snapshot(student_key, pending_snapshot)
        await self.sadd(SUBSCRIBERS_KEY, student_key)
        return old_chat_id

    async def unsubscribe(self, student_key: str, chat_id: int | None = None) -> None:
        resolved_chat = chat_id
        if resolved_chat is None:
            st = await self.get_student(student_key)
            if st and st.get("chat_id") is not None:
                resolved_chat = int(st["chat_id"])
        keys_to_del = [f"tg:student:{student_key}", f"tg:snap:{student_key}"]
        if resolved_chat is not None:
            keys_to_del.append(f"tg:chat:{int(resolved_chat)}")
        await self.delete(*keys_to_del)
        await self.srem(SUBSCRIBERS_KEY, student_key)

    async def merge_and_sync_snapshot(
        self,
        student_key: str,
        attendance: list[dict[str, Any]] | None,
        timetable_weekly: dict[str, list[dict[str, Any]]] | None,
        synced_at: str | None = None,
    ) -> bool:
        """Silent sync only for subscribed students. Returns True if written."""
        if not await self.is_subscriber(student_key):
            return False
        existing_snap = await self.get_snapshot(student_key)
        now_iso = synced_at or _now_iso()
        merged = merge_snapshot(
            existing_snap, attendance, timetable_weekly, synced_at=now_iso
        )
        await self.save_snapshot(student_key, merged)

        student = await self.get_student(student_key)
        if student:
            student["last_synced_at"] = now_iso
            student["stale_nudged_at"] = None
            await self.save_student(student_key, student)
        return True
