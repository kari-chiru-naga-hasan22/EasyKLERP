from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import time
from typing import Any
from urllib.parse import urlparse

from fastapi import Request

from api.analytics.store import WRITE_TIMEOUT_S, get_analytics_store

ADMIN_COOKIE_NAME = "easyklerp_admin_session"
ADMIN_COOKIE_PATH = "/api"
ADMIN_SESSION_TTL_S = 43200  # 12 hours
ADMIN_SECRET_MIN_LEN = 12
RATE_LIMIT_MAX_ATTEMPTS = 5
RATE_LIMIT_WINDOW_S = 900  # 15 minutes

# In-process fallback rate limit store for local dev or Redis outages
_LOCAL_RATE_LIMIT: dict[str, tuple[int, float]] = {}


def reset_local_rate_limits() -> None:
    """Clear in-process rate limit cache (used by tests)."""
    _LOCAL_RATE_LIMIT.clear()


def get_admin_secret() -> str:
    return os.getenv("ADMIN_SECRET", "").strip()


def is_admin_configured() -> bool:
    return len(get_admin_secret()) >= ADMIN_SECRET_MIN_LEN


def _get_signing_key() -> bytes:
    explicit = os.getenv("ADMIN_SESSION_SECRET", "").strip()
    if explicit:
        return explicit.encode("utf-8")
    base = os.getenv("EASYKLERP_SECRET_KEY", "").strip() or "easyklerp-admin"
    secret = get_admin_secret()
    return hmac.new(
        base.encode("utf-8"),
        secret.encode("utf-8"),
        hashlib.sha256,
    ).digest()


def verify_admin_secret(candidate: str) -> bool:
    expected = get_admin_secret()
    if len(expected) < ADMIN_SECRET_MIN_LEN:
        return False
    return hmac.compare_digest(
        (candidate or "").encode("utf-8"),
        expected.encode("utf-8"),
    )


def _b64url_encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")


def _b64url_decode(val: str) -> bytes:
    padding = "=" * (-len(val) % 4)
    return base64.urlsafe_b64decode(val + padding)


def create_admin_token(now_ts: int | None = None) -> tuple[str, int]:
    iat = int(now_ts if now_ts is not None else time.time())
    exp = iat + ADMIN_SESSION_TTL_S
    payload = {"sub": "admin", "iat": iat, "exp": exp, "v": 1}
    payload_bytes = json.dumps(payload, separators=(",", ":")).encode("utf-8")
    payload_b64 = _b64url_encode(payload_bytes)
    sig = hmac.new(_get_signing_key(), payload_b64.encode("ascii"), hashlib.sha256).digest()
    sig_b64 = _b64url_encode(sig)
    return f"{payload_b64}.{sig_b64}", exp


def verify_admin_token(token: str | None, now_ts: int | None = None) -> dict[str, Any] | None:
    if not token or not is_admin_configured():
        return None
    parts = token.split(".")
    if len(parts) != 2:
        return None
    payload_b64, sig_b64 = parts
    expected_sig = _b64url_encode(
        hmac.new(_get_signing_key(), payload_b64.encode("ascii"), hashlib.sha256).digest()
    )
    if not hmac.compare_digest(sig_b64.encode("ascii"), expected_sig.encode("ascii")):
        return None
    try:
        payload = json.loads(_b64url_decode(payload_b64).decode("utf-8"))
    except Exception:
        return None
    if not isinstance(payload, dict):
        return None
    if payload.get("sub") != "admin" or payload.get("v") != 1:
        return None
    exp = payload.get("exp")
    now = int(now_ts if now_ts is not None else time.time())
    if not isinstance(exp, (int, float)) or now >= int(exp):
        return None
    return payload


def get_admin_session_payload(request: Request) -> dict[str, Any] | None:
    token = request.cookies.get(ADMIN_COOKIE_NAME)
    return verify_admin_token(token)


def has_valid_admin_session(request: Request) -> bool:
    return get_admin_session_payload(request) is not None


def get_client_ip(request: Request) -> str:
    """Prefer Vercel's non-spoofable edge headers, falling back safely."""
    vercel_xff = request.headers.get("x-vercel-forwarded-for", "").strip()
    if vercel_xff:
        return vercel_xff.split(",")[0].strip()
    real_ip = request.headers.get("x-real-ip", "").strip()
    if real_ip:
        return real_ip
    xff = request.headers.get("x-forwarded-for", "").strip()
    if xff:
        return xff.split(",")[0].strip()
    if request.client and request.client.host:
        return request.client.host
    return "unknown"


