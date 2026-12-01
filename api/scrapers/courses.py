from __future__ import annotations

import asyncio
import re
from typing import Any
from urllib.parse import urljoin

from bs4 import BeautifulSoup

from . import (
    COURSE_NAMES,
    FALLBACK_ACADEMIC_YEARS,
    FALLBACK_SEMESTERS,
    KLERP_BASE_URL,
    clean_text,
    extract_csrf,
    fetch_paginated_grid,
    make_soup,
    parse_generic_table,
    safe_float,
)
from .profile import PROFILE_URL, parse_tab_content

INTERNALS_URL = "index.php?r=studentinfo%2Fstudentendexamresult%2Fgetstudentinternalmarks"
HANDOUTS_URL = "index.php?r=studentinfo%2Fstudentcoursemappingmasterinfoview%2Fgetstudentcourseshandouts"
HANDOUTS_AJAX_URL = "index.php?r=studentinfo%2Fstudentcoursemappingmasterinfoview%2Fgetstudentcourseshandoutsbyid"


def parse_exact_credits(value: Any) -> float | None:
    """
    Parse exact KLERP credits as a float, preserving decimals (e.g. 4.5, 1.5)
    and 0.0 (never treating 0 as falsy or fabricating a default).
    """
    if value is None or isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        val = float(value)
        return val if val >= 0 else None
    text = clean_text(value)
    if not text or text in ("-", "--", "N/A", "NA", "Nil", "NIL"):
        return None
    m = re.search(r"(\d+(?:\.\d+)?)", text)
    if not m:
        return None
    return float(m.group(1))

# Standard KLERP component weights & max marks fallback when unfinalized (-1 or 0)
COMPONENT_DEFAULTS: dict[str, dict[str, float]] = {
    "semester in exam-i": {"max": 50.0, "weight": 12.0},
    "semester in exam-ii": {"max": 50.0, "weight": 12.0},
    "lab in semester exam": {"max": 50.0, "weight": 6.0},
    "skill in-sem exam": {"max": 50.0, "weight": 6.0},
    "continuous evaluation - lab exercise": {"max": 100.0, "weight": 6.0},
    "skilling continuous evaluation": {"max": 100.0, "weight": 15.0},
    "moocs review": {"max": 100.0, "weight": 4.0},
    "alm": {"max": 100.0, "weight": 4.0},
    "home assignment and textbook": {"max": 100.0, "weight": 4.0},
    "sem in exam-quiz": {"max": 20.0, "weight": 2.0},
    "tutorial": {"max": 100.0, "weight": 4.0},
}


def parse_internal_detail_page(html: str, comp_name: str = "") -> dict[str, Any]:
    soup = BeautifulSoup(html, "html.parser")
    result: dict[str, Any] = {
        "max_marks": 0.0,
        "weight": 0.0,
        "total_marks": 0.0,
        "weighted_marks": 0.0,
        "co_breakdown": [],
    }
    for table in soup.find_all("table"):
        headers, rows = parse_generic_table(table)
        for row in rows:
            lower_map = {k.lower(): v for k, v in row.items()}
            for key, val in lower_map.items():
                if "max" in key and "mark" in key:
                    f = safe_float(val)
                    if f > 0:
                        result["max_marks"] = max(result["max_marks"], f)
                elif key == "weight" or "weightage" in key:
                    f = safe_float(val)
                    if f > 0:
                        result["weight"] = max(result["weight"], f)
                elif "weighted" in key:
                    f = safe_float(val)
                    if f > 0:
                        result["weighted_marks"] = f
                elif "total" in key or "obtained" in key or "scored" in key:
                    f = safe_float(val)
                    if f > 0:
                        result["total_marks"] = f
                elif key.startswith("co") and not key.startswith("course") and key.lower() not in ("co no", "co"):
                    f = safe_float(val)
                    if f >= 0:
                        result["co_breakdown"].append({"co": key.upper(), "marks": f})

            # If total_marks <= 0 (e.g. KLERP put -1 or 'A' in summary), reconstruct from question marks or COs
            if result["total_marks"] <= 0:
                co_sum = sum(c["marks"] for c in result["co_breakdown"] if c["marks"] > 0)
                if co_sum > 0:
                    result["total_marks"] = round(co_sum, 2)
                else:
                    q_sum = 0.0
                    found_q = False
                    for k, v in row.items():
                        lk = k.lower().strip()
                        if lk in (
                            "sno",
                            "#",
                            "coursecode",
                            "coursedesc",
                            "remarks",
                            "student uniid",
                            "max marks",
                            "weight",
                            "total marks",
                            "weighted marks",
                        ):
                            continue
                        if re.match(r"^[0-9]+(\s*[A-Za-z])?$", k.strip()) or re.match(r"^q[0-9]+", k.strip(), re.I):
                            f = safe_float(v)
                            # -2 means question option not attempted, -1 means absent
                            if f > 0:
                                q_sum += f
                                found_q = True
                    if found_q:
                        result["total_marks"] = round(q_sum, 2)

            # Fallback max marks & weight if unfinalized (-1 or 0)
            cn_lower = comp_name.lower().strip()
            def_info = COMPONENT_DEFAULTS.get(cn_lower, {})
            if result["max_marks"] <= 0:
                result["max_marks"] = def_info.get(
                    "max",
                    100.0 if any(c["marks"] > 25 for c in result["co_breakdown"]) else 50.0,
                )
            if result["weight"] <= 0:
                result["weight"] = def_info.get("weight", 4.0)

            # Fallback weighted marks if 0
            if result["weighted_marks"] <= 0 and result["max_marks"] > 0 and result["total_marks"] > 0:
                result["weighted_marks"] = round(
                    (result["total_marks"] / result["max_marks"]) * result["weight"], 2
                )

    return result


