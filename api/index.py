from __future__ import annotations

import asyncio
import base64
import io
import logging
import re
import time
from datetime import datetime, timedelta, timezone
from typing import Any
from urllib.parse import quote, unquote

import httpx

logger = logging.getLogger(__name__)

from fastapi import FastAPI, HTTPException, Query, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel

from api.auth import (
    KLERP_LATENCY_MS_VAR,
    KLERPClient,
    KlerpTimeoutError,
    KlerpUnavailableError,
    is_circuit_open,
    is_klerp_gateway_error,
    record_klerp_failure,
    record_klerp_success,
    router as auth_router,
)
from api.cache import get_cached, invalidate_user_cache, set_cached
from api.scrapers.attendance import (
    fetch_attendance,
    fetch_attendance_register_detail,
    fetch_today_attendance_status,
)
from api.scrapers.cgpa import fetch_cgpa
from api.scrapers.counselling import fetch_counselling
from api.scrapers.courses import fetch_courses_and_internals, fetch_handout_content
from api.scrapers.exams import (
    fetch_exams_bundle,
    fetch_qp_components,
    fetch_qp_courses,
    fetch_qp_options,
    is_safe_booklet_url,
    parse_answer_scripts_table,
    parse_booklet_page,
    parse_consolidate_info,
    parse_qp_paper_html,
    sanitize_klerp_url,
)
from api.scrapers.fees import fetch_fees_overview, fetch_global_fee_catalog
from api.scrapers.hallticket import fetch_hallticket
from api.scrapers.library import fetch_library_and_nodue
from api.scrapers.profile import (
    fetch_full_profile,
    fetch_profile_summary_fast,
    get_user_photo,
    set_user_photo,
)
from api.scrapers.timetable import fetch_timetable
from api.academic_calendar import TRACK_REGISTRY, get_academic_calendar_payload
from api.term_detector import (
    detect_current_academic_term,
    detect_student_track,
    get_previous_term_label,
    match_dropdown_options,
    parse_admission_date,
)
from api.admin import router as admin_router
from api.analytics import router as analytics_router
from api.analytics.store import record_api_health
from api.tg_alerts import router as tg_router

from starlette.background import BackgroundTask, BackgroundTasks
from starlette.middleware.gzip import GZipMiddleware

try:
    import pypdf
except ImportError:
    pypdf = None

try:
    import fitz
except ImportError:
    fitz = None


app = FastAPI(title="EasyKLERP API", version="1.0.0")

app.add_middleware(GZipMiddleware, minimum_size=500)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["X-KLERP-Latency-Ms", "Server-Timing"],
)


@app.exception_handler(KlerpTimeoutError)
async def klerp_timeout_handler(_request: Request, exc: KlerpTimeoutError):
    return JSONResponse(
        status_code=504,
        content={
            "error_code": "KLERP_TIMEOUT",
            "source": "official_klerp",
            "detail": exc.message,
            "latency_ms": exc.latency_ms,
            "retry_after_s": exc.retry_after_s,
        },
        headers={"Cache-Control": "private, no-store"},
    )


@app.exception_handler(KlerpUnavailableError)
async def klerp_unavailable_handler(_request: Request, exc: KlerpUnavailableError):
    return JSONResponse(
        status_code=503,
        content={
            "error_code": "KLERP_UNAVAILABLE",
            "source": "official_klerp",
            "detail": exc.message,
            "circuit_open": exc.circuit_open,
            "retry_after_s": exc.retry_after_s,
            "upstream_status": exc.upstream_status,
            "latency_ms": exc.latency_ms,
        },
        headers={"Cache-Control": "private, no-store"},
    )


@app.exception_handler(httpx.TimeoutException)
async def httpx_timeout_handler(_request: Request, exc: httpx.TimeoutException):
    return JSONResponse(
        status_code=504,
        content={
            "error_code": "KLERP_TIMEOUT",
            "source": "official_klerp",
            "detail": "Official KL ERP (newerp.kluniversity.in) is taking too long to respond.",
            "latency_ms": 12000,
            "retry_after_s": 5,
        },
        headers={"Cache-Control": "private, no-store"},
    )


@app.exception_handler(httpx.ConnectError)
@app.exception_handler(httpx.RemoteProtocolError)
async def httpx_connect_handler(_request: Request, exc: httpx.RequestError):
    return JSONResponse(
        status_code=503,
        content={
            "error_code": "KLERP_UNAVAILABLE",
            "source": "official_klerp",
            "detail": "Official KL ERP (newerp.kluniversity.in) is currently down or not responding.",
            "circuit_open": False,
            "retry_after_s": 10,
        },
        headers={"Cache-Control": "private, no-store"},
    )


_HEALTH_TRACK_EXCLUDED_PREFIXES = (
    "/api/admin",
    "/api/t",
    "/api/health",
    "/api/cron",
    "/api/telegram/webhook",
)


def _should_track_api_health(path: str) -> bool:
    if not path.startswith("/api/"):
        return False
    return not any(
        path == prefix or path.startswith(f"{prefix}/")
        for prefix in _HEALTH_TRACK_EXCLUDED_PREFIXES
    )


@app.middleware("http")
async def add_server_timing_header(request: Request, call_next):
    start = time.perf_counter()
    token = KLERP_LATENCY_MS_VAR.set(None)
    try:
        response = await call_next(request)
    finally:
        lat_ms = KLERP_LATENCY_MS_VAR.get()
        KLERP_LATENCY_MS_VAR.reset(token)
    dur_ms = round((time.perf_counter() - start) * 1000, 2)
    existing = response.headers.get("Server-Timing")
    if existing:
        response.headers["Server-Timing"] = f"{existing}, app;dur={dur_ms}"
    else:
        response.headers["Server-Timing"] = f"app;dur={dur_ms}"
    if lat_ms is not None:
        response.headers["X-KLERP-Latency-Ms"] = str(lat_ms)

    path = request.url.path
    if _should_track_api_health(path):
        status = response.status_code
        if status == 504:
            outcome = "timeout"
        elif status == 503:
            outcome = "unavailable"
        elif status >= 500:
            outcome = "err5xx"
        elif status < 400 or status == 401:
            outcome = "ok" if status < 400 else None
        else:
            outcome = None
        if outcome is not None:
            tracked_latency = int(lat_ms if lat_ms is not None else dur_ms)
            bg = BackgroundTask(record_api_health, outcome, tracked_latency)
            if response.background is None:
                response.background = bg
            elif isinstance(response.background, BackgroundTasks):
                response.background.tasks.append(bg)
            else:
                tasks = BackgroundTasks()
                tasks.tasks.append(response.background)
                tasks.tasks.append(bg)
                response.background = tasks

    return response

