from __future__ import annotations

import os

# Must be set before any onnxruntime / numpy / OpenCV import (512 MB Render free tier safety)
os.environ.setdefault("ORT_DISABLE_TELEMETRY", "1")
os.environ.setdefault("OMP_NUM_THREADS", "1")
os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")

import asyncio
import base64
import io
import logging
import re
import time
from collections import OrderedDict
from collections.abc import Awaitable, Callable
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from typing import Any
from urllib.parse import quote

import httpx
from fastapi import FastAPI, HTTPException, Query, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from starlette.background import BackgroundTask, BackgroundTasks
from starlette.middleware.gzip import GZipMiddleware

from api.academic_calendar import CALENDAR_YEAR, TRACK_REGISTRY, get_academic_calendar_payload
from api.auth import (
    KLERP_LATENCY_MS_VAR,
    SESSION_KEY_SOURCE,
    KLERPClient,
    KlerpTimeoutError,
    KlerpUnavailableError,
    apply_queued_cookies,
    is_circuit_open,
    is_klerp_gateway_error,
    page_error,
    record_klerp_failure,
    record_klerp_success,
    router as auth_router,
)
from api.cache import delete_cached, get_cached, set_cached
from api.clock import ist_now, ist_today
from api.scrapers import get_page, load_page
from api.scrapers.attendance import (
    LTPS_WEIGHTS,
    calculate_subject_mode_metrics,
    fetch_attendance,
    fetch_today_attendance_status,
)
from api.scrapers.cgpa import fetch_cgpa
from api.scrapers.counselling import fetch_counselling
from api.scrapers.courses import fetch_courses_and_internals, fetch_handout_content
from api.scrapers.crt import fetch_crt_attendance
from api.scrapers.exams import (
    fetch_exams_bundle,
    fetch_qp_components,
    fetch_qp_courses,
    fetch_qp_options,
    is_safe_booklet_url,
    parse_booklet_page,
    parse_consolidate_info,
    parse_qp_paper_html,
    sanitize_klerp_url,
)
from api.scrapers.fees import fetch_fees_overview, fetch_global_fee_catalog
from api.scrapers.hallticket import fetch_hallticket, fetch_hallticket_file
from api.scrapers.library import fetch_library_and_nodue
from api.scrapers.profile import fetch_full_profile, fetch_profile_summary_fast, get_user_photo
from api.scrapers.timetable import fetch_timetable
from api.term_detector import (
    detect_current_academic_term,
    detect_student_track,
    get_previous_term_label,
    match_dropdown_options,
    parse_admission_date,
    study_year_in,
)
from api.admin import router as admin_router
from api.admin.auth import verify_same_origin
from api.feedback import fetch_feedback_form, fetch_pending_feedback, submit_feedback_form
from api.analytics import router as analytics_router
from api.analytics.store import (
    extract_repo_frame,
    record_api_error,
    record_api_health,
)
from api.http_pool import close_all_pools, new_klerp_client
from api.preferences import router as preferences_router
from api.tg_alerts import router as telegram_router
from api.timing import add_klerp_ms, format_server_timing, reset_timing, start_timing

logger = logging.getLogger(__name__)


@asynccontextmanager
async def _lifespan(_app: FastAPI):
    yield
    await close_all_pools()


app = FastAPI(title="EasyKLERP API", version="1.0.0", lifespan=_lifespan)

app.add_middleware(GZipMiddleware, minimum_size=500)

def _allowed_cors_origins() -> list[str]:
    origins = [
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "https://easyklerp.vercel.app",
    ]
    extra = os.getenv("ALLOWED_ORIGINS", "")
    for item in extra.split(","):
        origin = item.strip().rstrip("/")
        if origin and origin not in origins:
            origins.append(origin)
    return origins


app.add_middleware(
    CORSMiddleware,
    allow_origins=_allowed_cors_origins(),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["X-KLERP-Latency-Ms", "Server-Timing"],
)


def _error_answer(status: int, code: str, detail: str, **extra: Any) -> JSONResponse:
    return JSONResponse(
        status_code=status,
        content={"error_code": code, "detail": detail, **extra},
        headers={"Cache-Control": "private, no-store"},
    )


