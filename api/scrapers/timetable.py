from __future__ import annotations

import re
from datetime import datetime
from typing import Any

from bs4 import BeautifulSoup

from . import COURSE_NAMES, clean_text, extract_csrf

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
    7: ("13:45", "14:35"),
    8: ("14:35", "15:25"),
    9: ("15:40", "16:30"),
    10: ("16:30", "17:20"),
    11: ("17:20", "18:10"),
}

DAY_ORDER = ["MON", "TUE", "WED", "THU", "FRI", "SAT"]


def parse_timetable_html(html: str) -> dict[str, Any]:
    soup = BeautifulSoup(html, "html.parser")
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

                slot_text = clean_text(td.get_text(" ", strip=True))
                if not slot_text or slot_text.upper() in ("-", "—", "FREE", "BREAK", "LUNCH"):
                    continue

                start_t = KL_PERIOD_TIMES.get(period_start, (f"P{period_start}", f"P{period_start}"))[0]
                end_t = KL_PERIOD_TIMES.get(period_end, (f"P{period_end}", f"P{period_end}"))[1]
                parts = slot_text.split("-")
                course_code = extract_course_code(slot_text)
                room = parts[-1].strip() if len(parts) >= 3 else ""
                course_title = COURSE_NAMES.get(course_code, f"Course {course_code}")
                ltps = extract_slot_ltps(slot_text)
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
                    }
                )

            # Merge consecutive identical slots
            merged: list[dict[str, Any]] = []
            for slot in raw_slots:
                if (
                    merged
                    and merged[-1]["course_code"] == slot["course_code"]
                    and merged[-1]["ltps"] == slot["ltps"]
                    and merged[-1]["label"] == slot["label"]
                    and merged[-1]["period_end"] + 1 == slot["period_start"]
                ):
                    merged[-1]["period_end"] = slot["period_end"]
                    merged[-1]["end_time"] = slot["end_time"]
                    merged[-1]["periods"] = merged[-1]["period_end"] - merged[-1]["period_start"] + 1
                else:
                    slot["periods"] = slot["period_end"] - slot["period_start"] + 1
                    merged.append(slot)
            weekly[day_label] = merged
        break

    today_key = DAY_ORDER[min(datetime.now().weekday(), 5)]
    return {
        "weekly": weekly,
        "today_day": today_key,
        "today": weekly.get(today_key, []),
    }


async def fetch_timetable(
    client,
    year_id: str = "",
    sem_id: str = "",
) -> dict[str, Any]:
    target_year = str(year_id).strip() or "29"
    target_sem = str(sem_id).strip() or "1"

    param_url = (
        f"{TIMETABLE_URL}"
        f"&UniversityMasterAcademicTimetableView%5Bacademicyear%5D={target_year}"
        f"&UniversityMasterAcademicTimetableView%5Bsemesterid%5D={target_sem}"
    )
    res = await client.get(param_url)
    html = res.text
    parsed = parse_timetable_html(html)
    if any(parsed.get("weekly", {}).values()):
        return parsed

    # Post fallback
    try:
        csrf = extract_csrf(html)
        posted = await client.post(
            TIMETABLE_URL,
            data={
                "_csrf": csrf,
                "DynamicModel[academicyear]": target_year,
                "DynamicModel[semesterid]": target_sem,
            },
        )
        if posted and posted.text:
            parsed = parse_timetable_html(posted.text)
    except Exception:
        pass

    return parsed
