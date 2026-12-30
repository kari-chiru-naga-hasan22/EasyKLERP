from __future__ import annotations

import logging
import re
from typing import Any

from fastapi import HTTPException

from api.clock import ist_today
from api.term_detector import resolve_term_ids

from . import (
    COURSE_NAMES,
    FALLBACK_ACADEMIC_YEARS,
    FALLBACK_SEMESTERS,
    clean_text,
    extract_csrf,
    extract_select_options,
    get_page,
    make_soup,
    parse_course_names,
)
from .courses import fetch_handout_list

logger = logging.getLogger(__name__)

TIMETABLE_URL = "index.php?r=timetables%2Funiversitymasteracademictimetableview%2Findividualstudenttimetableget"


def extract_course_code(slot_text: str) -> str:
    """Extract normalized uppercase course code stripped of whitespace and LTPS suffixes."""
    raw = clean_text(slot_text).upper()
    if not raw:
        return ""
    # Remove parenthetical component/room hints like "(L)", "(P)", "(LAB)"
    head = raw.split("-")[0].strip()
    head = re.sub(r"\(\s*[A-Z0-9]+\s*\)", "", head).strip()
    # Match leading alphanumeric course code (e.g., 24EC3112, 24SC2006, 24CS03EF)
    m = re.match(r"^([A-Z0-9]{4,14})\b", head)
    if m:
        return m.group(1)
    return re.sub(r"\s+", "", head)


_SECTION_TOKEN_RE = re.compile(
    r"(?:^|[\s\-/])S\s*[-–]?\s*(\d{1,3}[A-Z]?)\b(?:\s*\(\s*([A-Z]{1,3})\s*\))?",
    re.IGNORECASE,
)
_ASSOC_TOKEN_RE = re.compile(r"^(MA|MB|MC|MD|A|B|C|D|E|F)$", re.IGNORECASE)


def extract_slot_section(slot_text: str) -> str:
    """
    Extract normalized section string (e.g. 'S-51', 'S-52', 'S-51A') from a KL ERP
    timetable cell. Returns '' cleanly when no section token is present.
    """
    txt = clean_text(slot_text).upper()
    if not txt:
        return ""
    # Split off leading course code so codes containing 'S' (like 24SDEC06) never false-match
    parts = [p.strip() for p in re.split(r"[-–]", txt) if p.strip()]
    if len(parts) >= 2:
        for i, p in enumerate(parts[1:], start=1):
            # Case: "...-S-52-..." -> parts[i] == "S", parts[i+1] == "52" or "52A"
            if p == "S" and i + 1 < len(parts):
                nxt = re.match(r"^(\d{1,3}[A-Z]?)(?:\s*\(.*\))?$", parts[i + 1])
                if nxt:
                    return f"S-{nxt.group(1)}"
            # Case: "...-S52-..." -> compact section token
            m_compact = re.match(r"^S(\d{1,3}[A-Z]?)(?:\s*\(.*\))?$", p)
            if m_compact:
                return f"S-{m_compact.group(1)}"
    # Fallback regex strictly after the course code
    tail = txt.split("-", 1)[1] if "-" in txt else ""
    if tail:
        m = _SECTION_TOKEN_RE.search(tail)
        if m:
            return f"S-{m.group(1)}"
    return ""


def extract_slot_assoc_section(slot_text: str) -> str:
    """Extract optional associative section token (e.g. 'MA', 'B') if present after main section."""
    txt = clean_text(slot_text).upper()
    if not txt:
        return ""
    # Parenthetical form e.g. S-51 (MA)
    paren = re.search(r"S\s*[-–]?\s*\d{1,3}[A-Z]?\s*\(\s*([A-Z]{1,3})\s*\)", txt)
    if paren and _ASSOC_TOKEN_RE.match(paren.group(1)):
        return paren.group(1)
    parts = [p.strip() for p in re.split(r"[-–]", txt) if p.strip()]
    for i in range(1, len(parts)):
        is_sec_split = parts[i] == "S" and i + 1 < len(parts) and re.match(r"^\d{1,3}[A-Z]?$", parts[i + 1])
        is_sec_compact = bool(re.match(r"^S\d{1,3}[A-Z]?$", parts[i]))
        if is_sec_split and i + 2 < len(parts) and _ASSOC_TOKEN_RE.match(parts[i + 2]):
            return parts[i + 2]
        if is_sec_compact and i + 1 < len(parts) and _ASSOC_TOKEN_RE.match(parts[i + 1]):
            return parts[i + 1]
    return ""


