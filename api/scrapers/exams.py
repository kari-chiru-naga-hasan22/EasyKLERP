from __future__ import annotations

import asyncio
import logging
import re
from datetime import datetime
from typing import Any
from urllib.parse import quote, urljoin, urlparse

from bs4 import BeautifulSoup
from fastapi import HTTPException

from api.auth import page_error

from . import (
    COURSE_NAMES,
    clean_text,
    extract_csrf,
    extract_select_options,
    fetch_paginated_grid,
    get_page,
    load_page,
    make_soup,
    parse_generic_table,
    safe_float,
    safe_int,
)

logger = logging.getLogger(__name__)

END_RESULT_URL = "index.php?r=studentinfo%2Fstudentendexamresult%2Fsemendresult"
SEATING_URL = "index.php?r=examsection%2Fexam-invigilator-student-room-allotment-info%2Fstud_my_seating_plan"
ANSWER_SCRIPTS_URL = "index.php?r=studentinfo%2Fstudentendexamresult%2Fview_my_answer_scripts"
TAKE_EXAM_URL = "index.php?r=studentinfo%2Fstudentendexamresult%2Ftakeexam"
GET_COURSES_AJAX_URL = "index.php?r=studentinfo%2Fstudentendexamresult%2Fgetcoursesjax"

ALLOWED_BOOKLET_HOSTS = {"newerp.kluniversity.in", "kluniversity.in"}


def sanitize_klerp_url(url: str) -> str:
    """
    Ensure the URL is a safe, valid ASCII URL string suitable for httpx.
    Preserves existing percent-encoding (critical for encrypted binary ID tokens),
    unescapes HTML entities like &amp;, and encodes any raw control/non-ASCII characters.
    Prevents '#' fragment truncation inside query parameters when unquoted by upstream routers.
    """
    if not url or not isinstance(url, str):
        return ""
    cleaned = url.strip(" \t\r\n").replace("&amp;", "&")
    # If unquoted '#' appears in the query string, re-encode it to %23 to avoid httpx fragment truncation
    if "?" in cleaned and "#" in cleaned:
        path_part, query_part = cleaned.split("?", 1)
        query_part = query_part.replace("#", "%23")
        cleaned = f"{path_part}?{query_part}"
    out = []
    for char in cleaned:
        code = ord(char)
        if 32 <= code < 127:
            out.append(char)
        else:
            out.append(f"%{code:02X}")
    return "".join(out)


def is_safe_booklet_url(url: str) -> bool:
    """Validate that the URL resolves strictly to trusted KLERP / KLU hosts (SSRF prevention)."""
    if not url or not isinstance(url, str):
        return False
    try:
        parsed = urlparse(url)
        # Relative paths (e.g. /index.php?...) are safe as they resolve against KLERP_BASE_URL
        if not parsed.netloc:
            return True
        return parsed.netloc.lower() in ALLOWED_BOOKLET_HOSTS
    except Exception:
        return False


def natural_sort_key(s: str) -> list[Any]:
    """Sort strings with embedded numbers naturally (e.g. 1.A, 1.B, 2.A, 10.A)."""
    return [int(text) if text.isdigit() else text.lower() for text in re.split(r"(\d+)", str(s))]


def resolve_klerp_select(soup: BeautifulSoup, select_id_or_name: str, target: str) -> str:
    """
    Robust resolver for KLERP select dropdown options.
    Matches by exact value (e.g. '19', '1'), exact label ('2025-2026', 'Odd Sem'),
    year range substring ('2025-2026'), or case-insensitive keyword ('odd', 'even').
    """
    target_str = str(target or "").strip()
    sel = soup.find("select", id=select_id_or_name) or soup.find("select", attrs={"name": select_id_or_name})
    if not sel:
        return target_str

    options: list[tuple[str, str]] = []
    for opt in sel.find_all("option"):
        val = (opt.get("value") or "").strip()
        lbl = opt.get_text().strip()
        if val:
            options.append((val, lbl))

    if not options:
        return target_str

    if not target_str:
        for opt in sel.find_all("option"):
            if opt.has_attr("selected") and opt.get("value"):
                return opt.get("value").strip()
        return options[0][0]

    # 1. Exact value match
    for val, lbl in options:
        if val == target_str:
            return val

    # 2. Exact label match (case-insensitive)
    for val, lbl in options:
        if lbl.lower() == target_str.lower():
            return val

    # 3. Year range pattern match (e.g. "2025-2026" or "2024-25")
    year_match = re.search(r"20\d\d[-–/]\d{2,4}", target_str)
    if year_match:
        target_year = year_match.group(0)[:9]
        for val, lbl in options:
            if target_year in lbl or lbl in target_year:
                return val

    # 4. Keyword / Substring match (e.g. "odd", "even", "summer")
    for val, lbl in options:
        if target_str.lower() in lbl.lower() or lbl.lower() in target_str.lower():
            return val

    return target_str