def _erp_too_slow(detail: str, latency_ms: int, retry_after_s: int) -> JSONResponse:
    return _error_answer(
        504,
        "KLERP_TIMEOUT",
        detail,
        source="official_klerp",
        latency_ms=latency_ms,
        retry_after_s=retry_after_s,
    )


@app.exception_handler(KlerpTimeoutError)
async def klerp_timeout_handler(_request: Request, exc: KlerpTimeoutError):
    return _erp_too_slow(exc.message, exc.latency_ms, exc.retry_after_s)


@app.exception_handler(KlerpUnavailableError)
async def klerp_unavailable_handler(_request: Request, exc: KlerpUnavailableError):
    if exc.upstream_status == 500:
        # Only this page failed. The app must not tell students that the whole ERP is down.
        return _error_answer(502, "KLERP_PAGE_ERROR", exc.message, source="official_klerp")
    return _error_answer(
        503,
        "KLERP_UNAVAILABLE",
        exc.message,
        source="official_klerp",
        circuit_open=exc.circuit_open,
        retry_after_s=exc.retry_after_s,
        upstream_status=exc.upstream_status,
        latency_ms=exc.latency_ms,
    )


@app.exception_handler(httpx.TimeoutException)
async def httpx_timeout_handler(_request: Request, exc: httpx.TimeoutException):
    return _erp_too_slow("The KL ERP is taking too long to answer.", 12000, 5)


@app.exception_handler(httpx.RequestError)
async def httpx_connect_handler(_request: Request, exc: httpx.RequestError):
    return _error_answer(
        503,
        "KLERP_UNAVAILABLE",
        "The KL ERP is down or not answering.",
        source="official_klerp",
        circuit_open=False,
        retry_after_s=10,
    )


@app.exception_handler(Exception)
async def unexpected_error_handler(request: Request, exc: Exception):
    logger.error("Unexpected error in the API", exc_info=exc)
    resp = _error_answer(500, "INTERNAL_ERROR", "Something went wrong on our side. Try again in a moment.")
    if _should_track_api_health(request.url.path):
        request.state._diag_recorded = True
        resp.background = BackgroundTask(
            record_api_error,
            request.method,
            request.url.path,
            500,
            type(exc).__name__,
            extract_repo_frame(exc),
            str(exc),
        )
    return resp


_HEALTH_TRACK_EXCLUDED_PREFIXES = (
    "/api/admin",
    "/api/preferences",
    "/api/t",
    "/api/health",
    "/api/cron",
    "/api/telegram",
)


def _should_track_api_health(path: str) -> bool:
    if not path.startswith("/api/"):
        return False
    return not any(
        path == prefix or path.startswith(f"{prefix}/")
        for prefix in _HEALTH_TRACK_EXCLUDED_PREFIXES
    )


@app.middleware("http")
async def finish_api_request(request: Request, call_next):
    """Save sign-in changes, close any per-request ERP clients, and report zero-PII Server-Timing."""
    start = time.perf_counter()
    token = KLERP_LATENCY_MS_VAR.set(None)
    timing_tokens = start_timing()
    try:
        response = await call_next(request)
    finally:
        lat_ms = KLERP_LATENCY_MS_VAR.get()
        KLERP_LATENCY_MS_VAR.reset(token)
        for klerp_client in getattr(request.state, "klerp_clients", []):
            await klerp_client.close()
        dur_ms = (time.perf_counter() - start) * 1000
        st_value = format_server_timing(dur_ms)
        reset_timing(timing_tokens)
    apply_queued_cookies(request, response)
    existing = response.headers.get("Server-Timing")
    if existing:
        response.headers["Server-Timing"] = f"{existing}, {st_value}"
    else:
        response.headers["Server-Timing"] = st_value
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

        # Record explicit 500/502 responses (strictly excluding 503 and 504)
        if status in (500, 502) and not getattr(request.state, "_diag_recorded", False):
            err_msg = f"HTTP {status}"
            try:
                import json as _json
                raw_body = getattr(response, "body", b"")
                if raw_body:
                    parsed = _json.loads(raw_body.decode("utf-8", errors="ignore"))
                    if isinstance(parsed, dict):
                        err_msg = str(parsed.get("detail") or parsed.get("error_code") or err_msg)
            except Exception:
                pass
            bg_err = BackgroundTask(
                record_api_error,
                request.method,
                path,
                status,
                "KLERPPageError" if status == 502 else "HTTP500",
                path,
                err_msg,
            )
            if response.background is None:
                response.background = bg_err
            elif isinstance(response.background, BackgroundTasks):
                response.background.tasks.append(bg_err)
            else:
                tasks = BackgroundTasks()
                tasks.tasks.append(response.background)
                tasks.tasks.append(bg_err)
                response.background = tasks

    return response