def parse_handout_content(html: str) -> dict[str, Any]:
    soup = BeautifulSoup(html, "html.parser")
    details: dict[str, Any] = {
        "title": "",
        "code": "",
        "ltps": "",
        "credits": "",
        "coordinator": "",
        "prerequisite": "Nil",
        "instructors": "",
        "syllabus": "",
        "course_outcomes": [],
    }

    for tr in soup.find_all("tr"):
        tds = tr.find_all(["th", "td"])
        if len(tds) >= 2:
            k = clean_text(tds[0].get_text()).rstrip(" :")
            v = clean_text(tds[1].get_text()).lstrip(" :")
            if "course title" in k.lower():
                details["title"] = v
            elif "course code" in k.lower():
                details["code"] = v
            elif "l-t-p-s" in k.lower():
                details["ltps"] = v
            elif "credits" in k.lower():
                details["credits"] = v
            elif "coordinator" in k.lower():
                details["coordinator"] = v
            elif "pre-requisite" in k.lower():
                details["prerequisite"] = v or "Nil"
            elif "team of instructors" in k.lower():
                details["instructors"] = v

    # Syllabus (first matching syllabus row is the actual course syllabus)
    for tr in soup.find_all("tr"):
        tds = tr.find_all(["th", "td"])
        if tds and "syllabus" in tds[0].get_text().lower() and not details["syllabus"]:
            raw_s = tds[1].get_text("\n", strip=True) if len(tds) > 1 else tr.get_text("\n", strip=True)
            clean_lines = [l.strip() for l in raw_s.split("\n") if l.strip()]
            details["syllabus"] = " ".join(clean_lines)

    # Course outcomes
    seen_cos = set()
    for tr in soup.find_all("tr"):
        cols = [clean_text(td.get_text()) for td in tr.find_all(["th", "td"])]
        if len(cols) >= 3 and cols[0].startswith("CO") and len(cols[0]) <= 5:
            co_tag = cols[0]
            if co_tag.upper() in ("CO NO", "CO", "CO#"):
                continue
            outcome = cols[1]
            btl = cols[-1]
            if co_tag not in seen_cos and len(outcome) > 10:
                seen_cos.add(co_tag)
                details["course_outcomes"].append({
                    "co": co_tag,
                    "description": outcome,
                    "btl": btl,
                })

    return details


async def fetch_handout_content(client, url: str) -> dict[str, Any]:
    res = await client.get(url)
    return parse_handout_content(res.text)


async def _fetch_profile_term_credits(
    client,
    year_label: str,
    sem_label: str,
) -> dict[str, float]:
    """
    Fallback credit lookup from Student Profile -> Courses tab, matching strictly
    on (academic_year, semester, course_code).
    """
    credits_by_code: dict[str, float] = {}
    try:
        res = await client.get(PROFILE_URL)
        soup = make_soup(res.text)
        tab_container = soup.find(class_="cst-tabs") or soup.find("ul", class_="nav-tabs")
        courses_tab_url = ""
        if tab_container:
            for el in tab_container.find_all(["button", "a"]):
                label = clean_text(el.get_text())
                href = (el.get("href") or el.get("data-href") or "").strip()
                if "course" in label.lower() and href and not href.startswith("#"):
                    courses_tab_url = urljoin(f"{KLERP_BASE_URL}/", href)
                    break
        if not courses_tab_url:
            return credits_by_code

        t_res = await client.get(courses_tab_url)
        if getattr(t_res, "status_code", 200) != 200:
            return credits_by_code
        pages = await fetch_paginated_grid(client, t_res.text, max_pages=6)
        norm_year = clean_text(year_label).lower()
        norm_sem = clean_text(sem_label).lower()

        for page_html in pages:
            content = parse_tab_content(page_html)
            for tbl in content.get("tables", []):
                for row in tbl.get("rows", []):
                    row_year = clean_text(
                        row.get("Academic Year") or row.get("Acad Year") or row.get("Year") or ""
                    ).lower()
                    row_sem = clean_text(
                        row.get("Semester") or row.get("Sem") or ""
                    ).lower()
                    if norm_year and row_year and norm_year != row_year:
                        continue
                    if norm_sem and row_sem and norm_sem != row_sem:
                        continue
                    code = clean_text(
                        row.get("Course Code") or row.get("Coursecode") or row.get("Code") or ""
                    ).upper()
                    if not code:
                        continue
                    cr = parse_exact_credits(
                        row.get("Credits") if "Credits" in row else row.get("Credit") if "Credit" in row else row.get("Cr")
                    )
                    if cr is not None:
                        credits_by_code[code] = cr
    except Exception:
        return credits_by_code
    return credits_by_code


