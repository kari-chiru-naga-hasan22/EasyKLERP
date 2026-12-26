from __future__ import annotations

from fastapi import APIRouter, BackgroundTasks, Query, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from api.admin.auth import (
    ADMIN_COOKIE_NAME,
    ADMIN_COOKIE_PATH,
    ADMIN_SESSION_TTL_S,
    check_rate_limit,
    clear_rate_limit,
    create_admin_token,
    get_admin_session_payload,
    get_client_ip,
    hash_client_ip,
    is_admin_configured,
    record_failed_attempt,
    verify_admin_secret,
    verify_same_origin,
)
from api.analytics.store import clear_recent_errors, fetch_admin_stats, prune_stale_sessions
from api.auth import _is_secure_cookie

router = APIRouter(prefix="/api/admin", tags=["admin"])

_ADMIN_HEADERS = {
    "Cache-Control": "no-store",
    "X-Robots-Tag": "noindex, nofollow, noarchive",
}


def _admin_json(content: dict, status_code: int = 200, extra_headers: dict | None = None) -> JSONResponse:
    headers = dict(_ADMIN_HEADERS)
    if extra_headers:
        headers.update(extra_headers)
    return JSONResponse(content=content, status_code=status_code, headers=headers)


class AdminLoginRequest(BaseModel):
    secret: str = ""


@router.get("/session")
async def admin_session(request: Request):
    configured = is_admin_configured()
    if not configured:
        return _admin_json({"authenticated": False, "configured": False, "expiresAt": None})
    payload = get_admin_session_payload(request)
    if not payload:
        return _admin_json({"authenticated": False, "configured": True, "expiresAt": None})
    return _admin_json(
        {
            "authenticated": True,
            "configured": True,
            "expiresAt": int(payload["exp"]),
        }
    )


@router.post("/login")
async def admin_login(payload: AdminLoginRequest, request: Request):
    if not is_admin_configured():
        return _admin_json(
            {"detail": "Admin dashboard is not configured."},
            status_code=503,
        )
    if not verify_same_origin(request):
        return _admin_json(
            {"detail": "Cross-origin request rejected."},
            status_code=403,
        )

    ip_hash = hash_client_ip(get_client_ip(request))
    blocked, retry_after = await check_rate_limit(ip_hash)
    if blocked:
        return _admin_json(
            {
                "detail": f"Too many failed attempts. Try again in {retry_after}s.",
                "retryAfter": retry_after,
            },
            status_code=429,
            extra_headers={"Retry-After": str(retry_after)},
        )

    if not verify_admin_secret(payload.secret):
        count, window_ttl = await record_failed_attempt(ip_hash)
        if count >= 5:
            return _admin_json(
                {
                    "detail": f"Too many failed attempts. Try again in {window_ttl}s.",
                    "retryAfter": window_ttl,
                },
                status_code=429,
                extra_headers={"Retry-After": str(window_ttl)},
            )
        remaining = max(0, 5 - count)
        return _admin_json(
            {
                "detail": f"Invalid admin secret. {remaining} attempt{'s' if remaining != 1 else ''} remaining.",
                "remainingAttempts": remaining,
            },
            status_code=401,
        )

    await clear_rate_limit(ip_hash)
    token, exp = create_admin_token()
    resp = _admin_json({"authenticated": True, "configured": True, "expiresAt": exp})
    resp.set_cookie(
        key=ADMIN_COOKIE_NAME,
        value=token,
        max_age=ADMIN_SESSION_TTL_S,
        httponly=True,
        samesite="strict",
        secure=_is_secure_cookie(request),
        path=ADMIN_COOKIE_PATH,
    )
    return resp


@router.post("/logout")
async def admin_logout(request: Request):
    if not verify_same_origin(request):
        return _admin_json(
            {"detail": "Cross-origin request rejected."},
            status_code=403,
        )
    resp = _admin_json({"authenticated": False})
    resp.delete_cookie(
        key=ADMIN_COOKIE_NAME,
        path=ADMIN_COOKIE_PATH,
        httponly=True,
        samesite="strict",
        secure=_is_secure_cookie(request),
    )
    return resp


@router.get("/stats")
async def admin_stats(
    request: Request,
    background_tasks: BackgroundTasks,
    days: int = Query(default=30),
):
    if not is_admin_configured():
        return _admin_json(
            {"detail": "Admin dashboard is not configured."},
            status_code=503,
        )
    if not get_admin_session_payload(request):
        return _admin_json(
            {"detail": "Admin authentication required."},
            status_code=401,
        )
    safe_days = 7 if days <= 7 else (14 if days <= 14 else 30)
    stats = await fetch_admin_stats(days=safe_days)
    stale_tags = stats.pop("staleSessionTags", [])
    if stale_tags:
        background_tasks.add_task(prune_stale_sessions, stale_tags)
    return _admin_json(stats)


@router.delete("/errors")
async def admin_clear_errors(request: Request):
    if not is_admin_configured():
        return _admin_json(
            {"detail": "Admin dashboard is not configured."},
            status_code=503,
        )
    if not verify_same_origin(request):
        return _admin_json(
            {"detail": "Cross-origin request rejected."},
            status_code=403,
        )
    if not get_admin_session_payload(request):
        return _admin_json(
            {"detail": "Admin authentication required."},
            status_code=401,
        )
    cleared = await clear_recent_errors()
    return _admin_json({"cleared": cleared})