app.include_router(auth_router)
app.include_router(telegram_router)
app.include_router(analytics_router)
app.include_router(admin_router)
app.include_router(preferences_router)


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


_KLERP_PROBE_CACHE: dict[str, Any] = {"ts": 0.0, "payload": None}
_KLERP_FORCE_PROBE_TS: float = 0.0
_KLERP_PROBE_TTL_S = 25.0
_KLERP_FORCE_COOLDOWN_S = 5.0
_KLERP_PROBE_URL = "https://newerp.kluniversity.in/index.php?r=site%2Flogin"


@app.get("/api/health")
async def health():
    return {
        "status": "ok",
        "service": "easyklerp",
        "timestamp": _now_iso(),
        # False means EASYKLERP_SECRET_KEY is missing and students are signed out on every restart.
        "keeps_sign_in": SESSION_KEY_SOURCE != "temporary",
    }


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
        probe_timeout = httpx.Timeout(4.5, connect=4.0, read=4.5)
        probe_headers = {"User-Agent": "EasyKLERP-HealthProbe/1.0"}
        async with new_klerp_client(headers=probe_headers, timeout=probe_timeout) as hc:
            res = await hc.head(_KLERP_PROBE_URL)
            if res.status_code == 405:
                res = await hc.get(_KLERP_PROBE_URL)
        latency_ms = int((time.perf_counter() - t0) * 1000)
        add_klerp_ms(latency_ms)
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


async def _saved_or_new(
    client: KLERPClient,
    name: str,
    ttl: float,
    refresh: bool,
    load: Callable[[], Awaitable[dict[str, Any]]],
) -> dict[str, Any]:
    """
    This student's saved answer, or a new one from the ERP. An answer with a missing part
    ("partial") is not saved, so the next visit tries again.
    """
    key = f"{client.username}:{name}"
    saved = None if refresh else get_cached(key, ttl=ttl)
    if saved is not None:
        return saved
    data = await load()
    answer = {"synced_at": _now_iso(), "relogged": client.relogged, **data}
    if not answer.get("partial"):
        set_cached(key, answer)
    return answer


def _subjects_from_timetable(timetable: dict[str, Any], term: dict[str, Any]) -> list[dict[str, Any]]:
    """The courses of a term that has a timetable but no counted class yet."""
    courses: dict[str, dict[str, Any]] = {}
    for slots in timetable["weekly"].values():
        for slot in slots:
            code = str(slot.get("course_code") or "").strip().upper()
            if not code:
                continue
            course = courses.setdefault(code, {"name": slot.get("course_name") or code, "parts": set()})
            course["parts"].add(slot["ltps"] if slot.get("ltps") in LTPS_WEIGHTS else "L")

    subjects: list[dict[str, Any]] = []
    for code, course in sorted(courses.items()):
        about = {
            "course_code": code,
            "course_name": course["name"],
            "academic_year": term["academic_year_label"],
            "semester": term["semester_label"],
        }
        components = [
            {
                **about,
                "ltps": part,
                "weight": weight,
                "section": "",
                "conducted": 0,
                "attended": 0,
                "absent": 0,
                "tcbr": 0,
                "fr_date": "N",
                "portal_component_pct": 0,
            }
            for part, weight in LTPS_WEIGHTS.items()
            if part in course["parts"]
        ]
        modes = {mode: calculate_subject_mode_metrics(components, mode) for mode in ("official", "all_tcbr", "raw")}
        subjects.append({**about, "components": components, "modes": modes})
    return subjects


def _describe_term(options: dict[str, Any], term: dict[str, Any]) -> dict[str, Any]:
    """The ERP ids, names and calendar of a term."""
    found = match_dropdown_options(options["academic_years"], options["semesters"], term)
    track = TRACK_REGISTRY.get(term["track_id"]) or TRACK_REGISTRY["ug_sem_y3_y4"]
    calendar = None
    if found["academic_year_label"] == CALENDAR_YEAR:
        calendar = get_academic_calendar_payload(term["track_id"], found["semester_label"], CALENDAR_YEAR)
    return {
        **found,
        "track_label": track["track_label"],
        "short_label": track["short_label"],
        "active_calendar": calendar,
    }


