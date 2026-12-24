from __future__ import annotations

import time
from typing import Any, Optional

# In-memory TTL cache, oldest entry first: { cache_key: (timestamp, data) }
_CACHE: dict[str, tuple[float, Any]] = {}
_MAX_ENTRIES = 1000


def get_cached(key: str, ttl: float = 600.0) -> Optional[Any]:
    """Retrieve item from cache if present and within TTL (seconds)."""
    now = time.time()
    if key in _CACHE:
        ts, data = _CACHE[key]
        if now - ts < ttl:
            return data
        del _CACHE[key]
    return None


def set_cached(key: str, data: Any) -> None:
    """Store item in cache with current timestamp. The oldest items make room when it is full."""
    _CACHE.pop(key, None)
    while len(_CACHE) >= _MAX_ENTRIES:
        del _CACHE[next(iter(_CACHE))]
    _CACHE[key] = (time.time(), data)


def invalidate_user_cache(user: str) -> None:
    """Invalidate all cached items for a given user on logout or manual refresh."""
    prefix = f"{user}:"
    for k in list(_CACHE.keys()):
        if k.startswith(prefix):
            del _CACHE[k]


def clear_all_cache() -> None:
    """Clear entire server cache."""
    _CACHE.clear()
