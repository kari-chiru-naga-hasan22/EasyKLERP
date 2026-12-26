from __future__ import annotations

import asyncio
import http.cookiejar
import weakref
from typing import Optional

import httpx


class _NoStoreCookiePolicy(http.cookiejar.DefaultCookiePolicy):
    """Forbid the shared httpx pool from storing any Set-Cookie across requests."""

    def set_ok(self, cookie, request):  # type: ignore[override]
        return False


def _stateless_jar() -> http.cookiejar.CookieJar:
    jar = http.cookiejar.CookieJar(policy=_NoStoreCookiePolicy())
    return jar

# Modest pool limits suited for Render free tier (512 MB RAM, 0.15 CPU, 1 worker).
# IMPORTANT: Shared clients NEVER store student cookies. Pass cookies per request.
_KLERP_LIMITS = httpx.Limits(max_connections=25, max_keepalive_connections=15, keepalive_expiry=30.0)
_REDIS_LIMITS = httpx.Limits(max_connections=15, max_keepalive_connections=10, keepalive_expiry=30.0)
_EXT_LIMITS = httpx.Limits(max_connections=10, max_keepalive_connections=5, keepalive_expiry=30.0)

_KLERP_TIMEOUT = httpx.Timeout(12.0, connect=5.0, read=12.0, write=5.0, pool=5.0)
_REDIS_TIMEOUT = httpx.Timeout(4.0, connect=2.5, read=4.0, write=3.0, pool=3.0)
_EXT_TIMEOUT = httpx.Timeout(10.0, connect=4.0, read=10.0, write=4.0, pool=4.0)

# Key clients by running event loop (WeakKeyDictionary) so pytest suites that spin up
# fresh event loops never hit "Event loop is closed" while production keeps one warm pool.
_klerp_clients: "weakref.WeakKeyDictionary[asyncio.AbstractEventLoop, httpx.AsyncClient]" = weakref.WeakKeyDictionary()
_redis_clients: "weakref.WeakKeyDictionary[asyncio.AbstractEventLoop, httpx.AsyncClient]" = weakref.WeakKeyDictionary()
_ext_clients: "weakref.WeakKeyDictionary[asyncio.AbstractEventLoop, httpx.AsyncClient]" = weakref.WeakKeyDictionary()


def _loop_or_none() -> Optional[asyncio.AbstractEventLoop]:
    try:
        return asyncio.get_running_loop()
    except RuntimeError:
        return None


def get_klerp_http() -> httpx.AsyncClient:
    """Shared keep-alive HTTP/1.1 client for KL ERP. Stateless cookie jar guarantees isolation."""
    loop = _loop_or_none()
    if loop is None:
        return httpx.AsyncClient(
            http2=False, follow_redirects=True, timeout=_KLERP_TIMEOUT, limits=_KLERP_LIMITS, cookies=_stateless_jar()
        )
    client = _klerp_clients.get(loop)
    if client is None or client.is_closed:
        client = httpx.AsyncClient(
            http2=False, follow_redirects=True, timeout=_KLERP_TIMEOUT, limits=_KLERP_LIMITS, cookies=_stateless_jar()
        )
        _klerp_clients[loop] = client
    return client


def get_redis_http() -> httpx.AsyncClient:
    """Shared keep-alive client for Upstash Redis REST API."""
    loop = _loop_or_none()
    if loop is None:
        return httpx.AsyncClient(http2=False, timeout=_REDIS_TIMEOUT, limits=_REDIS_LIMITS)
    client = _redis_clients.get(loop)
    if client is None or client.is_closed:
        client = httpx.AsyncClient(http2=False, timeout=_REDIS_TIMEOUT, limits=_REDIS_LIMITS)
        _redis_clients[loop] = client
    return client


def get_external_http() -> httpx.AsyncClient:
    """Shared keep-alive client for Telegram Bot API and other outbound JSON APIs."""
    loop = _loop_or_none()
    if loop is None:
        return httpx.AsyncClient(http2=False, timeout=_EXT_TIMEOUT, limits=_EXT_LIMITS)
    client = _ext_clients.get(loop)
    if client is None or client.is_closed:
        client = httpx.AsyncClient(http2=False, timeout=_EXT_TIMEOUT, limits=_EXT_LIMITS)
        _ext_clients[loop] = client
    return client


async def close_all_pools() -> None:
    """Close all shared pools cleanly on application shutdown."""
    for store in (_klerp_clients, _redis_clients, _ext_clients):
        for client in list(store.values()):
            if not client.is_closed:
                try:
                    await client.aclose()
                except Exception:
                    pass
        store.clear()