def extract_slot_ltps(slot_text: str) -> str:
    """Extract L, T, P, S component tag from timetable slot text."""
    txt = clean_text(slot_text).upper()
    if not txt:
        return "L"

    # 1. Check explicit parenthetical tags like "(L)", "(P)", "(T)", "(S)"
    paren = re.search(r"\(\s*([LTPS])\s*\)", txt)
    if paren:
        return paren.group(1)

    # 2. Check hyphen-separated parts (e.g. "24EC3112-L-S-52-MA-R204", "24EC3112 - P - S-52-B")
    parts = [p.strip() for p in txt.split("-")]
    for p in parts[1:]:
        if p in ("L", "LEC", "LECTURE", "THEORY"):
            return "L"
        if p in ("P", "LAB", "PRACTICAL", "PRAC"):
            return "P"
        if p in ("T", "TUT", "TUTORIAL"):
            return "T"
        if p in ("S", "SKILL", "SKILLING"):
            return "S"
        if len(p) >= 2 and p[0] in ("L", "P", "T", "S") and p[1:].isdigit():
            return p[0]

    # 3. Check keyword or standalone token after course code
    if re.search(r"\b(LAB|PRACTICAL|PRAC)\b", txt) or re.search(r"(?:^|[\s\-/])P(?:$|[\s\-/])", txt):
        return "P"
    if re.search(r"\b(TUTORIAL|TUT)\b", txt) or re.search(r"(?:^|[\s\-/])T(?:$|[\s\-/])", txt):
        return "T"
    if re.search(r"\b(SKILL|SKILLING)\b", txt) or re.search(r"(?:^|[\s\-/])S(?:$|[\s\-/])", txt):
        return "S"
    if re.search(r"\b(LEC|LECTURE|THEORY)\b", txt) or re.search(r"(?:^|[\s\-/])L(?:$|[\s\-/])", txt):
        return "L"

    return "L"


KL_PERIOD_TIMES: dict[int, tuple[str, str]] = {
    1: ("07:10", "08:00"),
    2: ("08:00", "08:50"),
    3: ("09:20", "10:10"),
    4: ("10:10", "11:00"),
    5: ("11:10", "12:00"),
    6: ("12:00", "12:50"),
    7: ("13:00", "13:50"),
    8: ("13:50", "14:40"),
    9: ("14:40", "15:30"),
    10: ("15:50", "16:40"),
    11: ("16:40", "17:30"),
}

PERIOD_SESSION_GROUPS: dict[int, int] = {
    1: 1, 2: 1,
    3: 2, 4: 2,
    5: 3, 6: 3,
    7: 4, 8: 4, 9: 4,
    10: 5, 11: 5,
}

MAX_PERIOD = 11


def can_merge_periods(
    period_end_a: int,
    period_start_b: int,
    lunch_period: int | None = None,
) -> bool:
    """Only merge contiguous periods inside the same continuous session (never across breaks or lunch)."""
    if period_end_a + 1 != period_start_b:
        return False
    if lunch_period is not None and (period_end_a == lunch_period or period_start_b == lunch_period):
        return False
    group_a = PERIOD_SESSION_GROUPS.get(period_end_a)
    group_b = PERIOD_SESSION_GROUPS.get(period_start_b)
    return group_a is not None and group_a == group_b


def detect_lunch_period(weekly: dict[str, list[dict[str, Any]]]) -> int | None:
    """Detect empty midday lunch period across Mon–Sat (tie-breaker: P6 -> P7 -> P5)."""
    occupied: set[int] = set()
    min_p = MAX_PERIOD + 1
    max_p = 0
    for day in DAY_ORDER:
        for s in weekly.get(day) or []:
            start = int(s.get("period_start") or 0)
            end = int(s.get("period_end") or start)
            if start < 1 or start > MAX_PERIOD:
                continue
            end = min(MAX_PERIOD, max(start, end))
            min_p = min(min_p, start)
            max_p = max(max_p, end)
            for p in range(start, end + 1):
                occupied.add(p)
    if not occupied:
        return None
    for candidate in (6, 7, 5):
        if candidate not in occupied and min_p < candidate < max_p:
            return candidate
    return None

DAY_ORDER = ["MON", "TUE", "WED", "THU", "FRI", "SAT"]


