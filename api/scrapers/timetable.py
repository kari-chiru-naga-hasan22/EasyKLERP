from __future__ import annotations

from datetime import datetime
from typing import Any

from bs4 import BeautifulSoup

from . import COURSE_NAMES, clean_text, extract_csrf

TIMETABLE_URL = "index.php?r=timetables%2Funiversitymasteracademictimetableview%2Findividualstudenttimetableget"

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
            for p_idx, td in enumerate(cells[1:], start=1):
                slot_text = clean_text(td.get_text())
                if not slot_text or slot_text in ("-", "—", "FREE"):
                    continue
                start_t, end_t = KL_PERIOD_TIMES.get(p_idx, (f"P{p_idx}", f"P{p_idx}"))
                parts = slot_text.split("-")
                course_code = parts[0].strip() if parts else slot_text
                room = parts[-1].strip() if len(parts) >= 3 else ""
                course_title = COURSE_NAMES.get(course_code, f"Course {course_code}")
                raw_slots.append(
                    {
                        "period_start": p_idx,
                        "period_end": p_idx,
                        "start_time": start_t,
                        "end_time": end_t,
                        "course_code": course_code,
                        "course_name": course_title,
                        "label": slot_text,
                        "room": room,
                    }
                )

            # Merge consecutive identical slots
            merged: list[dict[str, Any]] = []
            for slot in raw_slots:
                if (
                    merged
                    and merged[-1]["label"] == slot["label"]
                    and merged[-1]["period_end"] + 1 == slot["period_start"]
                ):
                    merged[-1]["period_end"] = slot["period_end"]
                    merged[-1]["end_time"] = slot["end_time"]
                else:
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
