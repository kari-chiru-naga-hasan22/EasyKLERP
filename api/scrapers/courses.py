from __future__ import annotations

import asyncio
import json
import logging
import math
import os
import re
import time
from typing import Any
from urllib.parse import urljoin

from fastapi import HTTPException

from api.auth import is_login_page
from api.http_pool import get_redis_http
from api.term_detector import resolve_term_ids
from api.timing import add_parse_ms, add_redis_ms


def get_redis_credentials() -> tuple[str, str]:
    url = (
        os.getenv("UPSTASH_REDIS_REST_URL", "").strip()
        or os.getenv("KV_REST_API_URL", "").strip()
    ).rstrip("/")
    token = (
        os.getenv("UPSTASH_REDIS_REST_TOKEN", "").strip()
        or os.getenv("KV_REST_API_TOKEN", "").strip()
    )
    return url, token

from . import (
    COURSE_NAMES,
    FALLBACK_ACADEMIC_YEARS,
    FALLBACK_SEMESTERS,
    KLERP_BASE_URL,
    clean_text,
    extract_csrf,
    extract_select_options,
    get_page,
    load_page,
    make_soup,
    parse_generic_table,
    post_search_form,
    safe_float,
)

logger = logging.getLogger(__name__)

INTERNALS_URL = "index.php?r=studentinfo%2Fstudentendexamresult%2Fgetstudentinternalmarks"
HANDOUTS_URL = "index.php?r=studentinfo%2Fstudentcoursemappingmasterinfoview%2Fgetstudentcourseshandouts"
HANDOUTS_AJAX_URL = "index.php?r=studentinfo%2Fstudentcoursemappingmasterinfoview%2Fgetstudentcourseshandoutsbyid"

# Internal marks of a course when its handout does not say otherwise
INTERNAL_TOTAL = 60.0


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


_CREDIT_LABEL_RE = re.compile(
    r"^(?:total\s+|course\s+)?credits?\.?$|^cr\.?$",
    re.IGNORECASE,
)
_LTPS_VALUES_RE = re.compile(r"^\s*(\d+(?:\.\d+)?)\s*[-–/:\s]\s*(\d+(?:\.\d+)?)\s*[-–/:\s]\s*(\d+(?:\.\d+)?)(?:\s*[-–/:\s]\s*(\d+(?:\.\d+)?))?\s*$")

CREDIT_CACHE_PREFIX = "easyklerp:course_credits:v1"
CREDIT_CACHE_TTL_S = 2_592_000  # 30 days for confirmed numeric credits
CREDIT_NEG_CACHE_TTL_S = 1_200  # 20 minutes when handout is not uploaded yet
CREDIT_REDIS_TIMEOUT_S = 1.5


def _valid_handout_credit(val: float | None) -> float | None:
    """Accept 0.0 (non-GPA) or sane half/whole credits in 0.5..10.0."""
    if val is None or math.isnan(val):
        return None
    if val == 0.0:
        return 0.0
    if 0.5 <= val <= 10.0:
        return round(val * 2) / 2 if abs(val * 2 - round(val * 2)) < 0.01 else round(val, 2)
    return None


def _credits_from_ltps(raw_ltps: str) -> float | None:
    """KL University standard fallback: L + T + P/2 + S/4 when explicit Credits is blank."""
    m = _LTPS_VALUES_RE.match(clean_text(raw_ltps))
    if not m:
        return None
    l_val = float(m.group(1))
    t_val = float(m.group(2))
    p_val = float(m.group(3))
    s_val = float(m.group(4) or 0.0)
    total = l_val + t_val + p_val * 0.5 + s_val * 0.25
    return _valid_handout_credit(round(total, 2))


