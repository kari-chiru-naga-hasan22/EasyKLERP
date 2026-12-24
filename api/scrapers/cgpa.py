from __future__ import annotations

import asyncio
import re
from collections import defaultdict
from typing import Any

from fastapi import HTTPException

from api.term_detector import detect_current_academic_term, start_year

from . import (
    clean_text,
    extract_csrf,
    extract_select_options,
    fetch_paginated_grid,
    get_page,
    make_soup,
    parse_generic_table,
    safe_float,
)
from .courses import HANDOUTS_URL, fetch_handout_list

CGPA_URL = "index.php?r=studentinfo%2Fstudentendexamresult%2Fsearchgetmycgpa"

_MONTH_MAP = {
    "jan": 1, "january": 1,
    "feb": 2, "february": 2,
    "mar": 3, "march": 3,
    "apr": 4, "april": 4,
    "may": 5,
    "jun": 6, "june": 6,
    "jul": 7, "july": 7,
    "aug": 8, "august": 8,
    "sep": 9, "sept": 9, "september": 9,
    "oct": 10, "october": 10,
    "nov": 11, "november": 11,
    "dec": 12, "december": 12,
}


def _normalize_academic_year(raw_ay: str) -> tuple[str, int]:
    """Normalize '2024-2025' or '2024-25' -> ('2024-2025', 2024)."""
    text = clean_text(raw_ay)
    m = re.search(r"(20\d{2})\s*[-/]\s*(20\d{2}|\d{2})", text)
    if m:
        y1 = int(m.group(1))
        y2_raw = m.group(2)
        y2 = int(y2_raw) if len(y2_raw) == 4 else (y1 // 100) * 100 + int(y2_raw)
        if y2 < y1:
            y2 = y1 + 1
        return f"{y1}-{y2}", y1
    m_single = re.search(r"\b(20\d{2})\b", text)
    if m_single:
        y1 = int(m_single.group(1))
        return f"{y1}-{y1 + 1}", y1
    return "", 0


def _classify_sem_type(raw_sem: str) -> tuple[str, int, str]:
    """Return (sem_type, rank, display_suffix)."""
    low = clean_text(raw_sem).lower()
    if "odd" in low:
        return "Odd", 1, "Odd Sem"
    if "even" in low:
        return "Even", 2, "Even Sem"
    if "summer" in low:
        return "Summer", 3, "Summer Term"
    return "Other", 9, clean_text(raw_sem) or "Term"


def normalize_term_info(
    academic_year: str = "",
    sem_label: str = "",
    exam_month_year: str = "",
    raw_term: str = "",
) -> dict[str, Any]:
    """Deterministically normalize KLERP term metadata without hardcoding years."""
    ay_norm, start_year = _normalize_academic_year(academic_year)
    if ay_norm and start_year > 0:
        sem_type, rank, suffix = _classify_sem_type(sem_label or raw_term)
        return {
            "term_label": f"{ay_norm} {suffix}".strip(),
            "academic_year": ay_norm,
            "sem_type": sem_type,
            "term_sort_key": start_year * 10 + rank,
        }

    # Try Exam Month & Year (e.g., DEC-2024, MAY-2025, JUL-2025, 2024-12)
    emy = clean_text(exam_month_year)
    if emy:
        month_num = 0
        year_num = 0
        m_name = re.search(r"([A-Za-z]{3,9})\s*[-/\s,]*\s*(20\d{2})", emy)
        if m_name:
            month_num = _MONTH_MAP.get(m_name.group(1).lower(), 0)
            year_num = int(m_name.group(2))
        else:
            m_iso = re.search(r"(20\d{2})\s*[-/]\s*(\d{1,2})", emy)
            if m_iso:
                year_num = int(m_iso.group(1))
                month_num = int(m_iso.group(2))
            else:
                m_dmy = re.search(r"\b(\d{1,2})\s*[-/]\s*(20\d{2})\b", emy)
                if m_dmy:
                    month_num = int(m_dmy.group(1))
                    year_num = int(m_dmy.group(2))

        if year_num >= 2000 and 1 <= month_num <= 12:
            raw_low = clean_text(raw_term).lower()
            if "summer" in raw_low or month_num in (6, 7, 8):
                sy = year_num - 1
                return {
                    "term_label": f"{sy}-{year_num} Summer Term",
                    "academic_year": f"{sy}-{year_num}",
                    "sem_type": "Summer",
                    "term_sort_key": sy * 10 + 3,
                }
            if month_num in (10, 11, 12):
                return {
                    "term_label": f"{year_num}-{year_num + 1} Odd Sem",
                    "academic_year": f"{year_num}-{year_num + 1}",
                    "sem_type": "Odd",
                    "term_sort_key": year_num * 10 + 1,
                }
            if month_num == 1:
                sy = year_num - 1
                return {
                    "term_label": f"{sy}-{year_num} Odd Sem",
                    "academic_year": f"{sy}-{year_num}",
                    "sem_type": "Odd",
                    "term_sort_key": sy * 10 + 1,
                }
            if month_num in (3, 4, 5):
                sy = year_num - 1
                return {
                    "term_label": f"{sy}-{year_num} Even Sem",
                    "academic_year": f"{sy}-{year_num}",
                    "sem_type": "Even",
                    "term_sort_key": sy * 10 + 2,
                }

    return {
        "term_label": "Other / Unmapped",
        "academic_year": "",
        "sem_type": "Other",
        "term_sort_key": 0,
    }


# The totals that the ERP prints above the results
_CREDIT_LABELS = {
    "registered_credits": "Registered Credits",
    "total_credits": "Result Declared Credits",
    "obtained_credits": "Obtained Credits",
    "awaiting_credits": "Result Awaiting Credits",
}


def _official_totals(page_text: str) -> dict[str, Any]:
    """The credit totals and the courses without a result, as far as the page states them."""
    totals: dict[str, Any] = {}
    for key, label in _CREDIT_LABELS.items():
        m = re.search(rf"{label}\s*:\s*(\d+(?:\.\d+)?)", page_text, re.IGNORECASE)
        if m:
            totals[key] = float(m.group(1))
    m = re.search(r"Result Not Yet Declared\s*:\s*([A-Z0-9]+(?:\s*,\s*[A-Z0-9]+)*)", page_text)
    if m:
        totals["awaiting_courses"] = [code.strip() for code in m.group(1).split(",")]
    return totals


_GRADE_POINTS = {"O": 10, "A+": 9, "A": 8, "B+": 7, "B": 6, "C": 5, "P": 4}
_ZERO_POINT_GRADES = {"F", "AB", "DT"}


def _has_published_grade(course: dict[str, Any]) -> bool:
    """False while a result is still awaited (blank, "NA", "I", "W"...)."""
    grade = clean_text(course.get("grade") or "").upper()
    return course["grade_points"] > 0 or grade in _ZERO_POINT_GRADES


def _latest_attempts(courses: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """One row per course: the latest pass, or the latest attempt when never passed."""
    best: dict[str, dict[str, Any]] = {}
    for course in sorted(courses, key=lambda c: c["term_sort_key"]):
        if course["credits"] <= 0 or not _has_published_grade(course):
            continue
        code = clean_text(course["course_code"]).upper()
        existing = best.get(code)
        if existing is None or course["grade_points"] > 0 or existing["grade_points"] == 0:
            best[code] = course
    return list(best.values())


def _weighted_average(courses: list[dict[str, Any]]) -> tuple[float, float]:
    """(average, credits) over the courses that have a result."""
    graded = [c for c in courses if _has_published_grade(c)]
    credits = sum(c["credits"] for c in graded)
    points = sum(c["credits"] * c["grade_points"] for c in graded)
    return (round(points / credits, 2) if credits > 0 else 0.0), credits


def parse_cgpa_pages(
    pages: list[str],
    course_term_map: dict[str, list[dict[str, Any]]] | None = None,
) -> dict[str, Any]:
    overall_cgpa = 0.0
    official: dict[str, Any] = {}
    courses: list[dict[str, Any]] = []
    consumed_idx: dict[str, int] = defaultdict(int)

    for html in pages:
        soup = make_soup(html)
        page_text = clean_text(soup.get_text(" "))
        official = official or _official_totals(page_text)
        if overall_cgpa == 0.0 and "cgpa" in page_text.lower():
            m = re.search(r"CGPA\s*[:\-]\s*(\d+(?:\.\d+)?)", page_text, re.IGNORECASE)
            if m:
                overall_cgpa = float(m.group(1))

        for table in soup.find_all("table"):
            _, rows = parse_generic_table(table)
            for row in rows:
                code = (
                    row.get("Course Code")
                    or row.get("Coursecode")
                    or row.get("col_1")
                    or row.get("col_3")
                    or ""
                )
                if not code or len(code) < 4 or code.lower() in ("course code", "coursecode"):
                    continue
                credits = safe_float(
                    row.get("Credits")
                    or row.get("Credit")
                    or row.get("col_7")
                    or row.get("col_4")
                    or 0
                )
                grade_pts = safe_float(
                    row.get("Grade Point")
                    or row.get("GP")
                    or row.get("col_6")
                    or 0
                )
                grade = (
                    row.get("Grade")
                    or row.get("col_5")
                    or ""
                )
                if grade_pts <= 0:
                    grade_pts = float(_GRADE_POINTS.get(clean_text(grade).upper(), 0))
                raw_ay = row.get("Reg Academic Year") or row.get("Academic Year") or row.get("Acad Year") or ""
                raw_sem = row.get("Reg Sem") or row.get("Semester") or row.get("Sem") or ""
                raw_emy = (
                    row.get("Exam Month & Year")
                    or row.get("Month-Year")
                    or row.get("Month & Year")
                    or row.get("Exam Date")
                    or row.get("Result Date")
                    or ""
                )
                raw_term = row.get("Term") or ""

                # Path A: Direct CGPA table parsing
                term_info = normalize_term_info(
                    academic_year=raw_ay,
                    sem_label=raw_sem,
                    exam_month_year=raw_emy,
                    raw_term=raw_term,
                )

                # Path B: Cross-reference registration map if Path A had no year/date
                if term_info["term_sort_key"] == 0 and course_term_map:
                    norm_code = clean_text(code).upper()
                    matches = course_term_map.get(norm_code)
                    if matches:
                        idx = consumed_idx[norm_code]
                        chosen = matches[idx] if idx < len(matches) else matches[-1]
                        consumed_idx[norm_code] = idx + 1
                        term_info = dict(chosen)

                detail_url = (
                    row.get("col_11_href")
                    or next(
                        (
                            v
                            for k, v in row.items()
                            if k.endswith("_href") and "studentendexamresult%2Fview" in v
                        ),
                        None,
                    )
                )
                courses.append(
                    {
                        "course_code": code,
                        "course_name": (
                            row.get("Course Name")
                            or row.get("Course Desc")
                            or row.get("Course Title")
                            or row.get("col_2")
                            or row.get("col_4")
                            or code
                        ),
                        "term": term_info["term_label"],
                        "term_label": term_info["term_label"],
                        "academic_year": term_info["academic_year"],
                        "sem_type": term_info["sem_type"],
                        "term_sort_key": term_info["term_sort_key"],
                        "credits": credits,
                        "grade": grade,
                        "grade_points": grade_pts,
                        "detail_url": detail_url,
                    }
                )

    # Group by term_label and sort chronologically by term_sort_key
    by_term: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for c in courses:
        by_term[c["term_label"]].append(c)

    ordered_terms = sorted(
        by_term.items(),
        key=lambda kv: (kv[1][0]["term_sort_key"], kv[0]),
    )

    trend: list[dict[str, Any]] = []
    semester_summaries: list[dict[str, Any]] = []
    seen_so_far: list[dict[str, Any]] = []
    for term_label, items in ordered_terms:
        sgpa, t_credits = _weighted_average(items)
        if t_credits <= 0:
            continue  # Results for this term are not out yet
        seen_so_far.extend(items)
        cgpa, _ = _weighted_average(_latest_attempts(seen_so_far))
        first = items[0]
        trend.append(
            {
                "term": term_label,
                "credits": round(t_credits, 1),
                "sgpa": sgpa,
                "cgpa": cgpa,
            }
        )
        semester_summaries.append(
            {
                "term_label": term_label,
                "academic_year": first["academic_year"],
                "sem_type": first["sem_type"],
                "term_sort_key": first["term_sort_key"],
                "course_count": len(items),
                "credits": round(t_credits, 1),
                "sgpa": sgpa,
            }
        )

    if overall_cgpa == 0.0 and trend:
        overall_cgpa = trend[-1]["cgpa"]

    declared = _latest_attempts(courses)
    declared_codes = {clean_text(c["course_code"]).upper() for c in declared}
    awaiting = {
        clean_text(c["course_code"]).upper(): c["credits"]
        for c in courses
        if not _has_published_grade(c) and clean_text(c["course_code"]).upper() not in declared_codes
    }

    declared_credits = round(sum(c["credits"] for c in declared), 1)
    awaiting_credits = round(sum(awaiting.values()), 1)
    return {
        "overall_cgpa": overall_cgpa,
        "registered_credits": round(declared_credits + awaiting_credits, 1),
        "total_credits": declared_credits,
        "obtained_credits": round(sum(c["credits"] for c in declared if c["grade_points"] > 0), 1),
        "awaiting_credits": awaiting_credits,
        "awaiting_courses": list(awaiting),
        **official,
        "trend": trend,
        "semester_summaries": semester_summaries,
        "courses": courses,
    }


def _extract_registered_codes(html: str) -> list[str]:
    soup = make_soup(html)
    codes: list[str] = []
    for table in soup.find_all("table"):
        _, rows = parse_generic_table(table)
        for row in rows:
            code = (
                row.get("Course Code")
                or row.get("Coursecode")
                or row.get("col_1")
                or row.get("col_2")
                or ""
            )
            code = clean_text(code).upper()
            if code and len(code) >= 4 and "course" not in code.lower():
                codes.append(code)
    return codes


async def _build_registration_term_map(client) -> dict[str, list[dict[str, Any]]]:
    """Path B: find the term of each course in the registration lists of the student's years."""
    html = await get_page(client, HANDOUTS_URL)
    csrf = extract_csrf(html)
    this_year = start_year(detect_current_academic_term()["academic_year"])
    admitted = getattr(client, "username", "")[:2]
    first_year = 2000 + int(admitted) if admitted.isdigit() else this_year - 6
    years = [
        y for y in extract_select_options(html, ["academicyear"]) if first_year <= start_year(y["label"]) <= this_year
    ]

    sem = asyncio.Semaphore(6)
    course_term_map: dict[str, list[dict[str, Any]]] = defaultdict(list)

    async def _fetch_pair(ay: dict[str, str], s: dict[str, str]) -> None:
        term_info = normalize_term_info(academic_year=ay["label"], sem_label=s["label"])
        if term_info["term_sort_key"] == 0:
            return
        async with sem:
            try:
                listed = await fetch_handout_list(client, csrf, ay["id"], s["id"])
            except HTTPException:
                raise
            except Exception:
                return
        for code in _extract_registered_codes(listed):
            course_term_map[code].append(term_info)

    semesters = extract_select_options(html, ["semester"])
    await asyncio.gather(*[_fetch_pair(ay, s) for ay in years for s in semesters])

    for entries in course_term_map.values():
        entries.sort(key=lambda e: e["term_sort_key"])
    return course_term_map


async def fetch_cgpa(client) -> dict[str, Any]:
    pages = await fetch_paginated_grid(client, await get_page(client, CGPA_URL), max_pages=12)
    parsed = parse_cgpa_pages(pages)
    if any(c["term_sort_key"] == 0 for c in parsed["courses"]):
        course_term_map = await _build_registration_term_map(client)
        if course_term_map:
            parsed = parse_cgpa_pages(pages, course_term_map=course_term_map)
    return {**parsed, "partial": not pages.complete}