app.include_router(auth_router)
app.include_router(tg_router)
app.include_router(analytics_router)
app.include_router(admin_router)


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


_KLERP_PROBE_CACHE: dict[str, Any] = {"ts": 0.0, "payload": None}
_KLERP_FORCE_PROBE_TS: float = 0.0
_KLERP_PROBE_TTL_S = 25.0
_KLERP_FORCE_COOLDOWN_S = 5.0
_KLERP_PROBE_URL = "https://newerp.kluniversity.in/index.php?r=site%2Flogin"


@app.get("/api/health")
async def health():
    return {"status": "ok", "service": "easyklerp", "timestamp": _now_iso()}


@app.get("/api/health/klerp")
async def health_klerp(force: int = Query(default=0)):
    """Lightweight zero-login probe of Official KL ERP with 25s in-memory cache."""
    global _KLERP_FORCE_PROBE_TS
    now = time.time()

    if _KLERP_PROBE_CACHE["payload"] is not None:
        age = now - float(_KLERP_PROBE_CACHE["ts"])
        if age < _KLERP_PROBE_TTL_S:
            if not (force == 1 and (now - _KLERP_FORCE_PROBE_TS) >= _KLERP_FORCE_COOLDOWN_S):
                cached_payload = dict(_KLERP_PROBE_CACHE["payload"])
                cached_payload["cached"] = True
                return JSONResponse(content=cached_payload, headers={"Cache-Control": "no-store"})

    if force == 1:
        _KLERP_FORCE_PROBE_TS = now

    open_now, retry_after = is_circuit_open()
    if open_now:
        payload = {
            "status": "down",
            "latency_ms": 0,
            "checked_at": _now_iso(),
            "cached": False,
            "circuit_open": True,
            "retry_after_s": retry_after,
            "official_url": "https://newerp.kluniversity.in",
        }
        _KLERP_PROBE_CACHE["ts"] = now
        _KLERP_PROBE_CACHE["payload"] = payload
        return JSONResponse(content=payload, headers={"Cache-Control": "no-store"})

    t0 = time.perf_counter()
    status = "down"
    try:
        async with httpx.AsyncClient(
            follow_redirects=True,
            timeout=httpx.Timeout(4.5, connect=4.0, read=4.5),
            headers={"User-Agent": "EasyKLERP-HealthProbe/1.0"},
        ) as hc:
            res = await hc.head(_KLERP_PROBE_URL)
            if res.status_code == 405:
                res = await hc.get(_KLERP_PROBE_URL)
        latency_ms = int((time.perf_counter() - t0) * 1000)
        if is_klerp_gateway_error(res.status_code, res.text if res.request.method == "GET" else ""):
            record_klerp_failure()
            status = "down"
        elif res.status_code < 400:
            record_klerp_success()
            status = "slow" if latency_ms >= 3500 else "ok"
        else:
            status = "down"
    except (httpx.TimeoutException, httpx.RequestError):
        latency_ms = int((time.perf_counter() - t0) * 1000)
        record_klerp_failure()
        status = "down"

    payload = {
        "status": status,
        "latency_ms": latency_ms,
        "checked_at": _now_iso(),
        "cached": False,
        "circuit_open": False,
        "official_url": "https://newerp.kluniversity.in",
    }
    _KLERP_PROBE_CACHE["ts"] = now
    _KLERP_PROBE_CACHE["payload"] = payload
    return JSONResponse(content=payload, headers={"Cache-Control": "no-store"})


_LTPS_WEIGHTS = {"L": 100, "T": 100, "P": 50, "S": 25}


def _has_timetable_slots(timetable: dict[str, Any]) -> bool:
    weekly = timetable.get("weekly") if isinstance(timetable, dict) else None
    if not isinstance(weekly, dict):
        return False
    return any(isinstance(slots, list) and len(slots) > 0 for slots in weekly.values())


def _synthesize_subjects_from_timetable(
    timetable: dict[str, Any],
    academic_year: str = "",
    semester: str = "",
) -> list[dict[str, Any]]:
    """Build 0-conducted AttendanceSubject cards grouped by (course_code, ltps) from Timetable."""
    weekly = timetable.get("weekly") if isinstance(timetable, dict) else None
    if not isinstance(weekly, dict):
        return []

    courses: dict[str, dict[str, Any]] = {}
    for slots in weekly.values():
        if not isinstance(slots, list):
            continue
        for slot in slots:
            code = str(slot.get("course_code") or "").strip().upper()
            if not code:
                continue
            ltps = str(slot.get("ltps") or "L").strip().upper()[:1]
            if ltps not in _LTPS_WEIGHTS:
                ltps = "L"
            name = str(slot.get("course_name") or f"Course {code}").strip()
            if code not in courses:
                courses[code] = {"course_code": code, "course_name": name, "ltps_set": set()}
            courses[code]["ltps_set"].add(ltps)

    subjects: list[dict[str, Any]] = []
    ltps_order = {"L": 0, "T": 1, "P": 2, "S": 3}
    mode_zero = {
        "effective_conducted": 0,
        "attended": 0,
        "absent": 0,
        "tcbr": 0,
        "weighted_attended": 0,
        "weighted_conducted": 0,
        "raw_percentage": 100.0,
        "percentage": 100,
        "status": "safe",
        "bunk_85": {},
        "bunk_75": {},
    }

    for code, info in sorted(courses.items()):
        comps = []
        for ltps in sorted(info["ltps_set"], key=lambda x: ltps_order.get(x, 9)):
            comps.append(
                {
                    "course_code": code,
                    "course_name": info["course_name"],
                    "ltps": ltps,
                    "weight": _LTPS_WEIGHTS.get(ltps, 100),
                    "section": "Registered",
                    "academic_year": academic_year,
                    "semester": semester,
                    "conducted": 0,
                    "attended": 0,
                    "absent": 0,
                    "tcbr": 0,
                    "fr_date": "N",
                    "portal_component_pct": 100.0,
                }
            )
        subjects.append(
            {
                "course_code": code,
                "course_name": info["course_name"],
                "academic_year": academic_year,
                "semester": semester,
                "components": comps,
                "modes": {
                    "official": dict(mode_zero),
                    "all_tcbr": dict(mode_zero),
                    "raw": dict(mode_zero),
                },
            }
        )
    return subjects