def parse_timetable_html(html: str) -> dict[str, Any]:
    soup = make_soup(html)
    weekly: dict[str, list[dict[str, Any]]] = {d: [] for d in DAY_ORDER}

    for table in soup.find_all("table"):
        text = clean_text(table.get_text()).upper()
        if "MON" not in text or "TUE" not in text:
            continue

        for tr in table.find_all("tr"):
            cells = tr.find_all(["th", "td"])
            if len(cells) < 2:
                continue
            day_label = clean_text(cells[0].get_text()).upper()[:3]
            if day_label not in weekly:
                continue

            raw_slots: list[dict[str, Any]] = []
            p_idx = 1
            for td in cells[1:]:
                colspan_raw = td.get("colspan")
                try:
                    span = max(1, int(colspan_raw)) if colspan_raw else 1
                except (TypeError, ValueError):
                    span = 1

                period_start = p_idx
                period_end = p_idx + span - 1
                p_idx += span

                # Strictly bounded to canonical P1–P11 (07:10–17:30)
                if period_start > MAX_PERIOD:
                    continue
                if period_end > MAX_PERIOD:
                    period_end = MAX_PERIOD
                    span = period_end - period_start + 1

                slot_text = clean_text(td.get_text(" ", strip=True))
                if not slot_text or slot_text.upper() in ("-", "—", "FREE", "BREAK", "LUNCH"):
                    continue

                # The ERP shows only period numbers. Times stay empty for periods without a known time.
                known = period_start in KL_PERIOD_TIMES and period_end in KL_PERIOD_TIMES
                start_t = KL_PERIOD_TIMES[period_start][0] if known else ""
                end_t = KL_PERIOD_TIMES[period_end][1] if known else ""
                parts = slot_text.split("-")
                course_code = extract_course_code(slot_text)
                room = parts[-1].strip() if len(parts) >= 3 else ""
                course_title = COURSE_NAMES.get(course_code, "")
                ltps = extract_slot_ltps(slot_text)
                section = extract_slot_section(slot_text)
                assoc_section = extract_slot_assoc_section(slot_text)
                raw_slots.append(
                    {
                        "period_start": period_start,
                        "period_end": period_end,
                        "periods": span,
                        "start_time": start_t,
                        "end_time": end_t,
                        "course_code": course_code,
                        "course_name": course_title,
                        "label": slot_text,
                        "room": room,
                        "ltps": ltps,
                        "section": section,
                        "assoc_section": assoc_section,
                    }
                )

            # Merge consecutive identical slots only within the same continuous session (never across breaks)
            merged: list[dict[str, Any]] = []
            for slot in raw_slots:
                if (
                    merged
                    and merged[-1]["course_code"] == slot["course_code"]
                    and merged[-1]["ltps"] == slot["ltps"]
                    and merged[-1]["label"] == slot["label"]
                    and can_merge_periods(merged[-1]["period_end"], slot["period_start"])
                ):
                    merged[-1]["period_end"] = slot["period_end"]
                    merged[-1]["end_time"] = slot["end_time"]
                    merged[-1]["periods"] = merged[-1]["period_end"] - merged[-1]["period_start"] + 1
                else:
                    slot["periods"] = slot["period_end"] - slot["period_start"] + 1
                    merged.append(slot)
            # A day can take more than one row
            weekly[day_label] = sorted([*weekly[day_label], *merged], key=lambda s: s["period_start"])
        break

    today_key = [*DAY_ORDER, "SUN"][ist_today().weekday()]
    return {
        "weekly": weekly,
        "today_day": today_key,
        "today": weekly.get(today_key, []),
    }


async def _add_course_names(client, html: str, year_id: str, sem_id: str, parsed: dict[str, Any]) -> None:
    """The timetable shows only course codes. Their names are on the list of registered courses."""
    unnamed = [slot for slots in parsed["weekly"].values() for slot in slots if not slot["course_name"]]
    if not unnamed:
        return
    try:
        names = parse_course_names(await fetch_handout_list(client, extract_csrf(html), year_id, sem_id))
    except HTTPException:
        raise
    except Exception as exc:
        logger.warning("Could not load the course names for the timetable: %r", exc)
        names = {}
    for slot in unnamed:
        slot["course_name"] = names.get(slot["course_code"]) or slot["course_code"]


async def fetch_timetable(
    client,
    year_id: str = "",
    sem_id: str = "",
) -> dict[str, Any]:
    if not year_id or not sem_id:
        form_html = await get_page(client, TIMETABLE_URL)
        year_id, sem_id = resolve_term_ids(
            extract_select_options(form_html, ["academicyear"]) or FALLBACK_ACADEMIC_YEARS,
            extract_select_options(form_html, ["semesterid", "semester"]) or FALLBACK_SEMESTERS,
            year_id,
            sem_id,
            uni_id=getattr(client, "username", ""),
        )

    html = await get_page(
        client,
        f"{TIMETABLE_URL}"
        f"&UniversityMasterAcademicTimetableView%5Bacademicyear%5D={year_id}"
        f"&UniversityMasterAcademicTimetableView%5Bsemesterid%5D={sem_id}",
    )
    parsed = parse_timetable_html(html)
    if not any(parsed["weekly"].values()):
        # Some versions of this page only answer to its form
        posted = await client.post(
            TIMETABLE_URL,
            data={
                "_csrf": extract_csrf(html),
                "DynamicModel[academicyear]": year_id,
                "DynamicModel[semesterid]": sem_id,
            },
        )
        parsed = parse_timetable_html(posted.text)

    await _add_course_names(client, html, year_id, sem_id, parsed)
    parsed["term"] = {"year_id": year_id, "sem_id": sem_id}
    return parsed