async def _load_term(
    client: KLERPClient, term: dict[str, Any], loaded: tuple[Any, Any] = (None, None)
) -> tuple[dict[str, Any], dict[str, Any]]:
    """
    Attendance and timetable of one term. A timetable that did not load is marked as partial.
    `loaded` are answers from before the term was known; they are used if they are of this term.
    """
    ids = {"year_id": term["academic_year_id"], "sem_id": term["semester_id"]}
    attendance, timetable = (
        answer if isinstance(answer, dict) and answer.get("term") == ids else None for answer in loaded
    )

    async def _attendance() -> dict[str, Any]:
        return attendance if attendance is not None else await fetch_attendance(client, **ids)

    async def _timetable() -> dict[str, Any]:
        if timetable is not None:
            return timetable
        try:
            return await fetch_timetable(client, **ids)
        except HTTPException:
            raise
        except Exception as exc:
            logger.warning("Could not load the timetable: %r", exc)
            return {"weekly": {}, "today_day": "", "today": [], "partial": True}

    attendance, timetable = await asyncio.gather(_attendance(), _timetable())
    if not attendance["subjects"]:
        if timetable.get("partial"):
            # Without either of them nobody can tell whether the term has courses
            raise page_error()
        attendance = {**attendance, "subjects": _subjects_from_timetable(timetable, term)}
    return attendance, timetable


async def _load_bootstrap(client: KLERPClient) -> dict[str, Any]:
    # The ERP's default term is nearly always the right one, so it is loaded together with the profile
    profile, first, first_timetable = await asyncio.gather(
        fetch_profile_summary_fast(client), fetch_attendance(client), fetch_timetable(client), return_exceptions=True
    )
    for part in (first, profile):
        if isinstance(part, HTTPException):
            raise part
    if isinstance(first, BaseException):
        raise first
    partial = isinstance(profile, BaseException)
    if partial:
        logger.warning("Could not load the profile summary: %r", profile)
        profile = {"name": client.username, "university_id": client.username, "photo_url": "/api/profile/photo"}

    options = first["options"]
    admitted = parse_admission_date(profile.get("admission_date"))
    uid = profile.get("university_id") or client.username
    study_year = detect_current_academic_term(admitted, uni_id=uid)["study_year"]
    track_id = detect_student_track(study_year, profile_summary=profile, sem_options=options["semesters"])
    running = detect_current_academic_term(admitted, track_id=track_id, uni_id=uid)
    term = _describe_term(options, running)
    attendance, timetable = await _load_term(client, term, (first, first_timetable))

    notice = None
    previous = None if attendance["subjects"] else get_previous_term_label(
        track_id, running["semester"], running["academic_year"]
    )
    if previous:
        # Until the ERP has courses for a new term, the last one is more useful than an empty page
        semester, academic_year = previous
        last_term = _describe_term(
            options,
            {
                **running,
                "academic_year": academic_year,
                "semester": semester,
                "study_year": study_year_in(academic_year, admitted, uid),
            },
        )
        try:
            last_attendance, last_timetable = await _load_term(client, last_term)
        except HTTPException:
            raise
        except Exception as exc:
            logger.warning("Could not load the previous term: %r", exc)
            partial = True
        else:
            if last_attendance["subjects"]:
                notice = (
                    f"The ERP has no courses for {term['semester_label']} {term['academic_year_label']} yet. "
                    f"Showing {last_term['semester_label']} {last_term['academic_year_label']}."
                )
                term, attendance, timetable = last_term, last_attendance, last_timetable

    return {
        "detected_on_date": ist_today().isoformat(),
        "fallback_notice": notice,
        "profile_summary": profile,
        "defaults": term,
        "options": options,
        "attendance": attendance,
        "timetable": timetable,
        "partial": partial or bool(timetable.get("partial")),
    }