@app.get("/api/bootstrap")
async def bootstrap(
    request: Request,
    response: Response,
    year_id: str = Query(default="", description="Fast-path academic year ID"),
    sem_id: str = Query(default="", description="Fast-path semester ID"),
    skip_profile: bool = Query(default=False, description="Skip profile summary on repeated fast boots"),
    manual: bool = Query(default=False, description="True when user manually selected a term"),
    refresh: bool = Query(default=False),
):
    """
    Fast-path bootstrap:
    1. If year_id and sem_id are provided, immediately fetch attendance + timetable concurrently.
    2. Concurrently fetch profile summary (without full 13 sub-tabs, ~300ms).
    3. Serves profile photo via dedicated binary endpoint /api/profile/photo to keep payload <25kB.
    4. Emits granular phase timings in the Server-Timing response header.
    Caches result for 5 minutes unless refresh=True.
    """
    t_start = time.perf_counter()
    client = KLERPClient(request, response)
    cache_key = f"{client.username}:bootstrap:{year_id}:{sem_id}"
    if not refresh:
        cached = get_cached(cache_key, ttl=300.0)
        if cached:
            response.headers["Server-Timing"] = "cache;dur=0.1, total;dur=0.1"
            return cached

    timings: dict[str, float] = {}
    fallback_notice: str | None = None

    if year_id and sem_id:
        t_w = time.perf_counter()
        tasks = [
            fetch_attendance(client, year_id=year_id, sem_id=sem_id),
            fetch_timetable(client, year_id=year_id, sem_id=sem_id),
        ]
        if not skip_profile:
            tasks.append(fetch_profile_summary_fast(client))

        results = await asyncio.gather(*tasks, return_exceptions=True)
        timings["att_tt"] = round((time.perf_counter() - t_w) * 1000, 1)

        attendance = results[0] if not isinstance(results[0], Exception) else {"subjects": [], "options": {"academic_years": [], "semesters": []}}
        timetable = results[1] if not isinstance(results[1], Exception) else {"weekly": {}, "today_day": "MON", "today": []}
        if not skip_profile and len(results) > 2 and not isinstance(results[2], Exception):
            profile_summary = results[2]
        else:
            profile_summary = {
                "name": client.username or "Student",
                "university_id": client.username or "",
                "photo_url": "/api/profile/photo",
            }

        year_opts = attendance.get("options", {}).get("academic_years", [])
        sem_opts = attendance.get("options", {}).get("semesters", [])
        year_lbl = next((y["label"] for y in year_opts if y["id"] == year_id), "2026-2027")
        sem_lbl = next((s["label"] for s in sem_opts if s["id"] == sem_id), "Even Sem")

        if not attendance.get("subjects") and _has_timetable_slots(timetable):
            attendance["subjects"] = _synthesize_subjects_from_timetable(
                timetable, academic_year=year_lbl, semester=sem_lbl
            )

        track_id = "ug_sem_y3_y4"
        track_def = TRACK_REGISTRY.get(track_id) or TRACK_REGISTRY["ug_sem_y3_y4"]
        defaults = {
            "academic_year_id": year_id,
            "academic_year_label": year_lbl,
            "semester_id": sem_id,
            "semester_label": sem_lbl,
            "study_year": "3",
            "track_id": track_id,
            "track_label": track_def["track_label"],
            "short_label": track_def["short_label"],
            "active_calendar": get_academic_calendar_payload(track_id, sem_lbl, year_lbl),
        }
    else:
        t_w1 = time.perf_counter()
        profile_summary, initial_att = await asyncio.gather(
            fetch_profile_summary_fast(client),
            fetch_attendance(client),
        )
        timings["prof_att"] = round((time.perf_counter() - t_w1) * 1000, 1)

        year_opts = initial_att.get("options", {}).get("academic_years", [])
        sem_opts = initial_att.get("options", {}).get("semesters", [])

        adm_date = parse_admission_date(profile_summary.get("admission_date"))
        uni_id = profile_summary.get("university_id") or client.username
        rough_term = detect_current_academic_term(adm_date, uni_id=uni_id)
        track_id = detect_student_track(
            rough_term["study_year"],
            profile_summary=profile_summary,
            sem_options=sem_opts,
        )
        detected = detect_current_academic_term(adm_date, track_id=track_id, uni_id=uni_id)
        defaults = match_dropdown_options(year_opts, sem_opts, detected)

        resolved_year = defaults["academic_year_id"] or "29"
        resolved_sem = defaults["semester_id"] or "1"
        defaults["academic_year_id"] = resolved_year
        defaults["semester_id"] = resolved_sem

        track_def = TRACK_REGISTRY.get(track_id) or TRACK_REGISTRY["ug_sem_y3_y4"]
        defaults["track_id"] = track_id
        defaults["track_label"] = track_def["track_label"]
        defaults["short_label"] = track_def["short_label"]
        defaults["active_calendar"] = get_academic_calendar_payload(
            track_id,
            defaults.get("semester_label") or detected["semester"],
            defaults.get("academic_year_label") or detected["academic_year"],
        )

        t_w2 = time.perf_counter()
        attendance, timetable = await asyncio.gather(
            fetch_attendance(client, year_id=resolved_year, sem_id=resolved_sem),
            fetch_timetable(client, year_id=resolved_year, sem_id=resolved_sem),
        )
        timings["att_tt"] = round((time.perf_counter() - t_w2) * 1000, 1)

        if not attendance.get("subjects"):
            if _has_timetable_slots(timetable):
                attendance["subjects"] = _synthesize_subjects_from_timetable(
                    timetable,
                    academic_year=defaults.get("academic_year_label") or detected["academic_year"],
                    semester=defaults.get("semester_label") or detected["semester"],
                )
            elif not manual:
                prev = get_previous_term_label(
                    track_id,
                    detected["semester"],
                    detected["academic_year"],
                )
                if prev:
                    prev_sem_label, prev_year_label = prev
                    prev_detected = {
                        **detected,
                        "academic_year": prev_year_label,
                        "semester": prev_sem_label,
                    }
                    prev_defaults = match_dropdown_options(year_opts, sem_opts, prev_detected)
                    prev_y_id = prev_defaults.get("academic_year_id") or resolved_year
                    prev_s_id = prev_defaults.get("semester_id") or resolved_sem

                    if (prev_y_id, prev_s_id) != (resolved_year, resolved_sem):
                        t_w3 = time.perf_counter()
                        prev_att, prev_tt = await asyncio.gather(
                            fetch_attendance(client, year_id=prev_y_id, sem_id=prev_s_id),
                            fetch_timetable(client, year_id=prev_y_id, sem_id=prev_s_id),
                        )
                        timings["fallback"] = round((time.perf_counter() - t_w3) * 1000, 1)

                        if not prev_att.get("subjects") and _has_timetable_slots(prev_tt):
                            prev_att["subjects"] = _synthesize_subjects_from_timetable(
                                prev_tt,
                                academic_year=prev_defaults.get("academic_year_label") or prev_year_label,
                                semester=prev_defaults.get("semester_label") or prev_sem_label,
                            )

                        if prev_att.get("subjects") or _has_timetable_slots(prev_tt):
                            orig_year_lbl = defaults.get("academic_year_label") or detected["academic_year"]
                            orig_sem_lbl = defaults.get("semester_label") or detected["semester"]

                            attendance = prev_att
                            timetable = prev_tt
                            defaults = {
                                **prev_defaults,
                                "academic_year_id": prev_y_id,
                                "semester_id": prev_s_id,
                                "track_id": track_id,
                                "track_label": track_def["track_label"],
                                "short_label": track_def["short_label"],
                                "active_calendar": get_academic_calendar_payload(
                                    track_id,
                                    prev_defaults.get("semester_label") or prev_sem_label,
                                    prev_defaults.get("academic_year_label") or prev_year_label,
                                ),
                            }
                            fallback_notice = (
                                f"{orig_year_lbl} {orig_sem_lbl} has no courses on KLERP yet — "
                                f"showing {defaults['semester_label']}."
                            )

    total_dur = round((time.perf_counter() - t_start) * 1000, 1)
    relog_dur = 0.0
    timing_parts = [f"relog;dur={relog_dur}"]
    for k, v in timings.items():
        timing_parts.append(f"{k};dur={v}")
    timing_parts.append(f"total;dur={total_dur}")
    response.headers["Server-Timing"] = ", ".join(timing_parts)

    result = {
        "synced_at": _now_iso(),
        "detected_on_date": datetime.now().strftime("%Y-%m-%d"),
        "relogged": client.relogged,
        "fallback_notice": fallback_notice,
        "profile_summary": profile_summary,
        "defaults": defaults,
        "options": attendance.get("options") or (initial_att.get("options") if 'initial_att' in locals() else {"academic_years": [], "semesters": []}),
        "attendance": attendance,
        "timetable": timetable,
    }
    set_cached(cache_key, result)
    return result