def parse_end_results_table(html: str) -> list[dict[str, Any]]:
    """
    Dedicated parser for KLERP 'semendresult' page.
    Filters out the metadata/profile table (dtls-table) and extracts only
    the course examination grades table with clean, strongly typed fields.
    """
    soup = make_soup(html)
    rows: list[dict[str, Any]] = []

    for table in soup.find_all("table"):
        headers = [clean_text(th.get_text()).lower() for th in table.find_all("th")]
        if not headers:
            first_tr = table.find("tr")
            if first_tr:
                headers = [clean_text(td.get_text()).lower() for td in first_tr.find_all(["td", "th"])]

        has_course = any("course" in h for h in headers)
        has_grade = any("grade" in h for h in headers)

        if not (has_course and has_grade):
            continue

        tbody = table.find("tbody") or table
        for tr in tbody.find_all("tr"):
            tds = tr.find_all("td")
            if not tds or len(tds) < 6:
                continue

            first_txt = clean_text(tds[0].get_text()).lower()
            if first_txt in ("#", "s.no", "sno"):
                continue

            def cell_val(idx: int) -> str:
                return clean_text(tds[idx].get_text()) if 0 <= idx < len(tds) else ""

            s_no = cell_val(0)
            uni_id = cell_val(1)
            student_name = cell_val(2)
            ay = cell_val(3)
            sem = cell_val(4)
            code = cell_val(5)
            name = cell_val(6)
            grade = cell_val(7)
            grade_point = cell_val(8)
            credits_val = cell_val(9)
            promotion = cell_val(10)

            if code in COURSE_NAMES and not name:
                name = COURSE_NAMES[code]

            detail_url = ""
            last_td = tds[-1] if tds else None
            if last_td:
                a_tag = last_td.find("a", href=True)
                if a_tag:
                    detail_url = a_tag["href"].strip()

            rows.append({
                "#": s_no,
                "Course Code": code,
                "Course Name": name,
                "Grade": grade,
                "Grade Point": grade_point,
                "Credits": credits_val,
                "Promotion": promotion,
                "Reg Academic Year": ay,
                "Reg Sem": sem,
                "University Id": uni_id,
                "Student Name": student_name,
                "course_code": code,
                "course_name": name,
                "grade": grade,
                "grade_point": grade_point,
                "credits": credits_val,
                "promotion": promotion,
                "academic_year": ay,
                "semester": sem,
                "uni_id": uni_id,
                "student_name": student_name,
                "detail_url": detail_url if detail_url else None,
            })

    return rows


def safe_mark(v: str) -> float | int | None:
    """Parse numeric marks safely, returning None for blank/NA/pass-only courses."""
    if not v:
        return None
    cleaned = clean_text(str(v)).strip()
    if cleaned.upper() in ("NA", "N/A", "-", "AB", "ABSENT", "NOT APPLICABLE", ""):
        return None
    m = re.search(r"[-+]?\d*\.?\d+", cleaned)
    if not m:
        return None
    try:
        val = float(m.group(0))
        return int(val) if val.is_integer() else val
    except ValueError:
        return None


def parse_consolidate_info(html: str) -> dict[str, Any]:
    """
    Parse KLERP's 'Consolidate Info' modal view table:
    Extracts Internal Marks, External Marks, Total Marks,
    External Theory Marks/Status, and External Labs Marks/Status.
    """
    soup = make_soup(html)
    res: dict[str, Any] = {
        "internal_marks": None,
        "external_marks": None,
        "total_marks": None,
        "external_theory_marks": None,
        "external_theory_status": "",
        "external_labs_marks": None,
        "external_labs_status": "",
    }

    table = soup.find("table", class_=lambda c: c and "detail-view" in c) or soup.find("table")
    if not table:
        return res

    for tr in table.find_all("tr"):
        th = tr.find("th")
        td = tr.find("td")
        if not th or not td:
            continue
        key = clean_text(th.get_text()).lower()
        val = clean_text(td.get_text())

        if "internal marks" in key:
            res["internal_marks"] = safe_mark(val)
        elif "external marks" in key:
            res["external_marks"] = safe_mark(val)
        elif "total marks" in key:
            res["total_marks"] = safe_mark(val)
        elif "external theory marks" in key:
            res["external_theory_marks"] = safe_mark(val)
        elif "external theory status" in key:
            res["external_theory_status"] = val
        elif "external labs marks" in key:
            res["external_labs_marks"] = safe_mark(val)
        elif "external labs status" in key:
            res["external_labs_status"] = val

    return res


def parse_semendresult_summary(html: str) -> dict[str, Any]:
    """Extract term summary badges: Registered Credits, Obtained Credits, Cumulative, SGPA."""
    res = {
        "registered_credits": None,
        "obtained_credits": None,
        "cumulative_points": None,
        "sgpa": None,
    }
    soup = make_soup(html)
    text = soup.get_text()

    reg_m = re.search(r"Registered\s*Credits\s*[:\-]?\s*(\d+(?:\.\d+)?)", text, re.IGNORECASE)
    if reg_m:
        res["registered_credits"] = safe_float(reg_m.group(1))

    obt_m = re.search(r"Obtained\s*Credits\s*[:\-]?\s*(\d+(?:\.\d+)?)", text, re.IGNORECASE)
    if obt_m:
        res["obtained_credits"] = safe_float(obt_m.group(1))

    cum_m = re.search(r"Cumulative\s*[:\-]?\s*(\d+(?:\.\d+)?)", text, re.IGNORECASE)
    if cum_m:
        res["cumulative_points"] = safe_float(cum_m.group(1))

    sgpa_m = re.search(r"SGPA\s*[:\-]?\s*(\d+(?:\.\d+)?)", text, re.IGNORECASE)
    if sgpa_m:
        res["sgpa"] = safe_float(sgpa_m.group(1))

    return res


