from __future__ import annotations

import asyncio
import re
from typing import Any
from urllib.parse import quote, urljoin, urlparse

from bs4 import BeautifulSoup

from . import (
    COURSE_NAMES,
    clean_text,
    extract_csrf,
    fetch_paginated_grid,
    parse_generic_table,
    safe_float,
    safe_int,
)

END_RESULT_URL = "index.php?r=studentinfo%2Fstudentendexamresult%2Fsemendresult"
SEATING_URL = "index.php?r=examsection%2Fexam-invigilator-student-room-allotment-info%2Fstud_my_seating_plan"
ANSWER_SCRIPTS_URL = "index.php?r=studentinfo%2Fstudentendexamresult%2Fview_my_answer_scripts"
TAKE_EXAM_URL = "index.php?r=studentinfo%2Fstudentendexamresult%2Ftakeexam"
GET_COURSES_AJAX_URL = "index.php?r=studentinfo%2Fstudentendexamresult%2Fgetcoursesjax"

ALLOWED_BOOKLET_HOSTS = {"newerp.kluniversity.in", "kluniversity.in"}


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


def _collect_table_rows(html_pages: list[str]) -> list[dict[str, str]]:
    all_rows: list[dict[str, str]] = []
    for html in html_pages:
        soup = BeautifulSoup(html, "html.parser")
        for table in soup.find_all("table"):
            _, rows = parse_generic_table(table)
            for r in rows:
                code = r.get("Course Code") or r.get("Coursecode") or r.get("col_6") or ""
                if code in COURSE_NAMES and not r.get("Course Name"):
                    r["Course Name"] = COURSE_NAMES[code]
                all_rows.append(r)
    return all_rows


def _collect_answer_scripts(html_pages: list[str]) -> list[dict[str, Any]]:
    """Extract structured rows for In Sem Answer Scripts with booklet and revaluation links."""
    all_rows: list[dict[str, Any]] = []
    for html in html_pages:
        soup = BeautifulSoup(html, "html.parser")
        for table in soup.find_all("table"):
            headers, raw_rows = parse_generic_table(table)
            tbody = table.find("tbody") or table
            dom_trs = [
                tr for tr in tbody.find_all("tr")
                if tr.find_all("td") and not (
                    len(tr.find_all("td")) == 1 and "no results found" in clean_text(tr.get_text()).lower()
                )
            ]

            for idx, r in enumerate(raw_rows):
                tr = dom_trs[idx] if idx < len(dom_trs) else None
                booklet_url = ""
                revaluation_available = False
                revaluation_url = ""

                if tr:
                    for a in tr.find_all("a", href=True):
                        href = a["href"].strip()
                        txt = a.get_text().strip().lower()
                        if "view_my_booklet" in href or "booklet" in txt:
                            booklet_url = href
                        elif "apply_for_revaluation" in href or "revaluation" in txt:
                            revaluation_available = True
                            revaluation_url = href

                code = r.get("Course Code") or r.get("Coursecode") or r.get("col_1") or ""
                c_name = r.get("COurse Name") or r.get("Course Name") or r.get("col_2") or ""
                if code in COURSE_NAMES and not c_name:
                    c_name = COURSE_NAMES[code]

                row_dict: dict[str, Any] = dict(r)
                row_dict.update({
                    "course_code": code,
                    "course_name": c_name,
                    "academic_year": r.get("Academic Year") or r.get("col_3") or "",
                    "semester": r.get("Semester") or r.get("col_4") or "",
                    "study_year": r.get("Study Year") or r.get("col_5") or "",
                    "type": r.get("Type") or r.get("col_6") or "",
                    "exam": r.get("Exam") or r.get("col_7") or "",
                    "eval_no": r.get("Eval No") or r.get("col_8") or "",
                    "booklet_url": booklet_url,
                    "revaluation_available": revaluation_available,
                    "revaluation_url": revaluation_url,
                })
                all_rows.append(row_dict)
    return all_rows