def extract_handout_credits(html: str) -> tuple[float | None, str]:
    """
    Resilient lxml extractor for KL ERP course handout credits.
    Returns (credits, reason) where reason is one of:
    'ok', 'ltps_fallback', 'redirect_to_login', 'handout_not_uploaded', 'parse_miss'.
    """
    if not html or not html.strip():
        return None, "handout_not_uploaded"
    if is_login_page(html, ""):
        return None, "redirect_to_login"
    low_html = html.lower()
    if "no handout" in low_html or "handout not uploaded" in low_html or "not yet uploaded" in low_html:
        return None, "handout_not_uploaded"

    soup = make_soup(html)
    ltps_raw = ""

    # Scan both 2-cell (key/val) and 4-cell (key/val/key/val) rows across all tables.
    for tr in soup.find_all("tr"):
        cells = tr.find_all(["th", "td"])
        if len(cells) < 2:
            continue
        pairs: list[tuple[str, str]] = []
        if len(cells) == 2:
            pairs.append((clean_text(cells[0].get_text()), clean_text(cells[1].get_text())))
        else:
            for i in range(0, len(cells) - 1, 2):
                pairs.append((clean_text(cells[i].get_text()), clean_text(cells[i + 1].get_text())))
        for raw_k, raw_v in pairs:
            key = raw_k.rstrip(" :.-").strip()
            val = raw_v.lstrip(" :").strip()
            if not key:
                continue
            key_low = key.lower()
            if _CREDIT_LABEL_RE.match(key) or ("credit" in key_low and "course" in key_low):
                parsed = _valid_handout_credit(parse_exact_credits(val))
                if parsed is not None:
                    return parsed, "ok"
            if ("l-t-p-s" in key_low or "l-t-p" in key_low or key_low == "ltps") and val and not ltps_raw:
                ltps_raw = val

    if ltps_raw:
        derived = _credits_from_ltps(ltps_raw)
        if derived is not None:
            return derived, "ltps_fallback"

    return None, "parse_miss"


def _credit_redis_key(year_id: str, sem_id: str, course_code: str) -> str:
    return f"{CREDIT_CACHE_PREFIX}:{year_id.strip()}:{sem_id.strip()}:{course_code.strip().upper()}"


async def _batch_read_cached_credits(
    year_id: str, sem_id: str, course_codes: list[str]
) -> dict[str, tuple[float | None, bool]]:
    """
    Single Upstash /pipeline MGET call for all course codes in a semester.
    Returns {CODE: (credits_or_none, is_hit)}.
    Zero PII: keys contain only (year_id, sem_id, course_code).
    """
    if not course_codes:
        return {}
    url, token = get_redis_credentials()
    if not url or not token:
        return {}

    keys = [_credit_redis_key(year_id, sem_id, code) for code in course_codes]
    t0 = time.perf_counter()
    try:
        resp = await get_redis_http().post(
            f"{url}/pipeline",
            headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
            json=[["MGET", *keys]],
            timeout=CREDIT_REDIS_TIMEOUT_S,
        )
        add_redis_ms((time.perf_counter() - t0) * 1000)
        resp.raise_for_status()
        data = resp.json()
        raw_values = data[0].get("result") if isinstance(data, list) and data and isinstance(data[0], dict) else None
        if not isinstance(raw_values, list):
            return {}
        out: dict[str, tuple[float | None, bool]] = {}
        for code, raw in zip(course_codes, raw_values):
            if raw is None:
                continue
            try:
                parsed = json.loads(raw) if isinstance(raw, str) else raw
                if isinstance(parsed, dict) and parsed.get("miss") is True:
                    out[code.upper()] = (None, True)
                elif isinstance(parsed, dict) and "credits" in parsed:
                    val = _valid_handout_credit(parse_exact_credits(parsed["credits"]))
                    if val is not None:
                        out[code.upper()] = (val, True)
            except Exception:
                continue
        return out
    except Exception as exc:
        logger.debug("course credits redis mget skipped: %s", type(exc).__name__)
        return {}