def _collect_table_rows(html_pages: list[str]) -> list[dict[str, str]]:
    all_rows: list[dict[str, str]] = []
    for html in html_pages:
        soup = make_soup(html)
        for table in soup.find_all("table"):
            _, rows = parse_generic_table(table)
            for r in rows:
                if "COurse Name" in r:
                    if not r.get("Course Name"):
                        r["Course Name"] = r["COurse Name"]
                    del r["COurse Name"]
                code = r.get("Course Code") or r.get("Coursecode") or r.get("col_6") or ""
                if code in COURSE_NAMES and not r.get("Course Name"):
                    r["Course Name"] = COURSE_NAMES[code]
                all_rows.append(r)
    return all_rows


def _parse_seating_date_sort_key(date_str: str) -> tuple[int, int, int]:
    """Parse common KLERP exam date formats into (YYYY, MM, DD) for descending sort."""
    raw = clean_text(date_str)
    if not raw:
        return (0, 0, 0)
    # Strip trailing time/day if attached
    token = raw.split()[0] if re.match(r"^\d{1,4}[-/]\d{1,2}[-/]\d{2,4}$", raw.split()[0]) else raw
    for fmt in ("%d-%m-%Y", "%d/%m/%Y", "%Y-%m-%d", "%Y/%m/%d", "%d-%b-%Y", "%d %b %Y", "%d-%m-%y", "%d/%m/%y"):
        try:
            dt = datetime.strptime(token, fmt)
            return (dt.year, dt.month, dt.day)
        except ValueError:
            continue
    return (0, 0, 0)


def parse_seating_table(html: str) -> list[dict[str, Any]]:
    """
    Dedicated parser for KLERP Exam Seating Room GridView HTML.
    Adapts to header variations without dropping rows when optional cells are blank.
    """
    soup = make_soup(html)
    tables = soup.select("div.grid-view table") or soup.find_all("table")
    parsed: list[dict[str, Any]] = []

    for table in tables:
        headers: list[str] = []
        thead = table.find("thead")
        if thead:
            header_tr = thead.find("tr")
            if header_tr:
                headers = [clean_text(th.get_text()) for th in header_tr.find_all(["th", "td"])]
        if not headers:
            first_tr = table.find("tr")
            if first_tr and first_tr.find("th"):
                headers = [clean_text(th.get_text()) for th in first_tr.find_all("th")]

        col_map: dict[int, str] = {}
        for idx, h in enumerate(headers):
            norm = re.sub(r"[^a-z0-9]+", " ", h.lower()).strip()
            if norm in ("course code", "coursecode", "subject code", "code"):
                col_map[idx] = "course_code"
            elif norm in ("course name", "coursename", "subject name", "course title", "subject"):
                col_map[idx] = "course_name"
            elif norm in ("exam date", "date"):
                col_map[idx] = "exam_date"
            elif norm in ("exam slot", "slot", "session", "time", "timings", "exam time"):
                col_map[idx] = "slot"
            elif norm in ("exam type", "exam", "assessment", "type", "exam name"):
                col_map[idx] = "exam_type"
            elif norm in ("room no", "room", "hall", "hall no", "venue", "room number"):
                col_map[idx] = "room_no"
            elif norm in ("seat no", "seat", "bench", "bench no", "desk", "seat number"):
                col_map[idx] = "seat_no"
            elif norm in ("academic year", "acad year", "year"):
                col_map[idx] = "academic_year"
            elif norm in ("semester", "sem"):
                col_map[idx] = "semester"

        tbody = table.find("tbody") or table
        for tr in tbody.find_all("tr"):
            if tr.find("th") and not tr.find("td"):
                continue
            tds = tr.find_all("td")
            if not tds:
                continue
            if len(tds) == 1 and ("empty" in (tds[0].get("class") or []) or "no results" in clean_text(tds[0].get_text()).lower()):
                continue

            row: dict[str, Any] = {
                "course_code": "",
                "course_name": "",
                "exam_date": "",
                "slot": "",
                "exam_type": "",
                "room_no": "",
                "seat_no": "",
                "academic_year": "",
                "semester": "",
            }

            for idx, td in enumerate(tds):
                val = clean_text(td.get_text())
                if val in ("-", "--", "N/A"):
                    val = ""
                canonical = col_map.get(idx)
                if canonical and not row[canonical]:
                    row[canonical] = val
                elif idx < len(headers) and headers[idx]:
                    # Keep unmapped non-empty columns with clean header if needed
                    hdr = headers[idx]
                    if hdr.lower() not in ("#", "s.no", "sno", "sl.no", "s no"):
                        row[hdr] = val

            # Positional fallback if headers were missing or non-standard
            if not col_map and len(tds) >= 7:
                row["academic_year"] = row["academic_year"] or clean_text(tds[1].get_text())
                row["exam_date"] = row["exam_date"] or clean_text(tds[2].get_text())
                row["exam_type"] = row["exam_type"] or clean_text(tds[3].get_text())
                row["slot"] = row["slot"] or clean_text(tds[4].get_text())
                row["course_code"] = row["course_code"] or clean_text(tds[6].get_text())
                row["room_no"] = row["room_no"] or clean_text(tds[7].get_text()) if len(tds) > 7 else ""

            if row["course_code"] in COURSE_NAMES and not row["course_name"]:
                row["course_name"] = COURSE_NAMES[row["course_code"]]

            # Skip completely blank rows
            if not any(row[k] for k in ("course_code", "course_name", "exam_date", "room_no", "seat_no", "exam_type")):
                continue

            # Preserve legacy display keys for backward compatibility
            row["Course Code"] = row["course_code"]
            row["Course Name"] = row["course_name"]
            row["Exam Date"] = row["exam_date"]
            row["Exam Slot"] = row["slot"]
            row["Exam Type"] = row["exam_type"]
            row["Room No"] = row["room_no"]
            if row["seat_no"]:
                row["Seat No"] = row["seat_no"]

            parsed.append(row)

    return parsed


