from __future__ import annotations

import asyncio
from datetime import datetime, timezone

from fastapi import FastAPI, Query, Request, Response
from fastapi.middleware.cors import CORSMiddleware

from api.auth import KLERPClient, router as auth_router
from api.scrapers.attendance import fetch_attendance, fetch_attendance_register_detail
from api.scrapers.cgpa import fetch_cgpa
from api.scrapers.counselling import fetch_counselling
from api.scrapers.courses import fetch_courses_and_internals, fetch_handout_content
from api.scrapers.exams import fetch_exams_bundle
from api.scrapers.fees import fetch_fees_overview, fetch_global_fee_catalog
from api.scrapers.hallticket import fetch_hallticket
from api.scrapers.profile import fetch_full_profile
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
async def bootstrap(request: Request, response: Response):
    """
    1. Fetch Profile (get Admission Date) & Attendance page options concurrently.
    2. Auto-detect current Academic Year, Semester, and Study Year.
    3. Match against scraped KLERP dropdown IDs and fetch current Attendance + Timetable.
    """
    client = KLERPClient(request, response)
    profile_data, initial_att = await asyncio.gather(
        fetch_full_profile(client),
        fetch_attendance(client),
    )

    adm_date = parse_admission_date(profile_data["summary"].get("admission_date"))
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

    return {
        "synced_at": _now_iso(),
        "relogged": client.relogged,
        "profile_summary": profile_data["summary"],
        "defaults": defaults,
        "options": initial_att["options"],
        "attendance": attendance,
        "timetable": timetable,
    }


@app.get("/api/attendance")
async def api_attendance(
    request: Request,
    response: Response,
    year_id: str = Query(default=""),
    sem_id: str = Query(default=""),
):
    client = KLERPClient(request, response)
    data = await fetch_attendance(client, year_id=year_id, sem_id=sem_id)
    return {"synced_at": _now_iso(), "relogged": client.relogged, **data}


@app.get("/api/attendance/register")
async def api_attendance_register(
    request: Request,
    response: Response,
    url: str = Query(...),
):
    client = KLERPClient(request, response)
    data = await fetch_attendance_register_detail(client, url)
    return {"synced_at": _now_iso(), **data}


@app.get("/api/courses")
async def api_courses(
    request: Request,
    response: Response,
    year_id: str = Query(default=""),
    sem_id: str = Query(default=""),
):
    client = KLERPClient(request, response)
    try:
        data = await fetch_courses_and_internals(client, year_id=year_id, sem_id=sem_id)
        return {"synced_at": _now_iso(), "relogged": client.relogged, **data}
    finally:
        await client.close()


@app.get("/api/courses/handout")
async def api_course_handout(
    request: Request,
    response: Response,
    url: str = Query(...),
):
    client = KLERPClient(request, response)
    try:
        data = await fetch_handout_content(client, url)
        return {"synced_at": _now_iso(), **data}
    finally:
        await client.close()


@app.get("/api/exams")
async def api_exams(
    request: Request,
    response: Response,
    year_id: str = Query(default=""),
    sem_id: str = Query(default=""),
):
    client = KLERPClient(request, response)
    data = await fetch_exams_bundle(client, year_id=year_id, sem_id=sem_id)
    return {"synced_at": _now_iso(), "relogged": client.relogged, **data}


@app.get("/api/fees")
async def api_fees(request: Request, response: Response):
    client = KLERPClient(request, response)
    data = await fetch_fees_overview(client)
    return {"synced_at": _now_iso(), "relogged": client.relogged, **data}


@app.get("/api/fees/catalog")
async def api_fees_catalog(request: Request, response: Response):
    client = KLERPClient(request, response)
    data = await fetch_global_fee_catalog(client)
    return {"synced_at": _now_iso(), "relogged": client.relogged, **data}


@app.get("/api/profile")
async def api_profile(request: Request, response: Response):
    client = KLERPClient(request, response)
    try:
        data = await fetch_full_profile(client)
        return {"synced_at": _now_iso(), "relogged": client.relogged, **data}
    finally:
        await client.close()


@app.get("/api/timetable")
async def api_timetable(
    request: Request,
    response: Response,
    year_id: str = Query(default=""),
    sem_id: str = Query(default=""),
):
    client = KLERPClient(request, response)
    data = await fetch_timetable(client, year_id=year_id, sem_id=sem_id)
    return {"synced_at": _now_iso(), "relogged": client.relogged, **data}


@app.get("/api/cgpa")
async def api_cgpa(request: Request, response: Response):
    client = KLERPClient(request, response)
    data = await fetch_cgpa(client)
    return {"synced_at": _now_iso(), "relogged": client.relogged, **data}


@app.get("/api/counselling")
async def api_counselling(request: Request, response: Response):
    client = KLERPClient(request, response)
    data = await fetch_counselling(client)
    return {"synced_at": _now_iso(), "relogged": client.relogged, **data}


@app.get("/api/hallticket")
async def api_hallticket(
    request: Request,
    response: Response,
    year_id: str = Query(default=""),
    sem_id: str = Query(default=""),
    regularity: str = Query(default="Regular"),
):
    client = KLERPClient(request, response)
    data = await fetch_hallticket(client, year_id=year_id, sem_id=sem_id, regularity=regularity)
    return {"synced_at": _now_iso(), "relogged": client.relogged, **data}