@app.get("/api/bootstrap")
async def bootstrap(
    request: Request,
    response: Response,
    refresh: bool = Query(default=False),
):
    """What the app opens with: the student, the running term, its attendance and its timetable."""
    client = KLERPClient(request, response)
    return await _saved_or_new(client, "bootstrap", 300.0, refresh, lambda: _load_bootstrap(client))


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
    return await _saved_or_new(
        client,
        f"attendance:{year_id}:{sem_id}",
        600.0,
        refresh,
        lambda: fetch_attendance(client, year_id=year_id, sem_id=sem_id),
    )


class TodayStatusComponentItem(BaseModel):
    key: str
    register_url: str


class TodayStatusRequest(BaseModel):
    date: str = ""
    components: list[TodayStatusComponentItem] = Field(default_factory=list, max_length=60)


@app.post("/api/attendance/today-status")
async def api_attendance_today_status(
    request: Request,
    response: Response,
    body: TodayStatusRequest,
):
    client = KLERPClient(request, response)
    target_date = body.date.strip() or ist_today().isoformat()
    statuses = await fetch_today_attendance_status(
        client,
        [{"key": c.key, "register_url": c.register_url} for c in body.components],
        target_date,
    )
    return {
        "date": target_date,
        "checked_at": ist_now().isoformat(timespec="seconds"),
        "statuses": statuses,
    }


@app.get("/api/crt/attendance")
async def api_crt_attendance(
    request: Request,
    response: Response,
    known_count: int | None = Query(default=None, ge=0),
    crt_path: str = Query(default=""),
    refresh: bool = Query(default=False),
):
    """
    Lazy CRT -> Attendance endpoint (never called on login or bootstrap).
    Supports ?known_count=<int> for 1-request unchanged checks.
    Never exposes raw Crsattdataiid integers in the response.
    """
    client = KLERPClient(request, response)
    if not refresh and known_count is not None:
        return {
            "synced_at": _now_iso(),
            **(await fetch_crt_attendance(client, crt_path=crt_path, known_count=known_count)),
        }
    return await _saved_or_new(
        client,
        "crt:attendance",
        1800.0,
        refresh,
        lambda: fetch_crt_attendance(client, crt_path=crt_path, known_count=None),
    )


@app.get("/api/courses")
async def api_courses(
    request: Request,
    response: Response,
    year_id: str = Query(default=""),
    sem_id: str = Query(default=""),
    refresh: bool = Query(default=False),
):
    client = KLERPClient(request, response)
    return await _saved_or_new(
        client,
        f"courses:{year_id}:{sem_id}",
        600.0,
        refresh,
        lambda: fetch_courses_and_internals(client, year_id=year_id, sem_id=sem_id),
    )


@app.get("/api/courses/handout")
async def api_course_handout(
    request: Request,
    response: Response,
    url: str = Query(...),
    refresh: bool = Query(default=False),
):
    client = KLERPClient(request, response)
    return await _saved_or_new(
        client, f"handout:{url}", 86400.0, refresh, lambda: fetch_handout_content(client, url)
    )


@app.get("/api/exams")
async def api_exams(
    request: Request,
    response: Response,
    year_id: str = Query(default=""),
    sem_id: str = Query(default=""),
    refresh: bool = Query(default=False),
):
    client = KLERPClient(request, response)
    return await _saved_or_new(
        client,
        f"exams:{year_id}:{sem_id}",
        600.0,
        refresh,
        lambda: fetch_exams_bundle(client, year_id=year_id, sem_id=sem_id),
    )


def _resolve_booklet_url(b64: str, url: str) -> str:
    """The ERP address from its base64 form (either alphabet, with or without padding) or as it is."""
    if b64:
        try:
            standard = b64.strip().replace("+", "-").replace("/", "_")
            raw_url = base64.urlsafe_b64decode((standard + "=" * (-len(standard) % 4)).encode("ascii")).decode("utf-8")
        except ValueError:
            raise HTTPException(status_code=400, detail="The link to this answer script is damaged.")
    else:
        raw_url = sanitize_klerp_url(url)

    if not is_safe_booklet_url(raw_url):
        raise HTTPException(status_code=400, detail="This is not a link to the KL ERP.")
    return raw_url


def _pdf_answer(content: bytes, filename: str) -> Response:
    return Response(
        content=content,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'inline; filename="{filename}"',
            "Cache-Control": "private, max-age=600",
        },
    )