def _compress_profile_photo(data: bytes, mime: str) -> tuple[bytes, str]:
    """Resize and JPEG-compress student profile photo to max 256x256 (<25 kB) on the fly."""
    try:
        from PIL import Image
    except ImportError:
        return data, mime

    try:
        img = Image.open(io.BytesIO(data))
        if img.mode in ("RGBA", "LA", "P"):
            bg = Image.new("RGB", img.size, (255, 255, 255))
            if img.mode == "P":
                img = img.convert("RGBA")
            bg.paste(img, mask=img.split()[-1] if "A" in img.mode else None)
            img = bg
        elif img.mode != "RGB":
            img = img.convert("RGB")

        img.thumbnail((256, 256), Image.Resampling.LANCZOS)
        out = io.BytesIO()
        img.save(out, format="JPEG", quality=80, optimize=True)
        compressed = out.getvalue()
        if compressed and len(compressed) < len(data):
            return compressed, "image/jpeg"
        return data, mime
    except Exception:
        return data, mime


@app.get("/api/photo")
@app.get("/api/profile/photo")
async def api_profile_photo(
    request: Request,
    response: Response,
    uid: str = Query(default=""),
):
    """
    Serve authenticated student's compressed profile photo (<25 kB) with strict
    no-store/Vary: Cookie headers so neither browser disk cache nor Vercel CDN ever
    leaks photos across accounts.
    """
    client = KLERPClient(request, response)
    req_uid = uid.strip()
    if req_uid and client.username and client.username != "student" and req_uid != client.username:
        raise HTTPException(status_code=403, detail="Profile photo session mismatch")

    photo = get_user_photo(client.username)
    if not photo:
        await fetch_profile_summary_fast(client)
        photo = get_user_photo(client.username)

    if photo:
        mime, data = photo
        out_bytes, out_mime = _compress_profile_photo(data, mime)
        return Response(
            content=out_bytes,
            media_type=out_mime,
            headers={
                "Cache-Control": "private, no-store, no-cache, must-revalidate",
                "Pragma": "no-cache",
                "Expires": "0",
                "Vary": "Cookie",
            },
        )
    raise HTTPException(status_code=404, detail="Profile photo not available")