def _collect_seating_rows(html_pages: list[str]) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    seen: set[tuple[str, str, str, str, str]] = set()
    for html in html_pages:
        for r in parse_seating_table(html):
            dedup_key = (
                r.get("exam_date", ""),
                r.get("slot", ""),
                r.get("course_code", ""),
                r.get("room_no", ""),
                r.get("seat_no", ""),
            )
            if dedup_key in seen:
                continue
            seen.add(dedup_key)
            rows.append(r)

    rows.sort(
        key=lambda r: _parse_seating_date_sort_key(str(r.get("exam_date", ""))),
        reverse=True,
    )
    return rows


def parse_answer_scripts_table(html: str) -> list[dict[str, Any]]:
    """
    Dedicated parser for KLERP 'view_my_answer_scripts' page.
    Directly inspects table DOM cells and extracts clean, strongly typed objects
    without running parse_generic_table (avoiding raw string concatenation like 'BookletApply Revaluation'
    and duplicate 'COurse Name' / 'Course Name' keys).
    """
    soup = make_soup(html)
    rows: list[dict[str, Any]] = []

    for table in soup.find_all("table"):
        # Header column index mapping
        headers = [clean_text(th.get_text()).lower() for th in table.find_all("th")]
        if not headers:
            first_tr = table.find("tr")
            if first_tr:
                headers = [clean_text(td.get_text()).lower() for td in first_tr.find_all(["td", "th"])]

        code_idx = next((i for i, h in enumerate(headers) if "course" in h and "code" in h), 1)
        name_idx = next((i for i, h in enumerate(headers) if "course" in h and "name" in h), 2)
        ay_idx = next((i for i, h in enumerate(headers) if "academic" in h), 3)
        sem_idx = next((i for i, h in enumerate(headers) if "semester" in h), 4)
        study_year_idx = next((i for i, h in enumerate(headers) if "study" in h), 5)
        type_idx = next((i for i, h in enumerate(headers) if "type" in h), 6)
        exam_idx = next((i for i, h in enumerate(headers) if "exam" in h), 7)
        eval_idx = next((i for i, h in enumerate(headers) if "eval" in h), 8)
        booklet_idx = next((i for i, h in enumerate(headers) if "booklet" in h), 9)

        tbody = table.find("tbody") or table
        for tr in tbody.find_all("tr"):
            tds = tr.find_all("td")
            if not tds or len(tds) < 3:
                continue

            # Skip empty / no records row
            if len(tds) == 1 and "no results found" in clean_text(tds[0].get_text()).lower():
                continue

            def cell_val(idx: int, fallback_idx: int | None = None) -> str:
                if 0 <= idx < len(tds):
                    return clean_text(tds[idx].get_text())
                if fallback_idx is not None and 0 <= fallback_idx < len(tds):
                    return clean_text(tds[fallback_idx].get_text())
                return ""

            code = cell_val(code_idx, 1)
            name = cell_val(name_idx, 2)
            ay = cell_val(ay_idx, 3)
            sem = cell_val(sem_idx, 4)
            study_year = cell_val(study_year_idx, 5)
            exam_type = cell_val(type_idx, 6)
            exam = cell_val(exam_idx, 7)
            eval_no = cell_val(eval_idx, 8)

            # Fallback for course name using COURSE_NAMES registry
            if code in COURSE_NAMES and not name:
                name = COURSE_NAMES[code]

            # Inspect the booklet/action cell (or scan all cells if booklet_idx is out of range)
            action_cells = []
            if 0 <= booklet_idx < len(tds):
                action_cells.append(tds[booklet_idx])
            else:
                action_cells.append(tds[-1])

            booklet_url = ""
            revaluation_available = False
            revaluation_url = ""

            for cell in action_cells:
                # 1. Check all anchor tags
                for a in cell.find_all("a"):
                    href = (
                        a.get("href")
                        or a.get("data-url")
                        or a.get("data-href")
                        or a.get("value")
                        or ""
                    ).strip()

                    # Fallback to onclick attribute
                    if not href and a.has_attr("onclick"):
                        onclick_txt = a["onclick"]
                        match = re.search(r"""['"]([^'"]*(?:view_my_booklet|apply_for_revaluation)[^'"]*)['"]""", onclick_txt)
                        if match:
                            href = match.group(1).strip()

                    text = clean_text(a.get_text()).lower()
                    if "view_my_booklet" in href.lower() or "booklet" in text:
                        if not booklet_url and href:
                            booklet_url = href
                    elif "apply_for_revaluation" in href.lower() or "revaluation" in text:
                        revaluation_available = True
                        if href:
                            revaluation_url = href

                # 2. Check any button or input elements if no anchor found
                if not booklet_url:
                    for btn in cell.find_all(["button", "input"]):
                        onclick_txt = btn.get("onclick") or ""
                        val = btn.get("value") or ""
                        data_url = btn.get("data-url") or ""
                        target = data_url or val
                        if not target and onclick_txt:
                            match = re.search(r"""['"]([^'"]*(?:view_my_booklet)[^'"]*)['"]""", onclick_txt)
                            if match:
                                target = match.group(1).strip()
                        if target and ("view_my_booklet" in target.lower() or "booklet" in clean_text(btn.get_text()).lower()):
                            booklet_url = target

            rows.append({
                "course_code": code,
                "course_name": name,
                "academic_year": ay,
                "semester": sem,
                "study_year": study_year,
                "type": exam_type,
                "exam": exam,
                "eval_no": eval_no,
                "booklet_url": booklet_url if booklet_url else None,
                "revaluation_available": revaluation_available,
                "revaluation_url": revaluation_url if revaluation_url else None,
            })

    return rows


