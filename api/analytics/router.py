from __future__ import annotations

from fastapi import APIRouter, BackgroundTasks, Request, Response
from pydantic import BaseModel

from api.analytics.store import (
    is_bot_user_agent,
    is_valid_vid,
    normalize_device,
    normalize_view,
    record_pageview,
)

router = APIRouter(tags=["analytics"])


class TelemetryBeacon(BaseModel):
    vid: str
    view: str = "other"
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

    safe_view = normalize_view(payload.view)
    safe_device = normalize_device(payload.device)
    background_tasks.add_task(record_pageview, payload.vid.strip(), safe_view, safe_device)
    return Response(status_code=204)