# Vercel refuses answers above 4.5 MB and scans are often larger, so long files travel in parts
PDF_PART_BYTES = 3 * 1024 * 1024
_PDF_KEEP_S = 180.0
_PDF_KEEP_BYTES = 60 * 1024 * 1024
_recent_pdfs: OrderedDict[tuple[str, str], tuple[float, bytes]] = OrderedDict()


def _keep_pdf(key: tuple[str, str], content: bytes) -> None:
    """Hold a whole file for the parts that are asked for next. Kept per student, in memory only."""
    _recent_pdfs[key] = (time.monotonic(), content)
    while _recent_pdfs and sum(len(kept) for _, kept in _recent_pdfs.values()) > _PDF_KEEP_BYTES:
        _recent_pdfs.popitem(last=False)


async def _pdf_part_answer(client: KLERPClient, raw_url: str, part: int, filename: str, missing: str) -> Response:
    """One part of a PDF on the ERP. `X-File-Size` tells the app how many parts there are."""
    start = part * PDF_PART_BYTES
    now = time.monotonic()
    for old_key in [k for k, (kept_at, _) in _recent_pdfs.items() if now - kept_at > _PDF_KEEP_S]:
        del _recent_pdfs[old_key]

    key = (client.username, raw_url)
    whole = _recent_pdfs[key][1] if key in _recent_pdfs else None
    if whole is None:
        res = await client.get(
            raw_url,
            headers={"Range": f"bytes={start}-{start + PDF_PART_BYTES - 1}", "Accept-Encoding": "identity"},
        )
        sent = re.match(r"bytes (\d+)-\d+/(\d+)", res.headers.get("content-range", ""))
        if res.status_code == 206 and sent and int(sent[1]) == start:
            if part == 0 and not res.content.startswith(b"%PDF"):
                raise page_error(missing)
            answer = _pdf_answer(res.content, filename)
            answer.headers["X-File-Size"] = sent[2]
            return answer
        if res.status_code != 200 or not res.content.startswith(b"%PDF"):
            raise page_error(missing)
        whole = res.content
        if len(whole) > PDF_PART_BYTES:
            _keep_pdf(key, whole)

    if start >= len(whole):
        raise HTTPException(status_code=404, detail="This file has no such part.")
    answer = _pdf_answer(whole[start : start + PDF_PART_BYTES], filename)
    answer.headers["X-File-Size"] = str(len(whole))
    return answer


@app.get("/api/exams/booklet")
async def api_exams_booklet(
    request: Request,
    response: Response,
    url: str = Query(default="", description="Address of the answer script page on the ERP"),
    b64: str = Query(default="", description="The same address in base64, so no character is lost"),
):
    """The marks and remarks for each question of one answer script, and where its scan is."""
    raw_url = _resolve_booklet_url(b64, url)
    response.headers["Cache-Control"] = "private, no-store"
    client = KLERPClient(request, response)
    data = parse_booklet_page(await get_page(client, raw_url))
    pdf_url = data["pdf_url"]
    data["pdf_proxy_url"] = ""
    if pdf_url and is_safe_booklet_url(pdf_url):
        pdf_b64 = base64.urlsafe_b64encode(pdf_url.encode("utf-8")).decode("ascii").rstrip("=")
        data["pdf_proxy_url"] = f"/api/exams/booklet/pdf?b64={pdf_b64}"
    return data


@app.get("/api/exams/booklet/pdf")
async def api_exams_booklet_pdf(
    request: Request,
    response: Response,
    url: str = Query(default=""),
    b64: str = Query(default=""),
    part: int = Query(default=0, ge=0, le=200),
):
    """One part of the scan of an answer script."""
    raw_url = _resolve_booklet_url(b64, url)
    client = KLERPClient(request, response)
    return await _pdf_part_answer(
        client,
        raw_url,
        part,
        "answer_script.pdf",
        "The ERP did not return the scan of this answer script. Try again in a moment.",
    )


@app.get("/api/exams/qp/options")
async def api_exams_qp_options(
    request: Request,
    response: Response,
    refresh: bool = Query(default=False),
):
    """The years, semesters and exam types that have question papers."""
    client = KLERPClient(request, response)
    return await _saved_or_new(client, "qp_options", 3600.0, refresh, lambda: fetch_qp_options(client))