def _collect_answer_scripts(html_pages: list[str]) -> list[dict[str, Any]]:
    """Extract structured rows for In Sem Answer Scripts with booklet and revaluation links."""
    all_rows: list[dict[str, Any]] = []
    seen: set[tuple[str, ...]] = set()

    for html in html_pages:
        page_rows = parse_answer_scripts_table(html)
        for r in page_rows:
            # The same course can have the same exam in another term, or a script of another type
            key = tuple(
                r.get(k) or ""
                for k in ("course_code", "exam", "eval_no", "academic_year", "semester", "type", "booklet_url")
            )
            # Only deduplicate if course_code and exam are non-empty
            if key[0] and key[1]:
                if key in seen:
                    continue
                seen.add(key)
            all_rows.append(r)

    return all_rows


def parse_booklet_page(html: str) -> dict[str, Any]:
    """Parse KLERP booklet evaluation page into structured scorecard and PDF reference."""
    soup = make_soup(html)

    # Title extraction
    title = ""
    title_el = soup.find(class_=lambda c: c and "redflag" in c) or soup.find("h4") or soup.find("h3")
    if title_el:
        title = clean_text(title_el.get_text())
        title = re.sub(r":\s*-\s*", ": ", title)

    # Student name
    student_name = ""
    st_span = soup.find("span", class_="fs-5")
    if st_span:
        student_name = clean_text(st_span.get_text())
    else:
        name_match = re.search(r"Student Name\s*:\s*([^<\n]+)", html, re.IGNORECASE)
        if name_match:
            student_name = clean_text(name_match.group(1))

    # PDF endpoint in embedded JS
    pdf_url = ""
    url_match = re.search(r'var\s+url\s*=\s*["\']([^"\']+)["\']', html)
    if url_match:
        pdf_url = url_match.group(1).strip()

    # Scorecard table
    questions: list[dict[str, Any]] = []
    mark_table = soup.find("div", id="marktable")
    table = mark_table.find("table") if mark_table else soup.find("table")

    if table:
        tbody = table.find("tbody") or table
        for tr in tbody.find_all("tr"):
            tds = tr.find_all("td")
            if not tds or len(tds) < 3:
                continue

            q_no = clean_text(tds[0].get_text())
            if not q_no or "question" in q_no.lower():
                continue

            def parse_num(t: str) -> float | int:
                cleaned = re.sub(r"[^\d.-]", "", t.strip())
                if not cleaned:
                    return 0
                try:
                    val = float(cleaned)
                    return int(val) if val.is_integer() else val
                except ValueError:
                    return 0

            max_m = parse_num(tds[1].get_text())
            obt_str = clean_text(tds[2].get_text())
            remarks = clean_text(tds[3].get_text()) if len(tds) > 3 else ""
            eval_name = clean_text(tds[4].get_text()) if len(tds) > 4 else ""
            eval_uniid = clean_text(tds[5].get_text()) if len(tds) > 5 else ""

            # KLERP -2 Rule: -2, -1, AB, or empty indicates question not attempted
            if obt_str in ("-2", "-1", "AB", "ab", "") or not obt_str:
                not_attempted = True
                obtained_marks = None
            else:
                not_attempted = False
                obtained_marks = parse_num(obt_str)

            questions.append({
                "question_no": q_no,
                "max_marks": max_m,
                "obtained_marks": obtained_marks,
                "not_attempted": not_attempted,
                "remarks": remarks,
                "evaluator_name": eval_name,
                "evaluator_uniid": eval_uniid,
            })

    # Natural sorting: 1.A, 1.B, 2.A, ... 10.A
    questions.sort(key=lambda q: natural_sort_key(q["question_no"]))

    total_obtained = sum(q["obtained_marks"] for q in questions if q["obtained_marks"] is not None)
    attempted_max = sum(q["max_marks"] for q in questions if not q["not_attempted"])
    paper_max = sum(q["max_marks"] for q in questions)
    attempted_count = sum(1 for q in questions if not q["not_attempted"])
    not_attempted_count = sum(1 for q in questions if q["not_attempted"])
    remarks_count = sum(1 for q in questions if q.get("remarks") and q["remarks"].strip())

    if isinstance(total_obtained, float) and total_obtained.is_integer():
        total_obtained = int(total_obtained)
    if isinstance(attempted_max, float) and attempted_max.is_integer():
        attempted_max = int(attempted_max)
    if isinstance(paper_max, float) and paper_max.is_integer():
        paper_max = int(paper_max)

    return {
        "title": title,
        "student_name": student_name,
        "pdf_url": pdf_url,
        "questions": questions,
        "summary": {
            "total_obtained": total_obtained,
            "attempted_max": attempted_max,
            "paper_max": paper_max,
            "attempted_count": attempted_count,
            "not_attempted_count": not_attempted_count,
            "remarks_count": remarks_count,
        },
    }