async def _batch_write_cached_credits(
    year_id: str,
    sem_id: str,
    found: dict[str, float],
    misses: list[str],
) -> None:
    """
    Batch-write confirmed credits (30-day TTL) and missing handouts (20-min negative TTL).
    Zero PII: stores only {credits} or {miss: true}.
    """
    if not found and not misses:
        return
    url, token = get_redis_credentials()
    if not url or not token:
        return

    cmds: list[list[Any]] = []
    for code, credits in found.items():
        cmds.append([
            "SET",
            _credit_redis_key(year_id, sem_id, code),
            json.dumps({"credits": credits}, separators=(",", ":")),
            "EX",
            CREDIT_CACHE_TTL_S,
        ])
    for code in misses:
        cmds.append([
            "SET",
            _credit_redis_key(year_id, sem_id, code),
            json.dumps({"miss": True}, separators=(",", ":")),
            "EX",
            CREDIT_NEG_CACHE_TTL_S,
        ])

    t0 = time.perf_counter()
    try:
        resp = await get_redis_http().post(
            f"{url}/pipeline",
            headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
            json=cmds,
            timeout=CREDIT_REDIS_TIMEOUT_S,
        )
        add_redis_ms((time.perf_counter() - t0) * 1000)
        resp.raise_for_status()
    except Exception as exc:
        logger.debug("course credits redis write skipped: %s", type(exc).__name__)


_NOT_QUESTION_COLUMNS = {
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
}


def parse_internal_detail_page(html: str) -> dict[str, Any]:
    """
    Marks of one internal component. `posted` is False while the ERP has none ("No results found.").
    The ERP uses -1 for "not filled in", -2 for "question not attempted" and "A" for "absent".
    """
    result: dict[str, Any] = {
        "posted": False,
        "absent": False,
        "max_marks": 0.0,
        "weight": 0.0,
        "total_marks": 0.0,
        "weighted_marks": 0.0,
        "co_breakdown": [],
    }
    marked_absent = False
    for table in make_soup(html).find_all("table"):
        _, rows = parse_generic_table(table)
        for row in rows:
            result["posted"] = True
            for key, val in ((k.lower(), v) for k, v in row.items()):
                number = safe_float(val, -1.0)
                if "max" in key and "mark" in key:
                    result["max_marks"] = max(result["max_marks"], number)
                elif key == "weight" or "weightage" in key:
                    result["weight"] = max(result["weight"], number)
                elif "weighted" in key:
                    if number > 0:
                        result["weighted_marks"] = number
                elif "total" in key or "obtained" in key or "scored" in key:
                    marked_absent = marked_absent or val.upper() in ("A", "AB", "ABSENT")
                    if number > 0:
                        result["total_marks"] = number
                elif key.startswith("co") and not key.startswith("course") and key not in ("co no", "co"):
                    if number >= 0:
                        result["co_breakdown"].append({"co": key.upper(), "marks": number})

            if result["total_marks"] <= 0:
                # The total is missing, but the marks for each CO or question may be there
                total = sum(c["marks"] for c in result["co_breakdown"])
                if total <= 0:
                    total = sum(
                        max(0.0, safe_float(v))
                        for k, v in row.items()
                        if k.lower().strip() not in _NOT_QUESTION_COLUMNS
                        and re.match(r"^(\d+(\s*[A-Za-z])?$|q\d+)", k.strip(), re.IGNORECASE)
                    )
                result["total_marks"] = round(total, 2)

    result["absent"] = marked_absent and result["total_marks"] <= 0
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
    elif max_co <= 20.0:
        per_co_scale = 20.0
    elif max_co <= 25.0:
        per_co_scale = 25.0
    elif max_co <= 50.0:
        per_co_scale = 50.0
    else:
        per_co_scale = 100.0
    return float(len(valid_cos) * per_co_scale)