@app.get("/api/exams/qp/courses")
async def api_exams_qp_courses(
    request: Request,
    response: Response,
    year_id: str = Query(...),
    sem_id: str = Query(...),
    exam_type: str = Query(default="1"),
    refresh: bool = Query(default=False),
):
    """The student's courses in the chosen term."""
    client = KLERPClient(request, response)

    async def _load() -> dict[str, Any]:
        return {"courses": await fetch_qp_courses(client, year_id=year_id, sem_id=sem_id, exam_type=exam_type)}

    return await _saved_or_new(client, f"qp_courses:{year_id}:{sem_id}:{exam_type}", 1800.0, refresh, _load)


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
    """The question papers of one course."""
    client = KLERPClient(request, response)
    return await _saved_or_new(
        client,
        f"qp_list:{year_id}:{sem_id}:{course_id}:{exam_type}",
        1800.0,
        refresh,
        lambda: fetch_qp_components(
            client, year_id=year_id, sem_id=sem_id, course_id=course_id, exam_type=exam_type
        ),
    )


@app.get("/api/exams/qp/paper")
async def api_exams_qp_paper(
    request: Request,
    response: Response,
    url: str = Query(..., description="Address of the question paper on the ERP"),
):
    """One question paper as a list of questions, or the address of its PDF."""
    raw_url = sanitize_klerp_url(url)
    if not is_safe_booklet_url(raw_url):
        raise HTTPException(status_code=400, detail="This is not a link to the KL ERP.")

    client = KLERPClient(request, response)
    res = await client.get(raw_url)
    if res.status_code != 200:
        raise page_error("The ERP did not return this question paper. Try again in a moment.")
    if res.content.startswith(b"%PDF"):
        return {"questions": [], "pdf_url": f"/api/exams/qp/asset?url={quote(raw_url, safe='')}"}
    return parse_qp_paper_html(res.text)


@app.get("/api/exams/qp/asset")
async def api_exams_qp_asset(
    request: Request,
    response: Response,
    url: str = Query(..., description="Address of a picture or PDF on the ERP"),
    part: int | None = Query(default=None, ge=0, le=200, description="Which part of a PDF, for papers"),
):
    """A diagram inside a question paper, or a paper that is a PDF."""
    raw_url = sanitize_klerp_url(url)
    if not is_safe_booklet_url(raw_url):
        raise HTTPException(status_code=400, detail="This is not a link to the KL ERP.")

    client = KLERPClient(request, response)
    if part is not None:
        return await _pdf_part_answer(
            client,
            raw_url,
            part,
            "question_paper.pdf",
            "The ERP did not return this question paper. Try again in a moment.",
        )
    res = await client.get(raw_url)
    if res.status_code != 200:
        raise page_error("The ERP did not return this picture. Try again in a moment.")
    if res.content.startswith(b"%PDF"):
        return _pdf_answer(res.content, "question_paper.pdf")
    kind = res.headers.get("content-type", "").split(";")[0].strip().lower()
    if not kind.startswith("image/") or kind == "image/svg+xml":
        # A web page or a drawing with scripts would run as part of this app
        raise HTTPException(status_code=404, detail="There is no picture at this address.")
    return Response(content=res.content, media_type=kind, headers={"Cache-Control": "private, max-age=3600"})


@app.get("/api/fees")
async def api_fees(
    request: Request,
    response: Response,
    refresh: bool = Query(default=False),
):
    client = KLERPClient(request, response)
    return await _saved_or_new(client, "fees", 600.0, refresh, lambda: fetch_fees_overview(client))


@app.get("/api/fees/catalog")
async def api_fees_catalog(
    request: Request,
    response: Response,
    refresh: bool = Query(default=False),
):
    client = KLERPClient(request, response)
    return await _saved_or_new(client, "fees:catalog", 86400.0, refresh, lambda: fetch_global_fee_catalog(client))


@app.get("/api/profile")
async def api_profile(
    request: Request,
    response: Response,
    refresh: bool = Query(default=False),
):
    client = KLERPClient(request, response)
    return await _saved_or_new(client, "profile", 3600.0, refresh, lambda: fetch_full_profile(client))