_NO_SUMMARY = {
    "registered_credits": None,
    "obtained_credits": None,
    "cumulative_points": None,
    "sgpa": None,
}


def _why_no_results(html: str) -> str | None:
    """
    What the ERP says about a term without results, such as "Result Schedule not Exists", or an
    empty text when it gives no reason. None when this is not a results page, but an error page.
    """
    soup = make_soup(html)
    for heading in soup.find_all(["h3", "h4", "h5"]):
        if clean_text(heading.get_text()).lower() == "report status":
            reason = heading.find_next(class_="alert")
            return clean_text(reason.get_text()) if reason else ""
    if soup.find(id="dynamicmodel-academicyear") or re.search(r"no results found", html, re.I):
        return ""
    return None


async def _fetch_end_results(client, form_html: str, year_id: str, sem_id: str) -> dict[str, Any]:
    """Semester results of one term, each course with its internal and external marks."""
    soup = make_soup(form_html)
    target_year = resolve_klerp_select(soup, "dynamicmodel-academicyear", year_id)
    target_sem = resolve_klerp_select(soup, "dynamicmodel-semester", sem_id)

    html = form_html
    if target_year or target_sem:
        posted = await client.post(
            END_RESULT_URL,
            data={
                "_csrf": extract_csrf(form_html),
                "DynamicModel[academicyear]": target_year,
                "DynamicModel[semester]": target_sem,
            },
        )
        html = posted.text

    rows = parse_end_results_table(html)
    message = "" if rows else _why_no_results(html)
    if message is None:
        raise page_error("The ERP did not return your results. Try again in a moment.")
    sem = asyncio.Semaphore(8)

    async def _add_marks(row: dict[str, Any]) -> bool:
        url = row.get("detail_url")
        if not url or not is_safe_booklet_url(url):
            return True
        async with sem:
            detail_html = await load_page(client, url)
        if detail_html is None:
            return False
        marks = parse_consolidate_info(detail_html)
        row.update(marks)
        for column, key in (("Internal", "internal_marks"), ("External", "external_marks"), ("Total", "total_marks")):
            if marks.get(key) is not None:
                row[column] = str(marks[key])
        return True

    loaded = await asyncio.gather(*[_add_marks(row) for row in rows])
    return {
        "end_results": rows,
        "end_results_message": message,
        "end_results_summary": parse_semendresult_summary(html),
        "end_results_options": {
            "academic_years": extract_select_options(form_html, ["dynamicmodel-academicyear"]),
            "semesters": extract_select_options(form_html, ["dynamicmodel-semester"]),
            "selected_year": target_year,
            "selected_sem": target_sem,
        },
        "partial": not all(loaded),
    }


async def fetch_exams_bundle(
    client,
    year_id: str = "",
    sem_id: str = "",
) -> dict[str, Any]:
    """
    Results, seating, answer scripts and online exams. Each part stands on its own: `failed_parts`
    names the ones the ERP did not return, so the app never shows them as "nothing found".
    """

    async def _results() -> dict[str, Any]:
        return await _fetch_end_results(client, await get_page(client, END_RESULT_URL), year_id, sem_id)

    async def _grid(url: str, max_pages: int, collect) -> dict[str, Any]:
        pages = await fetch_paginated_grid(client, await get_page(client, url), max_pages=max_pages)
        return {"rows": collect(pages), "partial": not pages.complete}

    async def _online() -> dict[str, Any]:
        return {"rows": _collect_table_rows([await get_page(client, TAKE_EXAM_URL)]), "partial": False}

    parts = dict(
        zip(
            ("end_results", "seating", "answer_scripts", "online_exams"),
            await asyncio.gather(
                _results(),
                _grid(SEATING_URL, 10, _collect_seating_rows),
                _grid(ANSWER_SCRIPTS_URL, 10, _collect_answer_scripts),
                _online(),
                return_exceptions=True,
            ),
        )
    )
    errors = {name: part for name, part in parts.items() if isinstance(part, BaseException)}
    for name, exc in errors.items():
        if isinstance(exc, HTTPException) or len(errors) == len(parts):
            raise exc
        logger.error("Could not load the exam part %s: %r", name, exc)

    results = parts["end_results"]
    if isinstance(results, BaseException):
        results = {
            "end_results": [],
            "end_results_message": "",
            "end_results_summary": dict(_NO_SUMMARY),
            "end_results_options": {"academic_years": [], "semesters": [], "selected_year": "", "selected_sem": ""},
            "partial": True,
        }

    def rows_of(name: str) -> list[dict[str, Any]]:
        return [] if name in errors else parts[name]["rows"]

    return {
        **results,
        "seating": rows_of("seating"),
        "answer_scripts": rows_of("answer_scripts"),
        "online_exams": rows_of("online_exams"),
        "failed_parts": sorted(errors),
        "partial": bool(errors) or any(part.get("partial") for part in parts.values() if isinstance(part, dict)),
    }


