from __future__ import annotations

import asyncio
import logging
import re
from typing import Any
from urllib.parse import urljoin

from bs4 import BeautifulSoup

logger = logging.getLogger(__name__)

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


def parse_internal_detail_page(
    html: str,
    comp_name: str = "",
    resolve_defaults: bool = True,
) -> dict[str, Any]:
    soup = BeautifulSoup(html, "html.parser")
    result: dict[str, Any] = {
        "max_marks": 0.0,
        "weight": 0.0,
        "total_marks": 0.0,
        "weighted_marks": 0.0,
        "co_breakdown": [],
        "source": "erp",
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
            if resolve_defaults:
                cn_lower = comp_name.lower().strip()
                def_info = COMPONENT_DEFAULTS.get(cn_lower, {})
                if result["max_marks"] <= 0:
                    result["max_marks"] = def_info.get(
                        "max",
                        100.0 if any(c["marks"] > 25 for c in result["co_breakdown"]) else 50.0,
                    )
                    result["source"] = "estimated"
                if result["weight"] <= 0:
                    result["weight"] = def_info.get("weight", 4.0)
                    result["source"] = "estimated"

                # Fallback weighted marks if 0
                if result["weighted_marks"] <= 0 and result["max_marks"] > 0 and result["total_marks"] > 0:
                    result["weighted_marks"] = round(
                        (result["total_marks"] / result["max_marks"]) * result["weight"], 2
                    )

    return result


def _normalize_comp_name(name: str) -> str:
    text = (name or "").lower().replace("&", " and ")
    return re.sub(r"[^a-z0-9]+", " ", text).strip()


def _extract_exam_numeral(norm_name: str) -> str | None:
    tokens = norm_name.split()
    for tok in reversed(tokens):
        if tok in ("i", "ii", "iii", "1", "2", "3"):
            return {"i": "1", "ii": "2", "iii": "3"}.get(tok, tok)
    return None


def _match_handout_component(
    comp_name: str,
    plan_comps: list[dict[str, Any]],
) -> dict[str, Any] | None:
    norm = _normalize_comp_name(comp_name)
    if not norm:
        return None
    for pc in plan_comps:
        if _normalize_comp_name(pc.get("name", "")) == norm:
            return pc

    comp_num = _extract_exam_numeral(norm)
    comp_is_end = "end sem" in norm
    comp_tokens = set(norm.split())
    best_pc = None
    best_score = 0.0

    for pc in plan_comps:
        p_norm = _normalize_comp_name(pc.get("name", ""))
        if not p_norm:
            continue
        p_num = _extract_exam_numeral(p_norm)
        if (comp_num or p_num) and comp_num != p_num:
            continue
        if ("end sem" in p_norm) != comp_is_end:
            continue
        if norm in p_norm or p_norm in norm:
            return pc
        p_tokens = set(p_norm.split())
        overlap = len(comp_tokens & p_tokens) / max(len(comp_tokens | p_tokens), 1)
        if overlap >= 0.6 and overlap > best_score:
            best_score = overlap
            best_pc = pc

    return best_pc


def _infer_max_marks_from_cos(co_breakdown: list[dict[str, Any]]) -> float:
    valid_cos = [c.get("marks", 0.0) for c in co_breakdown if isinstance(c.get("marks"), (int, float)) and c.get("marks", 0.0) >= 0]
    if not valid_cos:
        return 50.0
    max_co = max(valid_cos)
    if max_co <= 10.0:
        per_co_scale = 10.0
    elif max_co <= 25.0:
        per_co_scale = 25.0
    elif max_co <= 50.0:
        per_co_scale = 50.0
    else:
        per_co_scale = 100.0
    return float(len(valid_cos) * per_co_scale)


def _expand_table_with_spans(table) -> list[list[str]]:
    """Expand an HTML <table> into a 2D text grid respecting rowspan and colspan."""
    grid: list[list[str]] = []
    occupied: dict[tuple[int, int], str] = {}

    for r_idx, tr in enumerate(table.find_all("tr")):
        row_cells: list[str] = []
        c_idx = 0

        def _fill_occupied():
            nonlocal c_idx
            while (r_idx, c_idx) in occupied:
                row_cells.append(occupied[(r_idx, c_idx)])
                c_idx += 1

        _fill_occupied()
        for cell in tr.find_all(["th", "td"]):
            _fill_occupied()
            txt = clean_text(cell.get_text())
            try:
                rs = max(1, int(cell.get("rowspan") or 1))
            except (TypeError, ValueError):
                rs = 1
            try:
                cs = max(1, int(cell.get("colspan") or 1))
            except (TypeError, ValueError):
                cs = 1

            for dr in range(rs):
                for dc in range(cs):
                    if dr == 0 and dc == 0:
                        row_cells.append(txt)
                    elif dr == 0:
                        row_cells.append(txt)
                    else:
                        occupied[(r_idx + dr, c_idx + dc)] = txt
            c_idx += cs

        _fill_occupied()
        if row_cells:
            grid.append(row_cells)

    return grid


def parse_handout_evaluation_plan(html: str) -> dict[str, Any]:
    """
    Parse KLERP Course Handout 'EVALUATION PLAN' table with full rowspan tracking.
    Returns {
      "internal_max": float,
      "external_max": float,
      "components": [
        {"name": str, "category": "internal"|"external", "weightage": float, "max_marks": float}
      ]
    }.
    """
    soup = make_soup(html)
    target_table = None
    for tbl in soup.find_all("table"):
        txt = clean_text(tbl.get_text()).lower()
        if "evaluation plan" in txt or (
            "evaluation type" in txt and "evaluation component" in txt
        ):
            target_table = tbl
            break

    if not target_table:
        return {"internal_max": 0.0, "external_max": 0.0, "components": []}

    grid = _expand_table_with_spans(target_table)
    components: list[dict[str, Any]] = []
    # Map (category, norm_name) -> component dict so Weightage & Max Marks sub-rows merge cleanly
    comp_index: dict[tuple[str, str], dict[str, Any]] = {}

    # Detect CO1..CO6 column indices from header row (accounting for colspan)
    co_col_map: dict[int, str] = {}
    for row in grid:
        if any("evaluation type" in c.lower() for c in row):
            for c_idx, cell in enumerate(row):
                m_co = re.match(r"^(CO\d+)$", clean_text(cell).upper())
                if m_co and c_idx not in co_col_map.values():
                    co_col_map[c_idx] = m_co.group(1)
            break

    for row in grid:
        joined = " ".join(row).lower()
        if not joined or "evaluation type" in joined or "evaluation plan" in joined:
            continue

        # Identify category from Evaluation Type column (usually col 0)
        eval_type = row[0].lower() if len(row) > 0 else ""
        if "end semester" in eval_type:
            category = "external"
        elif "in semester" in eval_type or "formative" in eval_type or "summative" in eval_type:
            category = "internal"
        else:
            continue

        comp_name = clean_text(row[1]) if len(row) > 1 else ""
        if not comp_name or comp_name.lower() in ("evaluation component", "component", "-"):
            continue

        # Find metric label ("Weightage" / "Max Marks") and numeric value in remaining cells
        metric_label = ""
        metric_val: float | None = None
        for c_offset, cell in enumerate(row[2:], start=2):
            if c_offset in co_col_map:
                continue
            cl = cell.lower()
            if "weight" in cl:
                metric_label = "weightage"
            elif "max" in cl and "mark" in cl:
                metric_label = "max_marks"
            else:
                num = parse_exact_credits(cell)
                if num is not None and metric_val is None:
                    metric_val = num

        # Extract per-CO max marks when on Max Marks row
        row_co_max: dict[str, float] = {}
        if metric_label == "max_marks" and co_col_map:
            for c_idx, co_label in co_col_map.items():
                if c_idx < len(row):
                    co_num = parse_exact_credits(row[c_idx])
                    if co_num is not None and co_num > 0:
                        row_co_max[co_label] = co_num

        # Also support single-row format where Weightage and Max Marks are separate columns
        if not metric_label and len(row) >= 4:
            w_num = parse_exact_credits(row[2])
            m_num = parse_exact_credits(row[3])
            if w_num is not None and m_num is not None:
                key = (category, _normalize_comp_name(comp_name))
                entry = comp_index.get(key)
                if not entry:
                    entry = {
                        "name": comp_name,
                        "category": category,
                        "weightage": w_num,
                        "max_marks": m_num,
                    }
                    comp_index[key] = entry
                    components.append(entry)
                continue

        if metric_label and metric_val is not None:
            key = (category, _normalize_comp_name(comp_name))
            entry = comp_index.get(key)
            if not entry:
                entry = {
                    "name": comp_name,
                    "category": category,
                    "weightage": 0.0,
                    "max_marks": 0.0,
                }
                comp_index[key] = entry
                components.append(entry)
            entry[metric_label] = metric_val
            if row_co_max:
                entry["co_max"] = row_co_max

    internal_max = round(
        sum(c["weightage"] for c in components if c["category"] == "internal"), 2
    )
    external_max = round(
        sum(c["weightage"] for c in components if c["category"] == "external"), 2
    )
    return {
        "internal_max": internal_max,
        "external_max": external_max,
        "components": components,
    }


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

    sem = asyncio.Semaphore(10)

    async def _fetch_detail(code: str, label: str, url: str):
        async with sem:
            try:
                res = await client.get(url)
                parsed = parse_internal_detail_page(res.text, comp_name=label, resolve_defaults=False)
                return code, {"name": label, **parsed}
            except Exception:
                return code, None

    async def _fetch_handout_meta(code: str, url: str):
        async with sem:
            try:
                res = await client.get(url)
                status = getattr(res, "status_code", 200)
                if status == 200:
                    parsed = parse_handout_content(res.text)
                    eval_plan = parse_handout_evaluation_plan(res.text)
                    if not eval_plan.get("components"):
                        logger.warning(
                            "Handout for %s returned 0 evaluation components (len=%d)",
                            code,
                            len(res.text or ""),
                        )
                    return code, parse_exact_credits(parsed.get("credits")), eval_plan
                logger.warning("Handout fetch for %s returned HTTP %s", code, status)
            except Exception as exc:
                logger.warning("Handout fetch failed for %s: %r", code, exc)
            return code, None, None

    handout_meta_tasks = [
        _fetch_handout_meta(c, course["handout_url"])
        for c, course in courses_map.items()
        if course.get("handout_url")
    ]

    detail_coro = (
        asyncio.gather(*[_fetch_detail(c, l, u) for c, l, u in detail_tasks])
        if detail_tasks
        else asyncio.sleep(0, result=[])
    )
    handout_coro = (
        asyncio.gather(*handout_meta_tasks)
        if handout_meta_tasks
        else asyncio.sleep(0, result=[])
    )

    detail_results, handout_meta_results = await asyncio.gather(detail_coro, handout_coro)

    for code, comp in detail_results:
        if comp and code in courses_map:
            courses_map[code]["components"].append(comp)

    for code, cr, eval_plan in handout_meta_results:
        if code not in courses_map:
            continue
        if cr is not None and courses_map[code].get("credits") is None:
            courses_map[code]["credits"] = cr
        if eval_plan and eval_plan.get("components"):
            courses_map[code]["evaluation_plan"] = eval_plan

    # 3. Fallback: if any course still has credits is None, check Profile -> Courses for exact (year, sem, code)
    if any(course.get("credits") is None for course in courses_map.values()):
        profile_credits = await _fetch_profile_term_credits(client, year_label, sem_label)
        for code, course in courses_map.items():
            if course.get("credits") is None and code in profile_credits:
                course["credits"] = profile_credits[code]

    # 4. Resolve any unfinalized (-1 / 0) component Max Marks & Weightage from Handout Evaluation Plan first,
    #    then infer conservatively from COs / COMPONENT_DEFAULTS only if no Handout is available.
    for course in courses_map.values():
        plan = course.get("evaluation_plan") or {}
        plan_comps = plan.get("components") or []

        for comp in course["components"]:
            matched_pc = _match_handout_component(comp.get("name", ""), plan_comps)
            comp["max_marks_source"] = "erp"
            comp["weightage_source"] = "erp"

            needs_recompute = False
            if comp.get("max_marks", 0.0) <= 0:
                if matched_pc and matched_pc.get("max_marks", 0.0) > 0:
                    comp["max_marks"] = matched_pc["max_marks"]
                    comp["max_marks_source"] = "handout"
                    comp["source"] = "handout"
                    needs_recompute = True
                else:
                    comp["max_marks"] = _infer_max_marks_from_cos(comp.get("co_breakdown", []))
                    comp["max_marks_source"] = "inferred"
                    comp["source"] = "inferred"
                    needs_recompute = True

            if comp.get("weight", 0.0) <= 0:
                if matched_pc and matched_pc.get("weightage", 0.0) > 0:
                    comp["weight"] = matched_pc["weightage"]
                    comp["weightage_source"] = "handout"
                    comp["source"] = "handout"
                    needs_recompute = True
                else:
                    def_info = COMPONENT_DEFAULTS.get(comp.get("name", "").lower().strip(), {})
                    comp["weight"] = def_info.get("weight", 4.0)
                    comp["weightage_source"] = "inferred"
                    if comp.get("source") == "erp":
                        comp["source"] = "inferred"
                    needs_recompute = True

            if needs_recompute or (
                comp.get("weighted_marks", 0.0) <= 0
                and comp.get("max_marks", 0.0) > 0
                and comp.get("total_marks", 0.0) > 0
            ):
                if comp.get("max_marks", 0.0) > 0 and comp.get("total_marks", 0.0) >= 0:
                    comp["weighted_marks"] = round(
                        (comp["total_marks"] / comp["max_marks"]) * comp["weight"], 2
                    )

        total_w = sum(c.get("weighted_marks", 0.0) for c in course["components"])
        max_w = sum(c.get("weight", 0.0) for c in course["components"])
        course["total_weighted"] = round(total_w, 2)
        course["max_weighted"] = round(max_w, 2)

    return {"courses": list(courses_map.values())}