def resolve_component_marks(components: list[dict[str, Any]], plan: dict[str, Any]) -> None:
    """
    The ERP often leaves the maximum or the weight of a component empty. Both come from the course
    handout then. What the handout does not say is worked out: the maximum from the size of the CO
    marks, and the weight as an equal share of the internal marks no other component accounts for.
    """
    without_weight: list[dict[str, Any]] = []
    for comp in components:
        planned = _match_handout_component(comp["name"], plan.get("components") or []) or {}
        comp["max_marks_source"] = comp["weightage_source"] = "erp"

        if comp["max_marks"] <= 0:
            comp["weighted_marks"] = 0.0
            if planned.get("max_marks", 0.0) > 0 and planned["max_marks"] >= comp["total_marks"]:
                comp["max_marks"] = planned["max_marks"]
                comp["max_marks_source"] = "handout"
            elif comp["posted"]:
                comp["max_marks"] = _infer_max_marks_from_cos(comp["co_breakdown"])
                comp["max_marks_source"] = "inferred"

        if comp["weight"] <= 0:
            comp["weighted_marks"] = 0.0
            if planned.get("weightage", 0.0) > 0:
                comp["weight"] = planned["weightage"]
                comp["weightage_source"] = "handout"
            else:
                comp["weightage_source"] = "inferred"
                without_weight.append(comp)

    if without_weight:
        unaccounted = (plan.get("internal_max") or INTERNAL_TOTAL) - sum(c["weight"] for c in components)
        for comp in without_weight:
            comp["weight"] = round(max(0.0, unaccounted) / len(without_weight), 2)

    for comp in components:
        if comp["weighted_marks"] <= 0 and comp["max_marks"] > 0:
            comp["weighted_marks"] = round(comp["total_marks"] / comp["max_marks"] * comp["weight"], 2)
        sources = {comp["max_marks_source"], comp["weightage_source"]}
        comp["source"] = next(s for s in ("inferred", "handout", "erp") if s in sources)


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
    soup = make_soup(html)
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
    return parse_handout_content(await get_page(client, url))


async def fetch_handout_list(client, csrf: str, year_id: str, sem_id: str) -> str:
    """
    The courses a student is registered for in a term, with links to their handouts. It is the only
    page that also lists courses without any attendance or marks yet.
    """
    res = await post_search_form(
        client, HANDOUTS_AJAX_URL, HANDOUTS_URL, csrf, {"academicyear": year_id, "semester": sem_id}
    )
    return res.text


def _credits_column(headers: list[str]) -> int | None:
    names = [h.lower() for h in headers]
    return next((names.index(n) for n in ("credits", "credit", "cr", "course credits") if n in names), None)


def _read_course_table(html: str, code_idx: int, name_idx: int):
    """Yield (cells, headers, course) for each course row of the handout list or the internals page."""
    for table in make_soup(html).find_all("table"):
        headers, _ = parse_generic_table(table)
        credits_idx = _credits_column(headers)
        for tr in table.find_all("tr")[1:]:
            tds = tr.find_all("td")
            if len(tds) < 6:
                continue
            code = clean_text(tds[code_idx].get_text()).upper()
            if len(code) < 4 or code in ("COURSE CODE", "COURSECODE"):
                continue
            name = clean_text(tds[name_idx].get_text())
            if not name or name == code:
                name = COURSE_NAMES.get(code, code)
            credits = None
            if credits_idx is not None and credits_idx < len(tds):
                credits = parse_exact_credits(tds[credits_idx].get_text())
            yield tds, [h.lower() for h in headers], {
                "course_code": code,
                "course_name": name,
                "faculty": "",
                "department": "",
                "handout_url": "",
                "credits": credits,
                "components": [],
            }


# Bounded cache for parsed handout metadata (credits + evaluation_plan), keyed by handout URL.
# Evaluation plans are course-level curriculum data and stay static for hours.
_EVAL_PLAN_CACHE: dict[str, tuple[float, float | None, dict[str, Any]]] = {}
_EVAL_PLAN_MAX = 64
_EVAL_PLAN_TTL_S = 6 * 3600.0


