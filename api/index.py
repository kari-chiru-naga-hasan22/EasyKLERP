from __future__ import annotations

import asyncio
from datetime import datetime, timezone

from fastapi import FastAPI, Query, Request, Response
from fastapi.middleware.cors import CORSMiddleware

from api.auth import KLERPClient, router as auth_router
from api.cache import get_cached, invalidate_user_cache, set_cached
from api.scrapers.attendance import fetch_attendance, fetch_attendance_register_detail
from api.scrapers.cgpa import fetch_cgpa
from api.scrapers.counselling import fetch_counselling
from api.scrapers.courses import fetch_courses_and_internals, fetch_handout_content
from api.scrapers.exams import fetch_exams_bundle
from api.scrapers.fees import fetch_fees_overview, fetch_global_fee_catalog
from api.scrapers.hallticket import fetch_hallticket
from api.scrapers.profile import fetch_full_profile, fetch_profile_summary_fast
from api.scrapers.timetable import fetch_timetable
from api.term_detector import (
    detect_current_academic_term,
    match_dropdown_options,
    parse_admission_date,
)

app = FastAPI(title="EasyKLERP API", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth_router)


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


@app.get("/api/health")
async def health():
    return {"status": "ok", "service": "EasyKLERP", "timestamp": _now_iso()}


@app.get("/api/bootstrap")
async def bootstrap(
    request: Request,
    response: Response,
    refresh: bool = Query(default=False),
):
    """
    1. Fetch Profile Summary (fast, <400ms) & Attendance page options concurrently.
    2. Auto-detect current Academic Year, Semester, and Study Year.
    3. Match against scraped KLERP dropdown IDs and fetch current Attendance + Timetable.
    Caches result for 5 minutes unless refresh=True.
    """
    client = KLERPClient(request, response)
    cache_key = f"{client.username}:bootstrap"
    if not refresh:
        cached = get_cached(cache_key, ttl=300.0)
        if cached:
            return cached

    profile_summary, initial_att = await asyncio.gather(
        fetch_profile_summary_fast(client),
        fetch_attendance(client),
    )

    adm_date = parse_admission_date(profile_summary.get("admission_date"))
    detected = detect_current_academic_term(adm_date)
    defaults = match_dropdown_options(
        initial_att["options"]["academic_years"],
        initial_att["options"]["semesters"],
        detected,
    )

    year_id = defaults["academic_year_id"] or "29"
    sem_id = defaults["semester_id"] or "1"
    defaults["academic_year_id"] = year_id
    defaults["semester_id"] = sem_id

    if initial_att.get("subjects"):
        attendance = initial_att
        timetable = await fetch_timetable(client, year_id=year_id, sem_id=sem_id)
    else:
        attendance, timetable = await asyncio.gather(
            fetch_attendance(client, year_id=year_id, sem_id=sem_id),
            fetch_timetable(client, year_id=year_id, sem_id=sem_id),
        )

    result = {
        "synced_at": _now_iso(),
        "relogged": client.relogged,
        "profile_summary": profile_summary,
        "defaults": defaults,
        "options": initial_att["options"],
        "attendance": attendance,
        "timetable": timetable,
    }
    set_cached(cache_key, result)
    return result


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


@app.get("/api/courses")
async def api_courses(
    request: Request,
    response: Response,
    year_id: str = Query(default=""),
    sem_id: str = Query(default=""),
    refresh: bool = Query(default=False),
):
    client = KLERPClient(request, response)
    cache_key = f"{client.username}:courses:{year_id}:{sem_id}"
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
    cache_key = f"{client.username}:exams:{year_id}:{sem_id}"
    if not refresh:
        cached = get_cached(cache_key, ttl=600.0)
        if cached:
            return cached

    data = await fetch_exams_bundle(client, year_id=year_id, sem_id=sem_id)
    result = {"synced_at": _now_iso(), "relogged": client.relogged, **data}
    set_cached(cache_key, result)
    return result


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
