from __future__ import annotations

import json
import logging
import os
from typing import Any

import httpx

from api.analytics.store import get_redis_credentials
from api.tg_alerts.store import derive_student_key

logger = logging.getLogger(__name__)

PREFS_TIMEOUT_S = 1.5
_KEY_PREFIX = "prefs:avatar:"
_CUSTOM_STORE_OVERRIDE: Any = None


def set_preferences_store_override(store: Any) -> None:
    """Test hook to inject an in-memory Redis store."""
    global _CUSTOM_STORE_OVERRIDE
    _CUSTOM_STORE_OVERRIDE = store


def derive_prefs_student_key(university_id: str) -> str:
    pepper = (
        os.getenv("TELEGRAM_KEY_PEPPER", "").strip()
        or os.getenv("EASYKLERP_SECRET_KEY", "").strip()
        or "easyklerp-prefs-default"
    )
    return derive_student_key(university_id, pepper)


def _redis_key(student_key: str) -> str:
    return f"{_KEY_PREFIX}{student_key}"


class _UpstashPrefsClient:
    def __init__(self, redis_url: str, redis_token: str) -> None:
        self.redis_url = redis_url.rstrip("/")
        self.redis_token = redis_token

    async def get_raw(self, key: str) -> str | None:
        import time as _time
        from api.http_pool import get_redis_http
        from api.timing import add_redis_ms

        client = get_redis_http()
        t0 = _time.perf_counter()
        resp = await client.post(
            self.redis_url,
            headers={
                "Authorization": f"Bearer {self.redis_token}",
                "Content-Type": "application/json",
            },
            json=["GET", key],
            timeout=PREFS_TIMEOUT_S,
        )
        add_redis_ms((_time.perf_counter() - t0) * 1000)
        resp.raise_for_status()
        payload = resp.json()
        if isinstance(payload, dict) and payload.get("error"):
            raise RuntimeError(str(payload["error"]))
        res = payload.get("result") if isinstance(payload, dict) else None
        return str(res) if res is not None else None

    async def set_raw(self, key: str, value: str) -> None:
        import time as _time
        from api.http_pool import get_redis_http
        from api.timing import add_redis_ms

        client = get_redis_http()
        t0 = _time.perf_counter()
        resp = await client.post(
            self.redis_url,
            headers={
                "Authorization": f"Bearer {self.redis_token}",
                "Content-Type": "application/json",
            },
            json=["SET", key, value],
            timeout=PREFS_TIMEOUT_S,
        )
        add_redis_ms((_time.perf_counter() - t0) * 1000)
        resp.raise_for_status()
        payload = resp.json()
        if isinstance(payload, dict) and payload.get("error"):
            raise RuntimeError(str(payload["error"]))


def _get_store() -> _UpstashPrefsClient | Any | None:
    if _CUSTOM_STORE_OVERRIDE is not None:
        return _CUSTOM_STORE_OVERRIDE
    url, token = get_redis_credentials()
    if not url or not token:
        return None
    return _UpstashPrefsClient(url, token)


async def get_avatar_pref(university_id: str) -> tuple[dict[str, Any], bool]:
    """Return (avatar_pref, synced). Fails open to default photo on Redis error."""
    store = _get_store()
    if store is None:
        return {"type": "photo"}, False

    key = _redis_key(derive_prefs_student_key(university_id))
    try:
        raw = await store.get_raw(key)
        if not raw:
            return {"type": "photo"}, True
        data = json.loads(raw)
        if isinstance(data, dict) and data.get("type") in ("photo", "anilist"):
            return data, True
        return {"type": "photo"}, True
    except Exception as exc:
        logger.debug("preferences get_avatar_pref failed open: %s", exc)
        return {"type": "photo"}, False


async def set_avatar_pref(university_id: str, pref: dict[str, Any]) -> bool:
    """Persist validated avatar pref with no expiry. Returns True if synced to Redis."""
    store = _get_store()
    if store is None:
        return False

    key = _redis_key(derive_prefs_student_key(university_id))
    try:
        await store.set_raw(key, json.dumps(pref, separators=(",", ":")))
        return True
    except Exception as exc:
        logger.debug("preferences set_avatar_pref failed open: %s", exc)
        return False