def parse_booklet_page(html: str) -> dict[str, Any]:
    """Parse KLERP booklet evaluation page into structured scorecard and PDF reference."""
    soup = BeautifulSoup(html, "html.parser")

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
        "total_pages": 0,
        "pages": [],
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


async def fetch_exams_bundle(
    client,
    year_id: str = "",
    sem_id: str = "",
) -> dict[str, Any]:
    res_page, seat_page, script_page, take_page = await asyncio.gather(
        client.get(END_RESULT_URL),
        client.get(SEATING_URL),
        client.get(ANSWER_SCRIPTS_URL),
        client.get(TAKE_EXAM_URL),
        return_exceptions=True,
    )

    end_results: list[dict[str, str]] = []
    if not isinstance(res_page, Exception):
        html = res_page.text
        if year_id or sem_id:
            csrf = extract_csrf(html)
            try:
                posted = await client.post(
                    END_RESULT_URL,
                    data={
                        "_csrf": csrf,
                        "DynamicModel[academicyear]": year_id,
                        "DynamicModel[semesterid]": sem_id,
                    },
                )
                html = posted.text
            except Exception:
                pass
        end_results = _collect_table_rows([html])

    seating: list[dict[str, str]] = []
    if not isinstance(seat_page, Exception):
        pages = await fetch_paginated_grid(client, seat_page.text, max_pages=6)
        seating = _collect_table_rows(pages)

    answer_scripts: list[dict[str, Any]] = []
    if not isinstance(script_page, Exception):
        pages = await fetch_paginated_grid(client, script_page.text, max_pages=6)
        answer_scripts = _collect_answer_scripts(pages)

    online_exams: list[dict[str, str]] = []
    if not isinstance(take_page, Exception):
        online_exams = _collect_table_rows([take_page.text])

    return {
        "end_results": end_results,
        "seating": seating,
        "answer_scripts": answer_scripts,
        "online_exams": online_exams,
    }


async def fetch_qp_options(client) -> dict[str, Any]:
    """Fetch dropdown options from Take an Exam page."""
    res = await client.get(TAKE_EXAM_URL)
    soup = BeautifulSoup(res.text, "html.parser")

    csrf = extract_csrf(res.text)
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
        res = await client.get(TAKE_EXAM_URL)
        csrf = extract_csrf(res.text)

    post_data = {
        "_csrf": csrf,
        "depdrop_parents[]": [sprofile_id, year_id, sem_id],
    }

    ajax_res = await client.post(
        GET_COURSES_AJAX_URL,
        data=post_data,
        headers={"X-Requested-With": "XMLHttpRequest"},
    )

    courses: list[dict[str, Any]] = []
    if ajax_res.status_code == 200:
        try:
            data = ajax_res.json()
            raw_output = data.get("output", [])
            if isinstance(raw_output, list):
                for item in raw_output:
                    c_id = str(item.get("id", ""))
                    name_raw = clean_text(item.get("name", ""))
                    code = ""
                    name = name_raw
                    if "-" in name_raw:
                        parts = name_raw.split("-", 1)
                        code = parts[0].strip()
                        name = parts[1].strip()
                    courses.append({
                        "id": c_id,
                        "code": code,
                        "name": name,
                        "label": name_raw,
                    })
        except Exception:
            pass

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
        page = await client.get(TAKE_EXAM_URL)
        csrf = extract_csrf(page.text)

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

    soup = BeautifulSoup(result_html, "html.parser")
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
    soup = BeautifulSoup(html, "html.parser")

    # Strip scripts, forms, inputs, buttons, and styles
    for tag in soup.find_all(["script", "form", "input", "button", "meta"]):
        tag.decompose()

    # Rewrite img src through asset proxy
    for img in soup.find_all("img"):
        src = img.get("src", "").strip()
        if src:
            if not src.startswith("http"):
                src = urljoin("https://newerp.kluniversity.in", src)
            img["src"] = f"{base_asset_proxy_url}{quote(src)}"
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
        marks = float(m_match.group(1)) if m_match else 0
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
        "raw_html": str(soup),
    }

