from __future__ import annotations

import asyncio
from typing import Any
from urllib.parse import urljoin

from bs4 import BeautifulSoup

from . import COURSE_NAMES, KLERP_BASE_URL, clean_text, extract_csrf, parse_generic_table, safe_float

INTERNALS_URL = "index.php?r=studentinfo%2Fstudentendexamresult%2Fgetstudentinternalmarks"
HANDOUTS_URL = "index.php?r=studentinfo%2Fstudentcoursemappingmasterinfoview%2Fgetstudentcourseshandouts"
HANDOUTS_AJAX_URL = "index.php?r=studentinfo%2Fstudentcoursemappingmasterinfoview%2Fgetstudentcourseshandoutsbyid"


def parse_internal_detail_page(html: str) -> dict[str, Any]:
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
                    result["max_marks"] = max(result["max_marks"], safe_float(val))
                elif key == "weight" or "weightage" in key:
                    result["weight"] = max(result["weight"], safe_float(val))
                elif "weighted" in key:
                    result["weighted_marks"] = safe_float(val)
                elif "total" in key or "obtained" in key or "scored" in key:
                    result["total_marks"] = safe_float(val)
                elif key.startswith("co") and not key.startswith("course") and key.lower() not in ("co no", "co"):
                    result["co_breakdown"].append({"co": key.upper(), "marks": safe_float(val)})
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

    # 1. Parse Handouts table
    hand_soup = BeautifulSoup(hand_html, "html.parser")
    for table in hand_soup.find_all("table"):
        for tr in table.find_all("tr")[1:]:
            tds = tr.find_all("td")
            if len(tds) >= 6:
                code = clean_text(tds[1].get_text())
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
                courses_map[code] = {
                    "course_code": code,
                    "course_name": name,
                    "faculty": faculty,
                    "handout_url": handout_href,
                    "components": [],
                    "total_weighted": 0.0,
                    "max_weighted": 0.0,
                }

    # 2. Parse Internals table & concurrently fetch each component's details
    int_soup = BeautifulSoup(int_html, "html.parser")
    detail_tasks: list[tuple[str, str, str]] = []
    for table in int_soup.find_all("table"):
        for tr in table.find_all("tr")[1:]:
            tds = tr.find_all("td")
            if len(tds) >= 6:
                code = clean_text(tds[3].get_text())
                name = clean_text(tds[4].get_text())
                if (not name or name == code) and code in COURSE_NAMES:
                    name = COURSE_NAMES[code]
                elif not name:
                    name = code
                if not code or len(code) < 4 or code.lower() in ("course code", "coursecode"):
                    continue
                if code not in courses_map:
                    courses_map[code] = {
                        "course_code": code,
                        "course_name": name,
                        "faculty": "",
                        "handout_url": "",
                        "components": [],
                        "total_weighted": 0.0,
                        "max_weighted": 0.0,
                    }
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
                parsed = parse_internal_detail_page(res.text)
                return code, {"name": label, **parsed}
            except Exception:
                return code, None

    if detail_tasks:
        results = await asyncio.gather(*[_fetch_detail(c, l, u) for c, l, u in detail_tasks])
        for code, comp in results:
            if comp and code in courses_map:
                courses_map[code]["components"].append(comp)

    # Compute rolled-up weighted totals per course
    for course in courses_map.values():
        total_w = sum(c.get("weighted_marks", 0.0) for c in course["components"])
        max_w = sum(c.get("weight", 0.0) for c in course["components"])
        course["total_weighted"] = round(total_w, 2)
        course["max_weighted"] = round(max_w, 2)

    return {"courses": list(courses_map.values())}
