from __future__ import annotations

import asyncio
import weakref
from typing import Optional

import httpx

# Modest pool limits suited for Render free tier (512 MB RAM, 0.15 CPU, 1 worker).
_REAL_ASYNC_CLIENT = httpx.AsyncClient
_KLERP_LIMITS = httpx.Limits(max_connections=25, max_keepalive_connections=15, keepalive_expiry=30.0)
_REDIS_LIMITS = httpx.Limits(max_connections=15, max_keepalive_connections=10, keepalive_expiry=30.0)
_EXT_LIMITS = httpx.Limits(max_connections=10, max_keepalive_connections=5, keepalive_expiry=30.0)

_KLERP_TIMEOUT = httpx.Timeout(12.0, connect=5.0, read=12.0, write=5.0, pool=5.0)
_REDIS_TIMEOUT = httpx.Timeout(4.0, connect=2.5, read=4.0, write=3.0, pool=3.0)
_EXT_TIMEOUT = httpx.Timeout(10.0, connect=4.0, read=10.0, write=4.0, pool=4.0)


class _NonClosingTransport(httpx.AsyncBaseTransport):
    """Delegates TCP/TLS keep-alive pooling to a shared AsyncHTTPTransport without closing it."""

    def __init__(self, inner: httpx.AsyncHTTPTransport) -> None:
        self._inner = inner

    async def handle_async_request(self, request: httpx.Request) -> httpx.Response:
        return await self._inner.handle_async_request(request)

    async def aclose(self) -> None:
        # Shared transport stays alive until close_all_pools() on application shutdown.
        return None


_klerp_transports: "weakref.WeakKeyDictionary[asyncio.AbstractEventLoop, httpx.AsyncHTTPTransport]" = (
    weakref.WeakKeyDictionary()
)
_redis_clients: "weakref.WeakKeyDictionary[asyncio.AbstractEventLoop, httpx.AsyncClient]" = weakref.WeakKeyDictionary()
_ext_clients: "weakref.WeakKeyDictionary[asyncio.AbstractEventLoop, httpx.AsyncClient]" = weakref.WeakKeyDictionary()


def _loop_or_none() -> Optional[asyncio.AbstractEventLoop]:
    try:
        return asyncio.get_running_loop()
    except RuntimeError:
        return None


def get_klerp_transport() -> httpx.AsyncBaseTransport:
    """
    Shared HTTP/1.1 TCP/TLS keep-alive transport for KL ERP.
    Always wrap inside a per-request/per-student httpx.AsyncClient so cookie jars stay 100% isolated.
    """
    loop = _loop_or_none()
    if loop is None:
        return httpx.AsyncHTTPTransport(http2=False, limits=_KLERP_LIMITS)
    transport = _klerp_transports.get(loop)
    if transport is None:
        transport = httpx.AsyncHTTPTransport(http2=False, limits=_KLERP_LIMITS)
        _klerp_transports[loop] = transport
    return _NonClosingTransport(transport)


def new_klerp_client(
    *,
    headers: Optional[dict[str, str]] = None,
    cookies: Optional[dict[str, str]] = None,
    timeout: httpx.Timeout = _KLERP_TIMEOUT,
) -> httpx.AsyncClient:
    """Create an isolated httpx.AsyncClient with its own cookie jar over the shared keep-alive pool."""
    if httpx.AsyncClient is not _REAL_ASYNC_CLIENT:
        # Respect test suites that monkeypatch httpx.AsyncClient(transport=MockTransport(...), **kw)
        return httpx.AsyncClient(headers=headers, cookies=cookies, follow_redirects=True, timeout=timeout)
    return httpx.AsyncClient(
        transport=get_klerp_transport(),
        headers=headers,
        cookies=cookies,
        follow_redirects=True,
        timeout=timeout,
    )


def get_redis_http() -> httpx.AsyncClient:
    """Shared keep-alive client for Upstash Redis REST API (no cookies)."""
    loop = _loop_or_none()
    if loop is None:
        return httpx.AsyncClient(http2=False, timeout=_REDIS_TIMEOUT, limits=_REDIS_LIMITS)
    client = _redis_clients.get(loop)
    if client is None or client.is_closed:
        client = httpx.AsyncClient(http2=False, timeout=_REDIS_TIMEOUT, limits=_REDIS_LIMITS)
        _redis_clients[loop] = client
    return client


def get_external_http() -> httpx.AsyncClient:
    """Shared keep-alive client for Telegram Bot API and other outbound JSON APIs (no cookies)."""
    loop = _loop_or_none()
    if loop is None:
        return httpx.AsyncClient(http2=False, timeout=_EXT_TIMEOUT, limits=_EXT_LIMITS)
    client = _ext_clients.get(loop)
    if client is None or client.is_closed:
        client = httpx.AsyncClient(http2=False, timeout=_EXT_TIMEOUT, limits=_EXT_LIMITS)
        _ext_clients[loop] = client
    return client


async def close_all_pools() -> None:
    """Close all shared transports and pools cleanly on application shutdown."""
    for transport in list(_klerp_transports.values()):
        try:
            await transport.aclose()
        except Exception:
            pass
    _klerp_transports.clear()

    for store in (_redis_clients, _ext_clients):
        for client in list(store.values()):
            if not client.is_closed:
                try:
                    await client.aclose()
                except Exception:
                    pass
        store.clear()