@app.get("/api/attendance")
async def api_attendance(
    request: Request,
    response: Response,
    year_id: str = Query(default=""),
    sem_id: str = Query(default=""),
    refresh: bool = Query(default=False),
):
    client = KLERPClient(request, response)
    cache_key = f"{client.username}:attendance:{year_id}:{sem_id}"
    if not refresh:
        cached = get_cached(cache_key, ttl=600.0)
        if cached:
            return cached

    data = await fetch_attendance(client, year_id=year_id, sem_id=sem_id)
    result = {"synced_at": _now_iso(), "relogged": client.relogged, **data}
    set_cached(cache_key, result)
    return result


@app.get("/api/attendance/register")
async def api_attendance_register(
    request: Request,
    response: Response,
    url: str = Query(...),
    refresh: bool = Query(default=False),
):
    client = KLERPClient(request, response)
    cache_key = f"{client.username}:att_reg:{url}"
    if not refresh:
        cached = get_cached(cache_key, ttl=1800.0)
        if cached:
            return cached

    data = await fetch_attendance_register_detail(client, url)
    result = {"synced_at": _now_iso(), **data}
    set_cached(cache_key, result)
    return result


class TodayStatusComponentItem(BaseModel):
    key: str
    register_url: str


class TodayStatusRequest(BaseModel):
    date: str = ""
    components: list[TodayStatusComponentItem] = []


@app.post("/api/attendance/today-status")
async def api_attendance_today_status(
    request: Request,
    response: Response,
    body: TodayStatusRequest,
):
    client = KLERPClient(request, response)
    ist_tz = timezone(timedelta(hours=5, minutes=30))
    now_ist = datetime.now(ist_tz)
    target_date = (body.date or "").strip() or now_ist.strftime("%Y-%m-%d")

    statuses = await fetch_today_attendance_status(
        client,
        [{"key": c.key, "register_url": c.register_url} for c in body.components],
        target_date,
    )
    return {
        "date": target_date,
        "checked_at": now_ist.isoformat(timespec="seconds"),
        "statuses": statuses,
    }


@app.get("/api/courses")
async def api_courses(
    request: Request,
    response: Response,
    year_id: str = Query(default=""),
    sem_id: str = Query(default=""),
    refresh: bool = Query(default=False),
):
    client = KLERPClient(request, response)
    cache_key = f"{client.username}:courses:v2:{year_id}:{sem_id}"
    if not refresh:
        cached = get_cached(cache_key, ttl=600.0)
        if cached:
            return cached

    try:
        data = await fetch_courses_and_internals(client, year_id=year_id, sem_id=sem_id)
        result = {"synced_at": _now_iso(), "relogged": client.relogged, **data}
        set_cached(cache_key, result)
        return result
    finally:
        await client.close()


@app.get("/api/courses/handout")
async def api_course_handout(
    request: Request,
    response: Response,
    url: str = Query(...),
    refresh: bool = Query(default=False),
):
    client = KLERPClient(request, response)
    cache_key = f"handout:{url}"
    if not refresh:
        cached = get_cached(cache_key, ttl=86400.0)
        if cached:
            return cached

    try:
        data = await fetch_handout_content(client, url)
        result = {"synced_at": _now_iso(), **data}
        set_cached(cache_key, result)
        return result
    finally:
        await client.close()


@app.get("/api/exams")
async def api_exams(
    request: Request,
    response: Response,
    year_id: str = Query(default=""),
    sem_id: str = Query(default=""),
    refresh: bool = Query(default=False),
):
    client = KLERPClient(request, response)
    cache_key = f"{client.username}:exams:v4:{year_id}:{sem_id}"
    if not refresh:
        cached = get_cached(cache_key, ttl=600.0)
        if cached:
            return cached

    data = await fetch_exams_bundle(client, year_id=year_id, sem_id=sem_id)
    result = {"synced_at": _now_iso(), "relogged": client.relogged, **data}
    seating_count = len(data.get("seating") or [])
    scripts_count = len(data.get("answer_scripts") or [])
    results_count = len(data.get("end_results") or [])
    logger.info(
        "/api/exams (%s, %s): seating=%d, scripts=%d, results=%d",
        year_id,
        sem_id,
        seating_count,
        scripts_count,
        results_count,
    )
    if not (seating_count == 0 and scripts_count > 0):
        set_cached(cache_key, result)
    return result


_BOOKLET_PDF_CACHE: dict[str, tuple[float, bytes]] = {}


def _get_cached_booklet_pdf(url: str, ttl: float = 3600.0) -> bytes | None:
    now = time.time()
    if url in _BOOKLET_PDF_CACHE:
        cached_time, data = _BOOKLET_PDF_CACHE[url]
        if now - cached_time < ttl:
            return data
        del _BOOKLET_PDF_CACHE[url]
    return None


def _set_cached_booklet_pdf(url: str, data: bytes) -> None:
    if len(_BOOKLET_PDF_CACHE) > 12:
        oldest = min(_BOOKLET_PDF_CACHE.keys(), key=lambda k: _BOOKLET_PDF_CACHE[k][0])
        del _BOOKLET_PDF_CACHE[oldest]
    _BOOKLET_PDF_CACHE[url] = (time.time(), data)


def _resolve_booklet_url(b64: str, url: str) -> str:
    """Decode base64 (standard or urlsafe, with or without '=' padding) or fallback to url, enforcing SSRF check."""
    raw_url = ""
    if b64:
        try:
            norm_b64 = b64.strip().replace("+", "-").replace("/", "_")
            padded_b64 = norm_b64 + "=" * (-len(norm_b64) % 4)
            raw_url = base64.urlsafe_b64decode(padded_b64.encode("ascii")).decode("utf-8")
        except Exception:
            raise HTTPException(status_code=400, detail="Malformed b64 booklet parameter.")
    else:
        raw_url = sanitize_klerp_url(url)

    if not is_safe_booklet_url(raw_url):
        raise HTTPException(status_code=400, detail="Invalid booklet URL host.")
    return raw_url


