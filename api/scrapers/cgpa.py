from __future__ import annotations

from collections import defaultdict
from typing import Any

from bs4 import BeautifulSoup

from . import clean_text, fetch_paginated_grid, parse_generic_table, safe_float

CGPA_URL = "index.php?r=studentinfo%2Fstudentendexamresult%2Fsearchgetmycgpa"


def parse_cgpa_pages(pages: list[str]) -> dict[str, Any]:
    overall_cgpa = 0.0
    total_credits = 0.0
    courses: list[dict[str, Any]] = []

    for html in pages:
        soup = BeautifulSoup(html, "html.parser")
        page_text = clean_text(soup.get_text())
        if overall_cgpa == 0.0 and "cgpa" in page_text.lower():
            import re
            m = re.search(r"CGPA\s*[:\-]\s*(\d+(?:\.\d+)?)", page_text, re.IGNORECASE)
            if m:
                overall_cgpa = float(m.group(1))

        for table in soup.find_all("table"):
            _, rows = parse_generic_table(table)
            for row in rows:
                code = (
                    row.get("Course Code")
                    or row.get("Coursecode")
                    or row.get("col_1")
                    or row.get("col_3")
                    or ""
                )
                if not code or len(code) < 4 or code.lower() in ("course code", "coursecode"):
                    continue
                credits = safe_float(
                    row.get("Credits")
                    or row.get("Credit")
                    or row.get("col_7")
                    or row.get("col_4")
                    or 0
                )
                grade_pts = safe_float(
                    row.get("Grade Point")
                    or row.get("GP")
                    or row.get("col_6")
                    or 0
                )
                grade = (
                    row.get("Grade")
                    or row.get("col_5")
                    or ""
                )
                term = (
                    f"{row.get('Academic Year', '')} {row.get('Semester', '')}".strip()
                    or row.get("Term", "Semester")
                )
                detail_url = (
                    row.get("col_11_href")
                    or next((v for k, v in row.items() if k.endswith("_href") and "studentendexamresult%2Fview" in v), None)
                )
                courses.append(
                    {
                        "course_code": code,
                        "course_name": (
                            row.get("Course Name")
                            or row.get("Course Desc")
                            or row.get("Course Title")
                            or row.get("col_2")
                            or row.get("col_4")
                            or code
                        ),
                        "term": term,
                        "credits": credits,
                        "grade": grade,
                        "grade_points": grade_pts,
                        "detail_url": detail_url,
                    }
                )
                total_credits += credits

    # Compute semester-wise SGPA & cumulative CGPA series
    by_term: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for c in courses:
        by_term[c["term"]].append(c)

    trend: list[dict[str, Any]] = []
    cum_weighted = 0.0
    cum_credits = 0.0
    for term_label, items in by_term.items():
        t_credits = sum(i["credits"] for i in items)
        t_weighted = sum(i["credits"] * i["grade_points"] for i in items)
        sgpa = round(t_weighted / t_credits, 2) if t_credits > 0 else 0.0
        cum_weighted += t_weighted
        cum_credits += t_credits
        cgpa = round(cum_weighted / cum_credits, 2) if cum_credits > 0 else 0.0
        trend.append(
            {
                "term": term_label,
                "credits": round(t_credits, 1),
                "sgpa": sgpa,
                "cgpa": cgpa,
            }
        )

    if overall_cgpa == 0.0 and trend:
        overall_cgpa = trend[-1]["cgpa"]

    return {
        "overall_cgpa": overall_cgpa,
        "total_credits": round(total_credits, 1),
        "trend": trend,
        "courses": courses,
    }


async def fetch_cgpa(client) -> dict[str, Any]:
    res = await client.get(CGPA_URL)
    pages = await fetch_paginated_grid(client, res.text, max_pages=12)
    return parse_cgpa_pages(pages)