async def fetch_qp_options(client) -> dict[str, Any]:
    """Fetch dropdown options from Take an Exam page."""
    html = await get_page(client, TAKE_EXAM_URL)
    soup = make_soup(html)

    csrf = extract_csrf(html)
    sprofile_input = soup.find(id="catid1")
    sprofile_id = sprofile_input["value"] if sprofile_input and sprofile_input.has_attr("value") else ""

    def _extract_options(select_id: str) -> list[dict[str, str]]:
        sel = soup.find("select", id=select_id)
        if not sel:
            return []
        options: list[dict[str, str]] = []
        for opt in sel.find_all("option"):
            val = (opt.get("value") or "").strip()
            lbl = clean_text(opt.get_text())
            if not val or lbl.lower().startswith("select"):
                continue
            options.append({"id": val, "label": lbl})
        return options

    return {
        "csrf": csrf,
        "sprofile_id": sprofile_id,
        "academic_years": _extract_options("subcatid-1"),
        "semesters": _extract_options("subcatid-2"),
        "exam_types": _extract_options("subcatid-3"),
    }


async def fetch_qp_courses(
    client,
    year_id: str,
    sem_id: str,
    exam_type: str = "1",
    sprofile_id: str = "",
) -> list[dict[str, Any]]:
    """Fetch enrolled courses for the given term from KLERP getcoursesjax."""
    csrf = ""
    if not sprofile_id:
        opts = await fetch_qp_options(client)
        sprofile_id = opts.get("sprofile_id", "")
        csrf = opts.get("csrf", "")

    if not csrf:
        csrf = extract_csrf(await get_page(client, TAKE_EXAM_URL))

    post_data = {
        "_csrf": csrf,
        "depdrop_parents[]": [sprofile_id, year_id, sem_id],
    }

    ajax_res = await client.post(
        GET_COURSES_AJAX_URL,
        data=post_data,
        headers={"X-Requested-With": "XMLHttpRequest"},
    )

    try:
        listed = ajax_res.json().get("output")
    except (ValueError, AttributeError):
        raise page_error("The ERP did not return the course list. Try again in a moment.")

    courses: list[dict[str, Any]] = []
    for item in listed if isinstance(listed, list) else []:
        label = clean_text(item.get("name", ""))
        code, dash, name = label.partition("-")
        courses.append(
            {
                "id": str(item.get("id", "")),
                "code": code.strip() if dash else "",
                "name": name.strip() if dash else label,
                "label": label,
            }
        )
    return courses


async def fetch_qp_components(
    client,
    year_id: str,
    sem_id: str,
    course_id: str,
    exam_type: str = "1",
    sprofile_id: str = "",
) -> dict[str, Any]:
    """Submit student takeexam search form and parse question papers list."""
    csrf = ""
    if not sprofile_id:
        opts = await fetch_qp_options(client)
        sprofile_id = opts.get("sprofile_id", "")
        csrf = opts.get("csrf", "")

    if not csrf:
        csrf = extract_csrf(await get_page(client, TAKE_EXAM_URL))

    post_data = {
        "_csrf": csrf,
        "DynamicModel[sprofileid]": sprofile_id,
        "DynamicModel[academic_year]": year_id,
        "DynamicModel[semester]": sem_id,
        "DynamicModel[examtype]": exam_type or "1",
        "DynamicModel[pcmciiid]": course_id,
    }

    # Submit search POST without following redirect automatically so we inspect 302 location
    res = await client.post(TAKE_EXAM_URL, data=post_data)
    result_html = res.text

    if res.status_code in (301, 302) and res.headers.get("location"):
        loc = res.headers["location"]
        if loc.startswith("/"):
            loc = f"https://newerp.kluniversity.in{loc}"
        res2 = await client.get(loc)
        result_html = res2.text

    soup = make_soup(result_html)
    table = soup.find("table")

    course_code = ""
    course_name = ""
    components: list[dict[str, Any]] = []

    if table:
        tbody = table.find("tbody") or table
        for tr in tbody.find_all("tr"):
            tds = tr.find_all("td")
            if not tds or len(tds) < 6:
                continue

            first_text = clean_text(tds[0].get_text())
            if first_text.lower() in ("#", "s.no", "sno"):
                continue

            raw_code = clean_text(tds[1].get_text()) if len(tds) > 1 else ""
            if raw_code and not course_code:
                if "-" in raw_code:
                    parts = raw_code.split("-", 1)
                    course_code = parts[0].strip()
                    course_name = parts[1].strip()
                else:
                    course_code = raw_code

            exam = clean_text(tds[2].get_text()) if len(tds) > 2 else ""
            exam_type_col = clean_text(tds[3].get_text()) if len(tds) > 3 else ""
            mode = clean_text(tds[4].get_text()) if len(tds) > 4 else ""
            set_no_raw = clean_text(tds[5].get_text()) if len(tds) > 5 else ""

            questions_td = tds[6] if len(tds) > 6 else None
            q_link = questions_td.find("a", href=True) if questions_td else None

            # Handle unassigned vs assigned sets
            is_unassigned = (
                set_no_raw in ("-1", "", "-")
                or "no set" in clean_text(questions_td.get_text() if questions_td else "").lower()
                or q_link is None
            )

            if is_unassigned:
                assigned = False
                set_no = None
                qp_url = None
                raw_questions_label = clean_text(questions_td.get_text() if questions_td else "No Set is Assigned")
                question_codes: list[str] = []
            else:
                assigned = True
                set_no = safe_int(set_no_raw) if set_no_raw else None
                qp_url = q_link["href"].strip() if q_link else None
                raw_questions_label = clean_text(q_link.get_text() if q_link else "")
                raw_codes = [c.strip() for c in raw_questions_label.split("-") if c.strip()]
                question_codes = sorted(raw_codes, key=natural_sort_key)

            components.append({
                "exam": exam,
                "type": exam_type_col,
                "mode": mode,
                "set_no": set_no,
                "assigned": assigned,
                "question_codes": question_codes,
                "raw_questions_label": raw_questions_label,
                "qp_url": qp_url,
            })

    return {
        "course_code": course_code,
        "course_name": course_name,
        "components": components,
    }