@app.get("/api/exams/booklet")
async def api_exams_booklet(
    request: Request,
    response: Response,
    url: str = Query(default="", description="Encoded booklet page URL from KLERP"),
    b64: str = Query(default="", description="Base64-encoded booklet URL from KLERP"),
):
    """
    Fetch evaluated answer script booklet details and scorecard.
    Validates URL host against trusted KLERP domains to prevent SSRF.
    Supports Base64-encoded URLs to prevent query-string unquoting corruption.
    """
    raw_url = _resolve_booklet_url(b64, url)
    response.headers["Cache-Control"] = "private, no-store"

    client = KLERPClient(request, response)
    try:
        page_res = await client.get(raw_url)
        if page_res.status_code != 200:
            raise HTTPException(status_code=page_res.status_code, detail=f"KLERP returned status {page_res.status_code} for booklet.")

        data = parse_booklet_page(page_res.text)
        pdf_url = data.get("pdf_url")

        total_pages = 0
        if pdf_url and is_safe_booklet_url(pdf_url):
            # Fetch or retrieve cached PDF to calculate total pages
            pdf_bytes = _get_cached_booklet_pdf(pdf_url)
            if not pdf_bytes:
                pdf_res = await client.get(pdf_url)
                if pdf_res.status_code == 200 and pdf_res.content.startswith(b"%PDF"):
                    pdf_bytes = pdf_res.content
                    _set_cached_booklet_pdf(pdf_url, pdf_bytes)

            if pdf_bytes:
                if pypdf:
                    try:
                        reader = pypdf.PdfReader(io.BytesIO(pdf_bytes))
                        total_pages = len(reader.pages)
                    except Exception:
                        total_pages = max(1, len(re.findall(rb"/Type\s*/Page[^s]", pdf_bytes)))
                elif fitz:
                    try:
                        doc = fitz.open(stream=pdf_bytes, filetype="pdf")
                        total_pages = doc.page_count
                        doc.close()
                    except Exception:
                        total_pages = 1
                else:
                    total_pages = max(1, len(re.findall(rb"/Type\s*/Page[^s]", pdf_bytes)))

        data["total_pages"] = total_pages
        if pdf_url:
            pdf_b64 = base64.urlsafe_b64encode(pdf_url.encode("utf-8")).decode("ascii").rstrip("=")
            data["pdf_proxy_url"] = f"/api/exams/booklet/pdf?b64={quote(pdf_b64)}&url={quote(pdf_url)}"
        else:
            data["pdf_proxy_url"] = ""

        data["pages"] = [
            {
                "page_number": p,
                "image_proxy_url": f"/api/exams/booklet/page?b64={quote(pdf_b64)}&url={quote(pdf_url)}&page={p}" if pdf_url else "",
            }
            for p in range(1, total_pages + 1)
        ]
        return data
    except (HTTPException, KlerpTimeoutError, KlerpUnavailableError):
        raise
    except (httpx.RequestError, httpx.TimeoutException) as exc:
        raise HTTPException(status_code=502, detail=f"Upstream KLERP error fetching booklet: {exc}")
    except Exception:
        logger.exception("Unexpected error in /api/exams/booklet")
        raise HTTPException(status_code=500, detail="Internal server error while processing booklet.")
    finally:
        await client.close()


@app.get("/api/exams/booklet/page")
async def api_exams_booklet_page(
    request: Request,
    response: Response,
    url: str = Query(default="", description="Target image or PDF URL"),
    b64: str = Query(default="", description="Base64-encoded target URL"),
    page: int = Query(default=1, ge=1, description="1-indexed page number"),
):
    """
    Proxy an individual booklet page as a JPEG image or binary image.
    Prevents SSRF and caches PDF binary in memory.
    """
    raw_url = _resolve_booklet_url(b64, url)

    client = KLERPClient(request, response)
    try:
        content_bytes = _get_cached_booklet_pdf(raw_url)
        content_type = "application/pdf"
        if not content_bytes:
            res = await client.get(raw_url)
            if res.status_code != 200:
                raise HTTPException(status_code=res.status_code, detail="Failed to fetch page asset.")
            content_bytes = res.content
            content_type = res.headers.get("content-type", "")

        # If already an image, return it directly
        if "image" in content_type and not content_bytes.startswith(b"%PDF"):
            return Response(
                content=content_bytes,
                media_type=content_type,
                headers={"Cache-Control": "private, max-age=3600"},
            )

        # PDF rendering using PyMuPDF (fitz)
        _set_cached_booklet_pdf(raw_url, content_bytes)
        if fitz:
            try:
                doc = fitz.open(stream=content_bytes, filetype="pdf")
                p_idx = max(0, min(page - 1, doc.page_count - 1))
                page_obj = doc.load_page(p_idx)
                # 150 DPI provides crisp handwriting clarity without excessive payload (~250-400KB)
                pix = page_obj.get_pixmap(dpi=150)
                jpeg_bytes = pix.tobytes("jpeg")
                doc.close()
                return Response(
                    content=jpeg_bytes,
                    media_type="image/jpeg",
                    headers={"Cache-Control": "private, max-age=3600"},
                )
            except Exception as e:
                # If rendering failed, return raw PDF stream
                pass

        return Response(
            content=content_bytes,
            media_type="application/pdf",
            headers={"Cache-Control": "private, max-age=3600"},
        )
    except (HTTPException, KlerpTimeoutError, KlerpUnavailableError):
        raise
    except (httpx.RequestError, httpx.TimeoutException) as exc:
        raise HTTPException(status_code=502, detail=f"Upstream KLERP error fetching booklet page: {exc}")
    except Exception:
        logger.exception("Unexpected error in /api/exams/booklet/page")
        raise HTTPException(status_code=500, detail="Internal server error while processing booklet page.")
    finally:
        await client.close()


