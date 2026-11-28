from __future__ import annotations

import math
from typing import Any, Literal

from bs4 import BeautifulSoup

from . import (
    COURSE_NAMES,
    FALLBACK_ACADEMIC_YEARS,
    FALLBACK_SEMESTERS,
    KLERP_BASE_URL,
    clean_text,
    extract_csrf,
    extract_select_options,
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

    current_ceil = math.ceil((weighted_att / weighted_con) * 100)

    if current_ceil >= target_pct:
        skippable = 0
        while skippable < 500:
            next_den = weighted_con + (skippable + 1) * component_weight
            if math.ceil((weighted_att / next_den) * 100) >= target_pct:
                skippable += 1
            else:
                break
        return {"skippable": skippable, "recover": 0}

    recover = 0
    while recover < 500:
        recover += 1
        next_num = weighted_att + recover * component_weight
        next_den = weighted_con + recover * component_weight
        if math.ceil((next_num / next_den) * 100) >= target_pct:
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
    ceil_pct = math.ceil((weighted_att / weighted_con) * 100) if weighted_con > 0 else 0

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
        "status": "safe" if ceil_pct >= 85 else ("warn" if ceil_pct >= 75 else "danger"),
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
    soup = BeautifulSoup(html, "html.parser")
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
            section = clean_text(tds[4].get_text())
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
    form_res = await client.get(ATTENDANCE_FORM_URL)
    form_html = form_res.text
    csrf = extract_csrf(form_html)

    year_options = extract_select_options(form_html, ["academicyear", "year"])
    sem_options = extract_select_options(form_html, ["semesterid", "semester"])

    if not year_options:
        year_options = list(FALLBACK_ACADEMIC_YEARS)
    if not sem_options:
        sem_options = list(FALLBACK_SEMESTERS)

    # 2. Resolve target term
    target_year = str(year_id).strip()
    if not target_year:
        for opt in year_options:
            if "2026" in opt["label"]:
                target_year = opt["id"]
                break
        if not target_year:
            target_year = "29"

    target_sem = str(sem_id).strip()
    if not target_sem:
        for opt in sem_options:
            if "odd" in opt["label"].lower():
                target_sem = opt["id"]
                break
        if not target_sem:
            target_sem = "1"

    payload = {
        "_csrf": csrf,
        "DynamicModel[academicyear]": target_year,
        "DynamicModel[semesterid]": target_sem,
    }
    headers = {
        "X-CSRF-Token": csrf,
        "X-Requested-With": "XMLHttpRequest",
        "Referer": f"{KLERP_BASE_URL}/{ATTENDANCE_FORM_URL}",
    }
    post_res = await client.post(ATTENDANCE_POST_URL, data=payload, headers=headers)
    parsed = parse_attendance_table(post_res.text)

    # Always ensure valid dropdown options are attached
    parsed["options"] = {
        "academic_years": year_options,
        "semesters": sem_options,
    }
    return parsed


async def fetch_attendance_register_detail(client, register_url: str) -> dict[str, Any]:
    res = await client.get(register_url)
    soup = BeautifulSoup(res.text, "html.parser")
    entries: list[dict[str, str]] = []
    for table in soup.find_all("table"):
        tbody = table.find("tbody") or table
        for tr in tbody.find_all("tr"):
            tds = tr.find_all("td")
            if len(tds) >= 3:
                entries.append(
                    {
                        "date": clean_text(tds[0].get_text()),
                        "period": clean_text(tds[1].get_text()),
                        "status": clean_text(tds[-1].get_text()),
                    }
                )
    return {"entries": entries}