@app.get("/api/timetable")
async def api_timetable(
    request: Request,
    response: Response,
    year_id: str = Query(default=""),
    sem_id: str = Query(default=""),
    refresh: bool = Query(default=False),
):
    client = KLERPClient(request, response)
    # The day is part of the name, because the answer says which classes are today
    return await _saved_or_new(
        client,
        f"timetable:{ist_today().isoformat()}:{year_id}:{sem_id}",
        3600.0,
        refresh,
        lambda: fetch_timetable(client, year_id=year_id, sem_id=sem_id),
    )


@app.get("/api/cgpa")
async def api_cgpa(
    request: Request,
    response: Response,
    refresh: bool = Query(default=False),
):
    client = KLERPClient(request, response)
    return await _saved_or_new(client, "cgpa", 3600.0, refresh, lambda: fetch_cgpa(client))


class CgpaMarksItem(BaseModel):
    detail_url: str | None = None


class CgpaMarksRequest(BaseModel):
    items: list[CgpaMarksItem] = Field(max_length=120)


@app.post("/api/cgpa/marks")
async def api_cgpa_marks(
    payload: CgpaMarksRequest,
    request: Request,
    response: Response,
):
    """
    The internal, external and total marks of the given courses, in the order they were asked for.
    None means that the ERP did not return the marks of that course.
    """
    client = KLERPClient(request, response)
    slots = asyncio.Semaphore(8)

    async def _marks(item: CgpaMarksItem) -> dict[str, Any] | None:
        url = sanitize_klerp_url(item.detail_url or "")
        if not is_safe_booklet_url(url):
            return None
        async with slots:
            html = await load_page(client, url)
        return parse_consolidate_info(html) if html is not None else None

    return {"synced_at": _now_iso(), "marks": await asyncio.gather(*[_marks(item) for item in payload.items])}


@app.get("/api/counselling")
async def api_counselling(
    request: Request,
    response: Response,
    refresh: bool = Query(default=False),
):
    client = KLERPClient(request, response)
    return await _saved_or_new(client, "counselling", 1800.0, refresh, lambda: fetch_counselling(client))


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
    return await _saved_or_new(
        client,
        f"hallticket:{year_id}:{sem_id}:{regularity}",
        900.0,
        refresh,
        lambda: fetch_hallticket(client, year_id=year_id, sem_id=sem_id, regularity=regularity),
    )


@app.get("/api/hallticket/file")
async def api_hallticket_file(
    request: Request,
    response: Response,
    year_id: str = Query(...),
    sem_id: str = Query(...),
    regularity: str = Query(default="Regular"),
):
    """The hall ticket as a PDF."""
    client = KLERPClient(request, response)
    pdf = await fetch_hallticket_file(client, year_id, sem_id, regularity)
    if pdf is None:
        raise HTTPException(status_code=404, detail="The ERP has no hall ticket to download for this term.")
    return _pdf_answer(pdf, "hall_ticket.pdf")


@app.get("/api/library")
async def api_library(
    request: Request,
    response: Response,
    refresh: bool = Query(default=False),
):
    client = KLERPClient(request, response)
    return await _saved_or_new(client, "library", 1800.0, refresh, lambda: fetch_library_and_nodue(client))


class FeedbackSubmitRequest(BaseModel):
    submit_token: str
    answers: dict[str, str] = Field(default_factory=dict)


@app.get("/api/feedback/pending")
async def api_feedback_pending(
    request: Request,
    response: Response,
    refresh: bool = Query(default=False),
):
    client = KLERPClient(request, response)
    return await _saved_or_new(
        client,
        "feedback:pending",
        900.0,
        refresh,
        lambda: fetch_pending_feedback(client),
    )


@app.get("/api/feedback/form")
async def api_feedback_form(
    request: Request,
    response: Response,
    token: str = Query(..., min_length=1),
):
    response.headers["Cache-Control"] = "private, no-store"
    client = KLERPClient(request, response)
    return await fetch_feedback_form(client, token)


@app.post("/api/feedback/submit")
async def api_feedback_submit(
    body: FeedbackSubmitRequest,
    request: Request,
    response: Response,
):
    if not verify_same_origin(request):
        raise HTTPException(status_code=403, detail="Cross-origin feedback submission blocked.")
    response.headers["Cache-Control"] = "private, no-store"
    client = KLERPClient(request, response)
    result = await submit_feedback_form(client, body.submit_token, body.answers)
    delete_cached(f"{client.username}:feedback:pending")
    return result