def parse_qp_paper_html(
    html: str,
    base_asset_proxy_url: str = "/api/exams/qp/asset?url=",
) -> dict[str, Any]:
    """Parse question paper HTML from KLERP viewqp into sanitized structured JSON."""
    soup = make_soup(html, keep_images=True)

    # Strip scripts, forms, inputs, buttons, and styles
    for tag in soup.find_all(["script", "form", "input", "button", "meta", "iframe", "object", "embed"]):
        tag.decompose()
    # The app shows this HTML as it is, so nothing in it may run code
    for tag in soup.find_all(True):
        for attr in [a for a in tag.attrs if a.lower().startswith("on")]:
            del tag[attr]
        if str(tag.get("href", "")).strip().lower().startswith("javascript:"):
            del tag["href"]

    # Rewrite img src through asset proxy
    for img in soup.find_all("img"):
        src = img.get("src", "").strip()
        if src:
            if not src.startswith("data:image/"):  # Some diagrams are inside the page itself
                img["src"] = f"{base_asset_proxy_url}{quote(urljoin('https://newerp.kluniversity.in', src))}"
            img["loading"] = "lazy"
            img["style"] = "max-width: 100%; height: auto; display: inline-block; border-radius: 4px;"

    table = soup.find("table")
    if not table:
        return {
            "title": "Question Paper",
            "degree": "",
            "academic_year": "",
            "course_code": "",
            "course_name": "",
            "set_no": None,
            "time": "",
            "max_marks": 50,
            "instructions": "Answer All Questions",
            "total_questions": 0,
            "questions": [],
            "raw_html": str(soup),
        }

    degree = ""
    academic_year = ""
    course_code = ""
    course_name = ""
    set_no = None
    time_limit = ""
    max_marks = 50
    instructions = ""

    # Parse header details
    for th in table.find_all("th"):
        txt = th.get_text()
        if "Academic Year:" in txt:
            ay_match = re.search(r"Academic Year:\s*([\d-]+)", txt)
            if ay_match:
                academic_year = ay_match.group(1).strip()
        if "Set No:" in txt:
            set_match = re.search(r"Set No:\s*(\d+)", txt)
            if set_match:
                set_no = int(set_match.group(1))
        b_tag = th.find("b")
        if b_tag and "-" in b_tag.get_text():
            parts = b_tag.get_text().split("-", 1)
            course_code = parts[0].strip()
            course_name = parts[1].strip()
        lines = [clean_text(line) for line in txt.split("\n") if clean_text(line)]
        for l in lines:
            if any(k in l for k in ("B.Tech", "Semester in Exam", "End Semester")):
                degree = l

    for td in table.find_all("td"):
        t_text = clean_text(td.get_text())
        if "Time:" in t_text:
            time_limit = t_text
        if "Max.Marks:" in t_text:
            mm_match = re.search(r"Max\.Marks:\s*(\d+)", t_text)
            if mm_match:
                max_marks = int(mm_match.group(1))
        if "qpinstr" in (td.get("class") or []):
            instructions = t_text

    questions: list[dict[str, Any]] = []
    for tr in table.find_all("tr"):
        tds = tr.find_all("td")
        if len(tds) < 4:
            continue
        first_col = clean_text(tds[0].get_text())
        if not re.match(r"^\d+\.[A-Za-z]", first_col):
            continue

        q_no = first_col.rstrip(".")
        q_td = tds[1]

        q_html = "".join(str(c) for c in q_td.contents).strip()
        plain_text = clean_text(q_td.get_text())

        marks_str = clean_text(tds[2].get_text())
        m_match = re.search(r"(\d+(?:\.\d+)?)", marks_str)
        marks = float(m_match.group(1)) if m_match else 0.0
        if marks.is_integer():
            marks = int(marks)

        co = clean_text(tds[3].get_text()) if len(tds) > 3 else ""
        co_btl = clean_text(tds[4].get_text()) if len(tds) > 4 else ""
        coi_btl = clean_text(tds[5].get_text()) if len(tds) > 5 else ""

        questions.append({
            "q_no": q_no,
            "marks": marks,
            "co": co,
            "co_btl": co_btl,
            "coi_btl": coi_btl,
            "plain_text": plain_text,
            "html_content": q_html,
        })

    # Sort naturally
    questions.sort(key=lambda q: natural_sort_key(q["q_no"]))

    title = f"{course_code} - {course_name} ({degree})".strip(" -()")
    return {
        "title": title or "Question Paper",
        "degree": degree,
        "academic_year": academic_year,
        "course_code": course_code,
        "course_name": course_name,
        "set_no": set_no,
        "time": time_limit,
        "max_marks": max_marks,
        "instructions": instructions or "Answer All Questions",
        "total_questions": len(questions),
        "questions": questions,
        "raw_html": str(table),
    }