async def fetch_courses_and_internals(
    client,
    year_id: str = "",
    sem_id: str = "",
) -> dict[str, Any]:
    # Default to current academic term if not supplied
    target_year = str(year_id).strip() or "29"
    target_sem = str(sem_id).strip() or "1"

    int_page, hand_page = await asyncio.gather(
        client.get(INTERNALS_URL),
        client.get(HANDOUTS_URL),
    )

    int_html = int_page.text
    hand_html = hand_page.text

    # Resolve year & semester labels for strict Profile -> Courses matching if needed
    year_label = next((y["label"] for y in FALLBACK_ACADEMIC_YEARS if y["id"] == target_year), "")
    sem_label = next((s["label"] for s in FALLBACK_SEMESTERS if s["id"] == target_sem), "")
    hand_init_soup = make_soup(hand_html)
    ay_sel = hand_init_soup.find("select", id=lambda i: i and "academicyear" in i.lower())
    if ay_sel:
        opt = ay_sel.find("option", value=target_year)
        if opt:
            year_label = clean_text(opt.get_text())
    sem_sel = hand_init_soup.find("select", id=lambda i: i and "semester" in i.lower())
    if sem_sel:
        opt = sem_sel.find("option", value=target_sem)
        if opt:
            sem_label = clean_text(opt.get_text())

    int_csrf = extract_csrf(int_html)
    hand_csrf = extract_csrf(hand_html)

    # Internals uses DynamicModel[semester], Handouts uses DynamicModel[semester]
    int_task = client.post(
        INTERNALS_URL,
        data={
            "_csrf": int_csrf,
            "DynamicModel[academicyear]": target_year,
            "DynamicModel[semester]": target_sem,
            "DynamicModel[semesterid]": target_sem,
        },
        headers={
            "X-CSRF-Token": int_csrf,
            "Referer": f"{KLERP_BASE_URL}/{INTERNALS_URL}",
        },
    )
    hand_task = client.post(
        HANDOUTS_AJAX_URL,
        data={
            "_csrf": hand_csrf,
            "DynamicModel[academicyear]": target_year,
            "DynamicModel[semester]": target_sem,
        },
        headers={
            "X-CSRF-Token": hand_csrf,
            "X-Requested-With": "XMLHttpRequest",
            "Referer": f"{KLERP_BASE_URL}/{HANDOUTS_URL}",
        },
    )
    int_res, hand_res = await asyncio.gather(int_task, hand_task, return_exceptions=True)
    if not isinstance(int_res, Exception):
        int_html = int_res.text
    if not isinstance(hand_res, Exception):
        hand_html = hand_res.text

    courses_map: dict[str, dict[str, Any]] = {}

    # 1. Parse Handouts table (check header-based Credits column if present)
    hand_soup = make_soup(hand_html)
    for table in hand_soup.find_all("table"):
        headers, rows = parse_generic_table(table)
        header_norms = [clean_text(h).lower() for h in headers]
        credit_col_key = None
        for idx, hn in enumerate(header_norms):
            if hn in ("credits", "credit", "cr", "course credits"):
                credit_col_key = headers[idx]
                break

        for tr_idx, tr in enumerate(table.find_all("tr")[1:]):
            tds = tr.find_all("td")
            if len(tds) >= 6:
                code = clean_text(tds[1].get_text()).upper()
                name = clean_text(tds[2].get_text())
                if (not name or name == code) and code in COURSE_NAMES:
                    name = COURSE_NAMES[code]
                elif not name:
                    name = code
                if not code or len(code) < 4 or code.lower() in ("course code", "coursecode"):
                    continue
                faculty = clean_text(tds[5].get_text())
                a = tr.find("a", href=True)
                handout_href = urljoin(f"{KLERP_BASE_URL}/", a["href"]) if a else ""

                row_credits: float | None = None
                if credit_col_key and tr_idx < len(rows):
                    row_credits = parse_exact_credits(rows[tr_idx].get(credit_col_key))

                courses_map[code] = {
                    "course_code": code,
                    "course_name": name,
                    "faculty": faculty,
                    "handout_url": handout_href,
                    "credits": row_credits,
                    "components": [],
                    "total_weighted": 0.0,
                    "max_weighted": 0.0,
                }

    # 2. Parse Internals table & concurrently fetch each component's details
    int_soup = make_soup(int_html)
    detail_tasks: list[tuple[str, str, str]] = []
    for table in int_soup.find_all("table"):
        headers, rows = parse_generic_table(table)
        header_norms = [clean_text(h).lower() for h in headers]
        credit_col_key = None
        for idx, hn in enumerate(header_norms):
            if hn in ("credits", "credit", "cr", "course credits"):
                credit_col_key = headers[idx]
                break

        for tr_idx, tr in enumerate(table.find_all("tr")[1:]):
            tds = tr.find_all("td")
            if len(tds) >= 6:
                code = clean_text(tds[3].get_text()).upper()
                name = clean_text(tds[4].get_text())
                if (not name or name == code) and code in COURSE_NAMES:
                    name = COURSE_NAMES[code]
                elif not name:
                    name = code
                if not code or len(code) < 4 or code.lower() in ("course code", "coursecode"):
                    continue

                int_row_credits: float | None = None
                if credit_col_key and tr_idx < len(rows):
                    int_row_credits = parse_exact_credits(rows[tr_idx].get(credit_col_key))

                if code not in courses_map:
                    courses_map[code] = {
                        "course_code": code,
                        "course_name": name,
                        "faculty": "",
                        "handout_url": "",
                        "credits": int_row_credits,
                        "components": [],
                        "total_weighted": 0.0,
                        "max_weighted": 0.0,
                    }
                elif courses_map[code].get("credits") is None and int_row_credits is not None:
                    courses_map[code]["credits"] = int_row_credits

                # tds[5] contains all evaluation component links
                for a in tds[5].find_all("a", href=True):
                    comp_label = clean_text(a.get_text())
                    href = urljoin(f"{KLERP_BASE_URL}/", a["href"])
                    if comp_label and href:
                        detail_tasks.append((code, comp_label, href))

    sem = asyncio.Semaphore(12)

    async def _fetch_detail(code: str, label: str, url: str):
        async with sem:
            try:
                res = await client.get(url)
                parsed = parse_internal_detail_page(res.text, comp_name=label)
                return code, {"name": label, **parsed}
            except Exception:
                return code, None

    async def _fetch_handout_credits(code: str, url: str):
        async with sem:
            try:
                res = await client.get(url)
                if getattr(res, "status_code", 200) == 200:
                    parsed = parse_handout_content(res.text)
                    return code, parse_exact_credits(parsed.get("credits"))
            except Exception:
                pass
            return code, None

    handout_credit_tasks = [
        _fetch_handout_credits(c, course["handout_url"])
        for c, course in courses_map.items()
        if course.get("credits") is None and course.get("handout_url")
    ]

    detail_coro = (
        asyncio.gather(*[_fetch_detail(c, l, u) for c, l, u in detail_tasks])
        if detail_tasks
        else asyncio.sleep(0, result=[])
    )
    handout_coro = (
        asyncio.gather(*handout_credit_tasks)
        if handout_credit_tasks
        else asyncio.sleep(0, result=[])
    )

    detail_results, handout_credit_results = await asyncio.gather(detail_coro, handout_coro)

    for code, comp in detail_results:
        if comp and code in courses_map:
            courses_map[code]["components"].append(comp)

    for code, cr in handout_credit_results:
        if cr is not None and code in courses_map and courses_map[code].get("credits") is None:
            courses_map[code]["credits"] = cr

    # 3. Fallback: if any course still has credits is None, check Profile -> Courses for exact (year, sem, code)
    if any(course.get("credits") is None for course in courses_map.values()):
        profile_credits = await _fetch_profile_term_credits(client, year_label, sem_label)
        for code, course in courses_map.items():
            if course.get("credits") is None and code in profile_credits:
                course["credits"] = profile_credits[code]

    # Compute rolled-up weighted totals per course
    for course in courses_map.values():
        total_w = sum(c.get("weighted_marks", 0.0) for c in course["components"])
        max_w = sum(c.get("weight", 0.0) for c in course["components"])
        course["total_weighted"] = round(total_w, 2)
        course["max_weighted"] = round(max_w, 2)

    return {"courses": list(courses_map.values())}