@app.get("/api/exams/booklet/pdf")
async def api_exams_booklet_pdf(
    request: Request,
    response: Response,
    url: str = Query(default="", description="Target PDF URL"),
    b64: str = Query(default="", description="Base64-encoded target PDF URL"),
):
    """Direct inline PDF viewer proxy with caching."""
    raw_url = _resolve_booklet_url(b64, url)

    client = KLERPClient(request, response)
    try:
        content_bytes = _get_cached_booklet_pdf(raw_url)
        if not content_bytes:
            res = await client.get(raw_url)
            if res.status_code != 200:
                raise HTTPException(status_code=res.status_code, detail="Failed to fetch booklet PDF.")
            content_bytes = res.content
            _set_cached_booklet_pdf(raw_url, content_bytes)

        return Response(
            content=content_bytes,
            media_type="application/pdf",
            headers={
                "Content-Disposition": "inline; filename=answer_booklet.pdf",
                "Cache-Control": "private, max-age=3600",
            },
        )
    except (HTTPException, KlerpTimeoutError, KlerpUnavailableError):
        raise
    except (httpx.RequestError, httpx.TimeoutException) as exc:
        raise HTTPException(status_code=502, detail=f"Upstream KLERP error fetching booklet PDF: {exc}")
    except Exception:
        logger.exception("Unexpected error in /api/exams/booklet/pdf")
        raise HTTPException(status_code=500, detail="Internal server error while processing booklet PDF.")
    finally:
        await client.close()


@app.get("/api/exams/qp/options")
async def api_exams_qp_options(
    request: Request,
    response: Response,
    refresh: bool = Query(default=False),
):
    """Fetch academic year, semester, and exam regularity dropdown options for Question Papers."""
    client = KLERPClient(request, response)
    cache_key = f"{client.username}:qp_options"
    if not refresh:
        cached = get_cached(cache_key, ttl=3600.0)
        if cached:
            return cached

    try:
        data = await fetch_qp_options(client)
        result = {"synced_at": _now_iso(), **data}
        set_cached(cache_key, result)
        return result
    finally:
        await client.close()


@app.get("/api/exams/qp/courses")
async def api_exams_qp_courses(
    request: Request,
    response: Response,
    year_id: str = Query(...),
    sem_id: str = Query(...),
    exam_type: str = Query(default="1"),
    refresh: bool = Query(default=False),
):
    """Fetch registered courses for the chosen term via KLERP getcoursesjax."""
    client = KLERPClient(request, response)
    cache_key = f"{client.username}:qp_courses:{year_id}:{sem_id}:{exam_type}"
    if not refresh:
        cached = get_cached(cache_key, ttl=1800.0)
        if cached:
            return cached

    try:
        courses = await fetch_qp_courses(client, year_id=year_id, sem_id=sem_id, exam_type=exam_type)
        result = {"synced_at": _now_iso(), "courses": courses}
        set_cached(cache_key, result)
        return result
    finally:
        await client.close()


@app.get("/api/exams/qp/list")
async def api_exams_qp_list(
    request: Request,
    response: Response,
    year_id: str = Query(...),
    sem_id: str = Query(...),
    course_id: str = Query(...),
    exam_type: str = Query(default="1"),
    refresh: bool = Query(default=False),
):
    """Fetch question paper component rows for the selected course."""
    client = KLERPClient(request, response)
    cache_key = f"{client.username}:qp_list:{year_id}:{sem_id}:{course_id}:{exam_type}"
    if not refresh:
        cached = get_cached(cache_key, ttl=1800.0)
        if cached:
            return cached

    try:
        data = await fetch_qp_components(
            client,
            year_id=year_id,
            sem_id=sem_id,
            course_id=course_id,
            exam_type=exam_type,
        )
        result = {"synced_at": _now_iso(), **data}
        set_cached(cache_key, result)
        return result
    finally:
        await client.close()


@app.get("/api/exams/qp/paper")
async def api_exams_qp_paper(
    request: Request,
    response: Response,
    url: str = Query(..., description="Encoded question paper URL from KLERP"),
):
    """Fetch and return parsed question paper (HTML or PDF). SSRF validated."""
    raw_url = sanitize_klerp_url(url)
    if not is_safe_booklet_url(raw_url):
        raise HTTPException(status_code=400, detail="Invalid question paper URL host.")

    client = KLERPClient(request, response)
    try:
        res = await client.get(raw_url)
        if res.status_code != 200:
            raise HTTPException(status_code=res.status_code, detail=f"KLERP returned status {res.status_code} for question paper.")

        c_type = res.headers.get("content-type", "").lower()
        if res.content.startswith(b"%PDF") or "application/pdf" in c_type:
            # Return streaming PDF
            return StreamingResponse(
                io.BytesIO(res.content),
                media_type="application/pdf",
                headers={"Content-Disposition": "inline; filename=question_paper.pdf"},
            )

        # Parse HTML question paper
        parsed = parse_qp_paper_html(res.text)
        return parsed
    except (HTTPException, KlerpTimeoutError, KlerpUnavailableError):
        raise
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Failed to fetch question paper: {str(exc)}")
    finally:
        await client.close()


@app.get("/api/exams/qp/asset")
async def api_exams_qp_asset(
    request: Request,
    response: Response,
    url: str = Query(..., description="Target image or asset URL"),
):
    """Proxy individual diagram/equation images embedded in question papers."""
    raw_url = sanitize_klerp_url(url)
    if not is_safe_booklet_url(raw_url):
        raise HTTPException(status_code=400, detail="Invalid asset URL host.")

    client = KLERPClient(request, response)
    try:
        res = await client.get(raw_url)
        if res.status_code != 200:
            raise HTTPException(status_code=res.status_code, detail=f"KLERP returned status {res.status_code} for question paper asset.")

        c_type = res.headers.get("content-type", "image/png")
        return Response(
            content=res.content,
            media_type=c_type,
            headers={"Cache-Control": "private, max-age=3600"},
        )
    except (HTTPException, KlerpTimeoutError, KlerpUnavailableError):
        raise
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Failed to fetch question paper asset: {str(exc)}")
    finally:
        await client.close()