def hash_client_ip(ip: str) -> str:
    return hmac.new(
        _get_signing_key(),
        (ip or "unknown").encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()[:32]


def _rate_limit_key(ip_hash: str) -> str:
    return f"analytics:ratelimit:admin:{ip_hash}"


async def check_rate_limit(ip_hash: str, now_ts: float | None = None) -> tuple[bool, int]:
    now = now_ts if now_ts is not None else time.time()
    store = get_analytics_store()
    key = _rate_limit_key(ip_hash)
    if store is not None:
        try:
            res = await store.pipeline([["GET", key], ["TTL", key]], timeout=WRITE_TIMEOUT_S)
            count = int(res[0] or 0)
            ttl = int(res[1] or -1)
            if count >= RATE_LIMIT_MAX_ATTEMPTS:
                return True, max(1, ttl if ttl > 0 else RATE_LIMIT_WINDOW_S)
            return False, 0
        except Exception:
            pass

    entry = _LOCAL_RATE_LIMIT.get(ip_hash)
    if not entry:
        return False, 0
    count, expires_at = entry
    if now >= expires_at:
        _LOCAL_RATE_LIMIT.pop(ip_hash, None)
        return False, 0
    if count >= RATE_LIMIT_MAX_ATTEMPTS:
        return True, max(1, int(expires_at - now))
    return False, 0


async def record_failed_attempt(ip_hash: str, now_ts: float | None = None) -> tuple[int, int]:
    now = now_ts if now_ts is not None else time.time()
    store = get_analytics_store()
    key = _rate_limit_key(ip_hash)
    if store is not None:
        try:
            res = await store.pipeline(
                [["INCR", key], ["TTL", key]],
                timeout=WRITE_TIMEOUT_S,
            )
            count = int(res[0] or 1)
            ttl = int(res[1] or -1)
            if count == 1 or ttl < 0:
                await store.pipeline([["EXPIRE", key, RATE_LIMIT_WINDOW_S]], timeout=WRITE_TIMEOUT_S)
                ttl = RATE_LIMIT_WINDOW_S
            return count, max(1, ttl)
        except Exception:
            pass

    entry = _LOCAL_RATE_LIMIT.get(ip_hash)
    if not entry or now >= entry[1]:
        _LOCAL_RATE_LIMIT[ip_hash] = (1, now + RATE_LIMIT_WINDOW_S)
        return 1, RATE_LIMIT_WINDOW_S
    count = entry[0] + 1
    _LOCAL_RATE_LIMIT[ip_hash] = (count, entry[1])
    return count, max(1, int(entry[1] - now))


async def clear_rate_limit(ip_hash: str) -> None:
    _LOCAL_RATE_LIMIT.pop(ip_hash, None)
    store = get_analytics_store()
    if store is not None:
        try:
            await store.pipeline([["DEL", _rate_limit_key(ip_hash)]], timeout=WRITE_TIMEOUT_S)
        except Exception:
            pass


def _allowed_origin_hosts() -> set[str]:
    hosts = {"easyklerp.vercel.app"}
    extra = os.getenv("ALLOWED_ORIGINS", "")
    for item in extra.split(","):
        raw = item.strip()
        if not raw:
            continue
        parsed = urlparse(raw if "://" in raw else f"https://{raw}")
        if parsed.hostname:
            hosts.add(parsed.hostname.lower())
    return hosts


def verify_same_origin(request: Request) -> bool:
    """Defense-in-depth CSRF check: if Origin or Referer is present, host must match allowed hosts."""
    origin = request.headers.get("origin", "").strip()
    referer = request.headers.get("referer", "").strip()
    source = origin or referer
    if not source:
        return True
    try:
        parsed_source = urlparse(source)
        source_host = (parsed_source.hostname or "").lower()
    except Exception:
        return False
    if not source_host:
        return False
    if source_host in _allowed_origin_hosts():
        return True
    req_host = (
        request.headers.get("x-forwarded-host", "").split(",")[0].strip()
        or request.headers.get("host", "").strip()
        or (request.url.hostname or "")
    )
    req_hostname = req_host.split(":")[0].lower()
    if not req_hostname:
        return True
    if source_host == req_hostname:
        return True
    # Allow loopback-to-loopback in local dev only (e.g., Vite :5173 -> FastAPI :8000)
    if not (os.getenv("VERCEL") or os.getenv("RENDER")):
        loopback = {"localhost", "127.0.0.1", "::1"}
        if source_host in loopback and req_hostname in loopback:
            return True
    return False
