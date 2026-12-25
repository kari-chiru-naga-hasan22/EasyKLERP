from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, BackgroundTasks, Request, Response
from pydantic import BaseModel

from api.analytics.store import (
    is_bot_user_agent,
    is_valid_vid,
    normalize_device,
    normalize_mode,
    normalize_page,
    record_pageview,
    sanitize_trail,
)

router = APIRouter(tags=["analytics"])


class TelemetryBeacon(BaseModel):
    vid: str
    page: Optional[str] = None
    view: Optional[str] = None  # Legacy field fallback
    mode: Optional[str] = None
    trail: Optional[list[str]] = None
    device: str = "desktop"


@router.post("/api/t", status_code=204)
async def telemetry_beacon(
    payload: TelemetryBeacon,
    request: Request,
    background_tasks: BackgroundTasks,
):
    from api.admin.auth import has_valid_admin_session

    if not is_valid_vid(payload.vid):
        return Response(status_code=204)

    if has_valid_admin_session(request):
        return Response(status_code=204)

    if is_bot_user_agent(request.headers.get("user-agent")):
        return Response(status_code=204)

    safe_page = normalize_page(payload.page or payload.view)
    if safe_page is None:
        return Response(status_code=204)

    safe_mode = normalize_mode(payload.mode, safe_page)
    safe_trail = sanitize_trail(payload.trail, safe_page)
    safe_device = normalize_device(payload.device)
    background_tasks.add_task(
        record_pageview,
        payload.vid.strip(),
        safe_page,
        safe_device,
        None,
        safe_mode,
        safe_trail,
    )
    return Response(status_code=204)