@app.get("/api/fees")
async def api_fees(
    request: Request,
    response: Response,
    refresh: bool = Query(default=False),
):
    client = KLERPClient(request, response)
    cache_key = f"{client.username}:fees"
    if not refresh:
        cached = get_cached(cache_key, ttl=600.0)
        if cached:
            return cached

    data = await fetch_fees_overview(client)
    result = {"synced_at": _now_iso(), "relogged": client.relogged, **data}
    set_cached(cache_key, result)
    return result


@app.get("/api/fees/catalog")
async def api_fees_catalog(
    request: Request,
    response: Response,
    refresh: bool = Query(default=False),
):
    client = KLERPClient(request, response)
    cache_key = "fees:catalog"
    if not refresh:
        cached = get_cached(cache_key, ttl=86400.0)
        if cached:
            return cached

    data = await fetch_global_fee_catalog(client)
    result = {"synced_at": _now_iso(), "relogged": client.relogged, **data}
    set_cached(cache_key, result)
    return result


@app.get("/api/profile")
async def api_profile(
    request: Request,
    response: Response,
    refresh: bool = Query(default=False),
):
    client = KLERPClient(request, response)
    cache_key = f"{client.username}:profile"
    if not refresh:
        cached = get_cached(cache_key, ttl=3600.0)
        if cached:
            return cached

    try:
        data = await fetch_full_profile(client)
        result = {"synced_at": _now_iso(), "relogged": client.relogged, **data}
        set_cached(cache_key, result)
        return result
    finally:
        await client.close()


@app.get("/api/timetable")
async def api_timetable(
    request: Request,
    response: Response,
    year_id: str = Query(default=""),
    sem_id: str = Query(default=""),
    refresh: bool = Query(default=False),
):
    client = KLERPClient(request, response)
    cache_key = f"{client.username}:timetable:{year_id}:{sem_id}"
    if not refresh:
        cached = get_cached(cache_key, ttl=3600.0)
        if cached:
            return cached

    data = await fetch_timetable(client, year_id=year_id, sem_id=sem_id)
    result = {"synced_at": _now_iso(), "relogged": client.relogged, **data}
    set_cached(cache_key, result)
    return result


@app.get("/api/cgpa")
async def api_cgpa(
    request: Request,
    response: Response,
    refresh: bool = Query(default=False),
):
    client = KLERPClient(request, response)
    cache_key = f"{client.username}:cgpa"
    if not refresh:
        cached = get_cached(cache_key, ttl=3600.0)
        if cached:
            return cached

    data = await fetch_cgpa(client)
    result = {"synced_at": _now_iso(), "relogged": client.relogged, **data}
    set_cached(cache_key, result)
    return result


class CgpaMarksItem(BaseModel):
    course_code: str
    detail_url: str | None = None
    term: str | None = None


class CgpaMarksRequest(BaseModel):
    items: list[CgpaMarksItem]


@app.post("/api/cgpa/marks")
async def api_cgpa_marks(
    payload: CgpaMarksRequest,
    request: Request,
    response: Response,
):
    """
    Hydrate internal marks, external marks, and total marks for requested courses concurrently.
    Protects against SSRF by validating all detail URLs against allowed KLERP hosts.
    Uses asyncio.Semaphore(10) to fetch in fast parallel batches without overloading KLERP.
    """
    client = KLERPClient(request, response)
    sem = asyncio.Semaphore(10)
    results: dict[str, Any] = {}

    async def _fetch_single(item: CgpaMarksItem) -> None:
        code = (item.course_code or "").strip()
        detail_url = (item.detail_url or "").strip()
        if not code or not detail_url:
            return
        clean_url = sanitize_klerp_url(detail_url)
        if not is_safe_booklet_url(clean_url):
            return
        async with sem:
            try:
                res = await client.get(clean_url)
                if res.status_code == 200:
                    info = parse_consolidate_info(res.text)
                    results[code] = info
            except Exception:
                pass

    try:
        await asyncio.gather(*[_fetch_single(it) for it in payload.items], return_exceptions=True)
    finally:
        await client.close()

    return {
        "synced_at": _now_iso(),
        "marks": results,
    }


@app.get("/api/counselling")
async def api_counselling(
    request: Request,
    response: Response,
    refresh: bool = Query(default=False),
):
    client = KLERPClient(request, response)
    cache_key = f"{client.username}:counselling"
    if not refresh:
        cached = get_cached(cache_key, ttl=1800.0)
        if cached:
            return cached

    data = await fetch_counselling(client)
    result = {"synced_at": _now_iso(), "relogged": client.relogged, **data}
    set_cached(cache_key, result)
    return result


@app.get("/api/hallticket")
async def api_hallticket(
    request: Request,
    response: Response,
    year_id: str = Query(default=""),
    sem_id: str = Query(default=""),
    regularity: str = Query(default="Regular"),
    refresh: bool = Query(default=False),
):
    client = KLERPClient(request, response)
    cache_key = f"{client.username}:hallticket:{year_id}:{sem_id}:{regularity}"
    if not refresh:
        cached = get_cached(cache_key, ttl=3600.0)
        if cached:
            return cached

    data = await fetch_hallticket(client, year_id=year_id, sem_id=sem_id, regularity=regularity)
    result = {"synced_at": _now_iso(), "relogged": client.relogged, **data}
    set_cached(cache_key, result)
    return result


@app.get("/api/library")
async def api_library(
    request: Request,
    response: Response,
    refresh: bool = Query(default=False),
):
    client = KLERPClient(request, response)
    cache_key = f"{client.username}:library"
    if not refresh:
        cached = get_cached(cache_key, ttl=1800.0)
        if cached:
            return cached

    data = await fetch_library_and_nodue(client)
    result = {"synced_at": _now_iso(), "relogged": client.relogged, **data}
    set_cached(cache_key, result)
    return result
