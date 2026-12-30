from __future__ import annotations

import asyncio
import re
from typing import Any, Literal, Optional
from urllib.parse import urlparse

from api.auth import page_error
from api.term_detector import resolve_term_ids

from api.faculty_map import hydrate_attendance_faculty_names, parse_attendance_section
from .crt import detect_crt_menu
from . import (
    COURSE_NAMES,
    FALLBACK_ACADEMIC_YEARS,
    FALLBACK_SEMESTERS,
    clean_text,
    extract_csrf,
    extract_select_options,
    get_page,
    load_page,
    make_soup,
    post_search_form,
    safe_int,
)

ATTENDANCE_FORM_URL = "index.php?r=studentattendance%2Fstudentdailyattendance%2Fsearchgetinput"
ATTENDANCE_POST_URL = "index.php?r=studentattendance%2Fstudentdailyattendance%2Fcourselist"

LTPS_WEIGHTS: dict[str, int] = {
    "L": 100,
    "T": 100,
    "P": 50,
    "S": 25,
}

TcbrMode = Literal["official", "all_tcbr", "raw"]


def get_component_weight(ltps: str) -> int:
    key = (ltps or "L").strip().upper()[:1]
    return LTPS_WEIGHTS.get(key, 100)


def percent_rounded_up(part: int, whole: int) -> int:
    """
    The ERP rounds every percentage up. Whole numbers only: with decimals 55 of 100 becomes
    55.00000000000001, which would round up to 56.
    """
    return -(-100 * part // whole) if whole > 0 else 0


def attendance_status(percentage: int, conducted: int) -> str:
    if conducted <= 0:
        return "none"  # No class counted yet, so there is no percentage to judge
    if percentage >= 85:
        return "safe"
    return "warn" if percentage >= 75 else "danger"


def effective_conducted_for_mode(
    conducted: int,
    tcbr: int,
    fr_date: str,
    mode: TcbrMode,
) -> int:
    fr = (fr_date or "N").strip().upper()
    if mode == "official":
        eff = conducted - (tcbr if fr == "Y" else 0)
    elif mode == "all_tcbr":
        eff = conducted - tcbr
    else:
        eff = conducted
    return max(0, eff)


def calculate_bunk_and_recovery(
    weighted_att: int,
    weighted_con: int,
    component_weight: int,
    target_pct: int = 85,
) -> dict[str, int]:
    """
    Exact portal-parity bunk & recovery math using KL's ceiling rule:
    - skippable: largest k >= 0 where ceil(100 * N / (D + k * w)) >= target_pct
    - recover:   smallest k >= 0 where ceil(100 * (N + k * w) / (D + k * w)) >= target_pct
    """
    if weighted_con <= 0 or component_weight <= 0:
        return {"skippable": 0, "recover": 0}

    if percent_rounded_up(weighted_att, weighted_con) >= target_pct:
        skippable = 0
        while skippable < 500:
            next_den = weighted_con + (skippable + 1) * component_weight
            if percent_rounded_up(weighted_att, next_den) >= target_pct:
                skippable += 1
            else:
                break
        return {"skippable": skippable, "recover": 0}

    recover = 0
    while recover < 500:
        recover += 1
        next_num = weighted_att + recover * component_weight
        next_den = weighted_con + recover * component_weight
        if percent_rounded_up(next_num, next_den) >= target_pct:
            break
    return {"skippable": 0, "recover": recover}


def calculate_subject_mode_metrics(
    components: list[dict[str, Any]],
    mode: TcbrMode,
) -> dict[str, Any]:
    weighted_att = 0
    weighted_con = 0
    total_conducted = 0
    total_attended = 0
    total_absent = 0
    total_tcbr = 0
    present_types: list[str] = []

    for comp in components:
        ltps = comp["ltps"]
        w = get_component_weight(ltps)
        att = int(comp["attended"])
        con = int(comp["conducted"])
        tcbr = int(comp["tcbr"])
        eff_con = effective_conducted_for_mode(con, tcbr, comp.get("fr_date", "N"), mode)

        weighted_att += att * w
        weighted_con += eff_con * w
        total_conducted += eff_con
        total_attended += att
        total_absent += int(comp.get("absent", 0))
        total_tcbr += tcbr
        if ltps not in present_types:
            present_types.append(ltps)

    raw_pct = round((weighted_att / weighted_con) * 100, 2) if weighted_con > 0 else 0.0
    ceil_pct = percent_rounded_up(weighted_att, weighted_con)

    bunk_85: dict[str, dict[str, int]] = {}
    bunk_75: dict[str, dict[str, int]] = {}
    for ltps in present_types:
        w = get_component_weight(ltps)
        bunk_85[ltps] = calculate_bunk_and_recovery(weighted_att, weighted_con, w, target_pct=85)
        bunk_75[ltps] = calculate_bunk_and_recovery(weighted_att, weighted_con, w, target_pct=75)

    return {
        "weighted_attended": weighted_att,
        "weighted_conducted": weighted_con,
        "effective_conducted": total_conducted,
        "attended": total_attended,
        "absent": total_absent,
        "tcbr": total_tcbr,
        "raw_percentage": raw_pct,
        "percentage": ceil_pct,
        "status": attendance_status(ceil_pct, weighted_con),
        "bunk_85": bunk_85,
        "bunk_75": bunk_75,
    }


def parse_attendance_table(html: str) -> dict[str, Any]:
    """
    Parse Student Portal courselist table:
    [#, Coursecode, Coursedesc, Ltps, Section, Year, Semester,
     Fr Date (7), Total Conducted (8), Total Attended (9), Total Absent (10),
     Tcbr (11), Percentage (12), Register Link (13)]
    """
    soup = make_soup(html)
    year_options = extract_select_options(html, ["academicyear", "year"])
    sem_options = extract_select_options(html, ["semesterid", "semester"])

    rows_raw: list[dict[str, Any]] = []
    for table in soup.find_all("table"):
        thead_text = clean_text(table.get_text()).lower()
        if "coursecode" not in thead_text and "total conducted" not in thead_text:
            continue

        tbody = table.find("tbody") or table
        for tr in tbody.find_all("tr"):
            tds = tr.find_all("td")
            if len(tds) < 13:
                continue
            code = clean_text(tds[1].get_text())
            if not code or code.lower() == "coursecode":
                continue

            name = clean_text(tds[2].get_text())
            if (not name or name == code) and code in COURSE_NAMES:
                name = COURSE_NAMES[code]
            ltps = clean_text(tds[3].get_text()).upper()[:1] or "L"
            section_raw = clean_text(tds[4].get_text())
            section, main_section, assoc_section = parse_attendance_section(section_raw)
            year_label = clean_text(tds[5].get_text())
            sem_label = clean_text(tds[6].get_text())
            fr_date = clean_text(tds[7].get_text()).upper() or "N"
            conducted = safe_int(tds[8].get_text())
            attended = safe_int(tds[9].get_text())
            absent = safe_int(tds[10].get_text())
            tcbr = safe_int(tds[11].get_text())
            portal_pct = safe_int(tds[12].get_text())

            reg_link = ""
            if len(tds) > 13:
                a = tds[13].find("a", href=True)
                if a:
                    reg_link = a["href"].strip()

            rows_raw.append(
                {
                    "course_code": code,
                    "course_name": name,
                    "ltps": ltps,
                    "weight": get_component_weight(ltps),
                    "section": section,
                    "main_section": main_section,
                    "assoc_section": assoc_section,
                    "academic_year": year_label,
                    "semester": sem_label,
                    "fr_date": fr_date,
                    "conducted": conducted,
                    "attended": attended,
                    "absent": absent,
                    "tcbr": tcbr,
                    "portal_component_pct": portal_pct,
                    "register_url": reg_link,
                }
            )
        if rows_raw:
            break

    # Group by course_code preserving order
    grouped: dict[str, dict[str, Any]] = {}
    for row in rows_raw:
        code = row["course_code"]
        if code not in grouped:
            grouped[code] = {
                "course_code": code,
                "course_name": row["course_name"],
                "academic_year": row["academic_year"],
                "semester": row["semester"],
                "components": [],
            }
        grouped[code]["components"].append(row)

    subjects: list[dict[str, Any]] = []
    for subj in grouped.values():
        comps = subj["components"]
        subj["modes"] = {
            "official": calculate_subject_mode_metrics(comps, "official"),
            "all_tcbr": calculate_subject_mode_metrics(comps, "all_tcbr"),
            "raw": calculate_subject_mode_metrics(comps, "raw"),
        }
        subjects.append(subj)

    return {
        "subjects": subjects,
        "options": {
            "academic_years": year_options,
            "semesters": sem_options,
        },
    }


async def fetch_attendance(
    client,
    year_id: str = "",
    sem_id: str = "",
) -> dict[str, Any]:
    # 1. Fetch form to get live dropdown options & CSRF token
    form_html = await get_page(client, ATTENDANCE_FORM_URL)
    csrf = extract_csrf(form_html)

    year_options = extract_select_options(form_html, ["academicyear", "year"])
    sem_options = extract_select_options(form_html, ["semesterid", "semester"])

    if not year_options:
        year_options = list(FALLBACK_ACADEMIC_YEARS)
    if not sem_options:
        sem_options = list(FALLBACK_SEMESTERS)

    # 2. Without a term in the request, load the one that is running now
    target_year, target_sem = resolve_term_ids(
        year_options, sem_options, year_id, sem_id, uni_id=getattr(client, "username", "")
    )

    post_res = await post_search_form(
        client,
        ATTENDANCE_POST_URL,
        ATTENDANCE_FORM_URL,
        csrf,
        {"academicyear": target_year, "semesterid": target_sem},
    )
    if "coursecode" not in post_res.text.lower():
        # A term without courses still has the table with its headings, so this is not "no classes"
        raise page_error("The ERP did not return your attendance. Try again in a moment.")
    parsed = parse_attendance_table(post_res.text)

    # Always ensure valid dropdown options are attached
    has_crt_menu, crt_path = detect_crt_menu(form_html)
    if not has_crt_menu:
        has_crt_menu, crt_path = detect_crt_menu(post_res.text)
    parsed["options"] = {
        "academic_years": year_options,
        "semesters": sem_options,
    }
    parsed["term"] = {"year_id": target_year, "sem_id": target_sem}
    parsed["has_crt_menu"] = has_crt_menu
    if has_crt_menu and crt_path:
        parsed["crt_attendance_path"] = crt_path
    await hydrate_attendance_faculty_names(parsed)
    return parsed


_REGISTER_HEADER_RE = re.compile(
    r"(\d{1,2})[/\-](\d{1,2})[/\-](\d{2,4})\s+H\s*(\d{1,2})",
    re.IGNORECASE,
)


def parse_course_register_html(html: str) -> list[dict[str, Any]]:
    """
    Parse KLERP 'Course Attendance register' modal HTML where columns are formatted
    like '08/08/26 H 10' and body cells contain 'P', 'A', '-', 'OD', etc.
    Returns [{ "date": "YYYY-MM-DD", "hour": int, "status": str }, ...].
    """
    soup = make_soup(html)
    entries: list[dict[str, Any]] = []

    for table in soup.find_all("table"):
        headers: list[str] = []
        thead = table.find("thead")
        if thead:
            tr = thead.find("tr")
            if tr:
                headers = [clean_text(c.get_text()) for c in tr.find_all(["th", "td"])]
        if not headers:
            first_tr = table.find("tr")
            if first_tr:
                headers = [clean_text(c.get_text()) for c in first_tr.find_all(["th", "td"])]

        col_meta: dict[int, tuple[str, int]] = {}
        for idx, h in enumerate(headers):
            m = _REGISTER_HEADER_RE.search(h)
            if m:
                day = int(m.group(1))
                month = int(m.group(2))
                yr_raw = int(m.group(3))
                year = 2000 + yr_raw if yr_raw < 100 else yr_raw
                hour = int(m.group(4))
                iso_date = f"{year:04d}-{month:02d}-{day:02d}"
                col_meta[idx] = (iso_date, hour)

        if not col_meta:
            continue

        tbody = table.find("tbody") or table
        rows = tbody.find_all("tr")
        for tr in rows:
            if tr.find("th") and not tr.find("td"):
                continue
            tds = tr.find_all("td")
            if not tds:
                continue
            for idx, (iso_date, hour) in col_meta.items():
                if idx < len(tds):
                    raw_val = clean_text(tds[idx].get_text()).upper()
                    status = raw_val if raw_val else "-"
                    entries.append({"date": iso_date, "hour": hour, "status": status})

    return entries


def _is_safe_klerp_register_url(url: str) -> bool:
    raw = (url or "").strip()
    if not raw or raw == "#":
        return False
    if raw.startswith("index.php") or raw.startswith("/index.php"):
        return True
    parsed = urlparse(raw)
    return parsed.scheme in ("http", "https") and parsed.netloc.lower() == "newerp.kluniversity.in"


async def fetch_today_attendance_status(
    client,
    components: list[dict[str, str]],
    target_date: str,
) -> dict[str, Optional[list[dict[str, Any]]]]:
    """
    Concurrently fetch only the requested Register popup URLs and return
    per-hour statuses matching `target_date` (YYYY-MM-DD).
    A course whose register did not load gets None, which is not the same as "not marked yet".
    """
    unique_urls: dict[str, list[str]] = {}
    for comp in components:
        key = (comp.get("key") or "").strip()
        url = (comp.get("register_url") or "").strip()
        if not key or not _is_safe_klerp_register_url(url):
            continue
        unique_urls.setdefault(url, []).append(key)

    statuses: dict[str, Optional[list[dict[str, Any]]]] = {
        (comp.get("key") or "").strip(): []
        for comp in components
        if (comp.get("key") or "").strip()
    }

    if not unique_urls:
        return statuses

    sem = asyncio.Semaphore(6)

    async def _fetch_one(url: str) -> tuple[str, Optional[list[dict[str, Any]]]]:
        async with sem:
            html = await load_page(client, url)
        if html is None:
            return url, None
        day_entries = [
            {"hour": e["hour"], "status": e["status"]}
            for e in parse_course_register_html(html)
            if e["date"] == target_date and e["status"] not in ("-", "")
        ]
        return url, sorted(day_entries, key=lambda e: e["hour"])

    results = await asyncio.gather(*[_fetch_one(u) for u in unique_urls])
    for url, day_entries in results:
        for key in unique_urls.get(url, []):
            statuses[key] = day_entries

    return statuses
