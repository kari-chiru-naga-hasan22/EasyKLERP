from __future__ import annotations

import hashlib
import hmac
import os
import time
from typing import Any, Optional

# Bounded in-memory TTL cache, oldest entry first: { cache_key: (timestamp, data) }
# Kept compact for Render free tier (512 MB RAM).
_CACHE: dict[str, tuple[float, Any]] = {}
_MAX_ENTRIES = 128


def _hmac_key(key: str) -> str:
    """Avoid holding raw student roll numbers as dictionary keys in RAM."""
    if ":" not in key:
        return key
    secret = (os.getenv("EASYKLERP_SECRET_KEY", "").strip() or "easyklerp-cache").encode("utf-8")
    user, rest = key.split(":", 1)
    digest = hmac.new(secret, user.encode("utf-8"), hashlib.sha256).hexdigest()[:16]
    return f"{digest}:{rest}"


def get_cached(key: str, ttl: float = 120.0) -> Optional[Any]:
    """Retrieve item from cache if present and within TTL (seconds)."""
    hk = _hmac_key(key)
    now = time.time()
    entry = _CACHE.get(hk)
    if entry is not None:
        ts, data = entry
        if now - ts < ttl:
            return data
        _CACHE.pop(hk, None)
    return None


def set_cached(key: str, data: Any) -> None:
    """Store item in cache with current timestamp. The oldest items make room when full."""
    hk = _hmac_key(key)
    _CACHE.pop(hk, None)
    while len(_CACHE) >= _MAX_ENTRIES:
        del _CACHE[next(iter(_CACHE))]
    _CACHE[hk] = (time.time(), data)


def delete_cached(key: str) -> None:
    """Remove a single cached item immediately."""
    _CACHE.pop(_hmac_key(key), None)


def invalidate_user_cache(user: str) -> None:
    """Invalidate all cached items for a given user on logout or manual refresh."""
    prefix = f"{_hmac_key(user + ':').split(':', 1)[0]}:"
    for k in list(_CACHE.keys()):
        if k.startswith(prefix):
            del _CACHE[k]


def clear_all_cache() -> None:
    """Clear entire server cache."""
    _CACHE.clear()
