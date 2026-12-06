from __future__ import annotations

import calendar
import re
from datetime import date, datetime, timedelta, timezone
from typing import Any

from . import clean_text

IST = timezone(timedelta(hours=5, minutes=30))


def _parse_dmy_or_ymd(raw: str) -> date | None:
    """Parse DD-MM-YYYY, DD/MM/YYYY, or YYYY-MM-DD, clamping invalid day-of-month (e.g. 31-09-2026)."""
    text = clean_text(raw)
    if not text:
        return None
    # Take first date token if comma-separated
    first = text.split(",")[0].strip()
    m_dmy = re.match(r"^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$", first)
    if m_dmy:
        d, m, y = int(m_dmy.group(1)), int(m_dmy.group(2)), int(m_dmy.group(3))
        if 1 <= m <= 12 and 2000 <= y <= 2100:
            max_day = calendar.monthrange(y, m)[1]
            return date(y, m, min(max(1, d), max_day))
    m_ymd = re.match(r"^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$", first)
    if m_ymd:
        y, m, d = int(m_ymd.group(1)), int(m_ymd.group(2)), int(m_ymd.group(3))
        if 1 <= m <= 12 and 2000 <= y <= 2100:
            max_day = calendar.monthrange(y, m)[1]
            return date(y, m, min(max(1, d), max_day))
    return None


def parse_academic_year_span(year_label: str, ref_date: date | None = None) -> tuple[int, int]:
    """Extract (start_year, end_year) from '2026-2027' or infer dynamically from ref_date."""
    m = re.search(r"(\d{4})\s*[-/]\s*(\d{2,4})", year_label or "")
    if m:
        y1 = int(m.group(1))
        y2_raw = int(m.group(2))
        y2 = y2_raw if y2_raw >= 100 else (y1 // 100) * 100 + y2_raw
        return y1, y2
    today = ref_date or datetime.now(IST).date()
    if today.month >= 6:
        return today.year, today.year + 1
    return today.year - 1, today.year


def generate_fixed_indian_holidays(start_year: int, end_year: int) -> list[dict[str, Any]]:
    """Dynamically instantiate recurring fixed Indian national/public holidays for any academic year."""
    fixed_defs = [
        ("indep", 8, 15, "Independence Day"),
        ("gandhi", 10, 2, "Mahatma Gandhi Jayanti"),
        ("xmas", 12, 25, "Christmas"),
        ("ny", 1, 1, "New Year Day"),
        ("rep", 1, 26, "Republic Day"),
    ]
    holidays: list[dict[str, Any]] = []
    seen: set[str] = set()
    for yr in range(start_year, end_year + 1):
        for slug, month, day, name in fixed_defs:
            # Odd/Even academic year runs ~Jun start_year -> ~May end_year
            if yr == start_year and month < 6:
                continue
            if yr == end_year and month > 6:
                continue
            iso = f"{yr:04d}-{month:02d}-{day:02d}"
            if iso not in seen:
                seen.add(iso)
                holidays.append({
                    "id": f"h_{slug}_{yr}",
                    "name": name,
                    "date": iso,
                    "enabled": True,
                })
    holidays.sort(key=lambda h: h["date"])
    return holidays


def derive_semester_boundaries(
    year_label: str,
    sem_label: str,
    end_sem_exam_date: str | None = None,
    earliest_attendance_date: str | None = None,
    ref_date: date | None = None,
) -> dict[str, Any]:
    """
    Zero-maintenance semester boundary calculator for any past/current/future year & term.
    """
    y1, y2 = parse_academic_year_span(year_label, ref_date=ref_date)
    sem_l = (sem_label or "").lower()

    is_summer = "summer" in sem_l
    is_even = "even" in sem_l
    teaching_weeks = 6 if is_summer else 16

    start_d = _parse_dmy_or_ymd(earliest_attendance_date or "")
    if not start_d:
        if is_summer:
            start_d = date(y2, 5, 15)
        elif is_even:
            start_d = date(y1, 12, 20)
        else:
            start_d = date(y1, 7, 15)

    end_exam_d = _parse_dmy_or_ymd(end_sem_exam_date or "")
    if end_exam_d and end_exam_d > start_d:
        last_working_d = end_exam_d - timedelta(days=3)
    else:
        last_working_d = start_d + timedelta(weeks=teaching_weeks)
        end_exam_d = last_working_d + timedelta(days=4)

    return {
        "academic_year": f"{y1}-{y2}",
        "semester_label": sem_label or ("Summer Term" if is_summer else "Even Sem" if is_even else "Odd Sem"),
        "semester_start": start_d.isoformat(),
        "last_working_day": last_working_d.isoformat(),
        "end_sem_exam_date": end_exam_d.isoformat(),
        "teaching_weeks": teaching_weeks,
        "holidays": generate_fixed_indian_holidays(y1, y2),
    }