def _get_cached_handout_meta(url: str) -> tuple[float | None, dict[str, Any]] | None:
    entry = _EVAL_PLAN_CACHE.get(url)
    if entry is not None:
        ts, credits, plan = entry
        if time.time() - ts < _EVAL_PLAN_TTL_S:
            return credits, plan
        _EVAL_PLAN_CACHE.pop(url, None)
    return None


def _set_cached_handout_meta(url: str, credits: float | None, plan: dict[str, Any]) -> None:
    _EVAL_PLAN_CACHE.pop(url, None)
    while len(_EVAL_PLAN_CACHE) >= _EVAL_PLAN_MAX:
        del _EVAL_PLAN_CACHE[next(iter(_EVAL_PLAN_CACHE))]
    _EVAL_PLAN_CACHE[url] = (time.time(), credits, plan)


async def fetch_courses_and_internals(
    client,
    year_id: str = "",
    sem_id: str = "",
) -> dict[str, Any]:
    """The term's courses with their internal marks. `partial` is True when a part did not load."""
    form_html = await get_page(client, HANDOUTS_URL)
    csrf = extract_csrf(form_html)
    year_id, sem_id = resolve_term_ids(
        extract_select_options(form_html, ["academicyear"]) or FALLBACK_ACADEMIC_YEARS,
        extract_select_options(form_html, ["semester"]) or FALLBACK_SEMESTERS,
        year_id,
        sem_id,
        uni_id=getattr(client, "username", ""),
    )

    handout_list, internals = await asyncio.gather(
        fetch_handout_list(client, csrf, year_id, sem_id),
        client.post(
            INTERNALS_URL,
            data={
                "_csrf": csrf,
                "DynamicModel[academicyear]": year_id,
                "DynamicModel[semester]": sem_id,
                "DynamicModel[semesterid]": sem_id,
            },
            headers={"X-CSRF-Token": csrf, "Referer": f"{KLERP_BASE_URL}/{INTERNALS_URL}"},
        ),
        return_exceptions=True,
    )
    failures = [r for r in (handout_list, internals) if isinstance(r, BaseException)]
    for exc in failures:
        if isinstance(exc, HTTPException) or len(failures) == 2:
            raise exc
        logger.warning("Courses loaded without one of their two lists: %r", exc)
    partial = bool(failures)

    courses_map: dict[str, dict[str, Any]] = {}
    if isinstance(handout_list, str):
        for tds, headers, course in _read_course_table(handout_list, code_idx=1, name_idx=2):
            # The column after the semester names the department that offers the course
            by_department = len(headers) > 5 and headers[5].startswith("offer")
            course["department" if by_department else "faculty"] = clean_text(tds[5].get_text())
            links = [a for td in tds for a in td.find_all("a", href=True)]
            if links:
                course["handout_url"] = urljoin(f"{KLERP_BASE_URL}/", links[0]["href"])
            courses_map[course["course_code"]] = course

    component_links: list[tuple[str, str, str]] = []
    if not isinstance(internals, BaseException):
        for tds, _, course in _read_course_table(internals.text, code_idx=3, name_idx=4):
            known = courses_map.setdefault(course["course_code"], course)
            if known["credits"] is None:
                known["credits"] = course["credits"]
            for a in tds[5].find_all("a", href=True):
                label = clean_text(a.get_text())
                if label:
                    component_links.append(
                        (course["course_code"], label, urljoin(f"{KLERP_BASE_URL}/", a["href"]))
                    )

    # Batch-read global zero-PII course credits cache in Upstash Redis BEFORE touching KL ERP handouts
    codes_needing_credits = [c["course_code"] for c in courses_map.values() if c["credits"] is None]
    redis_credit_hits = await _batch_read_cached_credits(year_id, sem_id, codes_needing_credits)
    for code, (cached_cr, _is_hit) in redis_credit_hits.items():
        if cached_cr is not None and code in courses_map and courses_map[code]["credits"] is None:
            courses_map[code]["credits"] = cached_cr

    # Bounded concurrency avoids piling up behind KL ERP's PHP session lock.
    sem = asyncio.Semaphore(2)

    async def _load(url: str) -> str | None:
        async with sem:
            return await load_page(client, url)

    with_handout = [c for c in courses_map.values() if c["handout_url"]]
    uncached_handouts: list[dict[str, Any]] = []
    cached_handout_hits: list[tuple[dict[str, Any], float | None, dict[str, Any]]] = []
    for c in with_handout:
        hit = _get_cached_handout_meta(c["handout_url"])
        if hit is not None:
            cached_handout_hits.append((c, hit[0], hit[1]))
        elif c["credits"] is not None and c["course_code"] in redis_credit_hits:
            # Credits already resolved from global Redis cache; skip re-fetching handout just for credits
            continue
        else:
            uncached_handouts.append(c)

    component_pages, handout_pages = await asyncio.gather(
        asyncio.gather(*[_load(url) for _, _, url in component_links]),
        asyncio.gather(*[_load(c["handout_url"]) for c in uncached_handouts]),
    )
    partial = partial or None in component_pages or None in handout_pages

    tp0 = time.perf_counter()
    new_credits_to_cache: dict[str, float] = {}
    credit_misses_to_cache: list[str] = []

    def _parse_all() -> None:
        for (code, label, _), html in zip(component_links, component_pages):
            component = {"name": label, **parse_internal_detail_page(html or "")}
            if html is None:
                component["load_failed"] = True
            courses_map[code]["components"].append(component)

        for course, credits, plan in cached_handout_hits:
            if course["credits"] is None and credits is not None:
                course["credits"] = credits
            if plan.get("components"):
                course["evaluation_plan"] = plan

        for course, html in zip(uncached_handouts, handout_pages):
            if html is None:
                logger.info("course_credit_miss code=%s reason=handout_not_uploaded", course["course_code"])
                credit_misses_to_cache.append(course["course_code"])
                continue
            parsed_credits, credit_reason = extract_handout_credits(html)
            plan = parse_handout_evaluation_plan(html)
            _set_cached_handout_meta(course["handout_url"], parsed_credits, plan)
            if course["credits"] is None:
                if parsed_credits is not None:
                    course["credits"] = parsed_credits
                    new_credits_to_cache[course["course_code"]] = parsed_credits
                else:
                    logger.info("course_credit_miss code=%s reason=%s", course["course_code"], credit_reason)
                    if credit_reason != "redirect_to_login":
                        credit_misses_to_cache.append(course["course_code"])
            if plan["components"]:
                course["evaluation_plan"] = plan

    await asyncio.to_thread(_parse_all)
    add_parse_ms((time.perf_counter() - tp0) * 1000)

    # Record any credits found directly in the registration table too (zero extra KL ERP calls)
    for c in courses_map.values():
        if c["credits"] is not None and c["course_code"] not in redis_credit_hits:
            new_credits_to_cache.setdefault(c["course_code"], float(c["credits"]))

    await _batch_write_cached_credits(year_id, sem_id, new_credits_to_cache, credit_misses_to_cache)

    for course in courses_map.values():
        components = course["components"]
        resolve_component_marks(components, course.get("evaluation_plan") or {})
        posted = [c for c in components if c["posted"]]
        total = sum(c["weighted_marks"] for c in posted)
        course["total_weighted"] = round(total, 2)
        course["posted_weight"] = round(sum(c["weight"] for c in posted), 2)
        course["max_weighted"] = round(sum(c["weight"] for c in components), 2)
        # The ERP rounds the total up to a whole mark
        course["internal_marks"] = math.ceil(round(total, 2) - 1e-9) if posted else None

    return {"courses": list(courses_map.values()), "partial": partial}
