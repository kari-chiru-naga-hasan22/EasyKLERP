from __future__ import annotations

import asyncio
from typing import Any

from bs4 import BeautifulSoup

from . import COURSE_NAMES, extract_csrf, fetch_paginated_grid, parse_generic_table

END_RESULT_URL = "index.php?r=studentinfo%2Fstudentendexamresult%2Fsemendresult"
SEATING_URL = "index.php?r=examsection%2Fexam-invigilator-student-room-allotment-info%2Fstud_my_seating_plan"
ANSWER_SCRIPTS_URL = "index.php?r=studentinfo%2Fstudentendexamresult%2Fview_my_answer_scripts"
TAKE_EXAM_URL = "index.php?r=studentinfo%2Fstudentendexamresult%2Ftakeexam"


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

    answer_scripts: list[dict[str, str]] = []
    if not isinstance(script_page, Exception):
        pages = await fetch_paginated_grid(client, script_page.text, max_pages=6)
        answer_scripts = _collect_table_rows(pages)

    online_exams: list[dict[str, str]] = []
    if not isinstance(take_page, Exception):
        online_exams = _collect_table_rows([take_page.text])

    return {
        "end_results": end_results,
        "seating": seating,
        "answer_scripts": answer_scripts,
        "online_exams": online_exams,
    }
