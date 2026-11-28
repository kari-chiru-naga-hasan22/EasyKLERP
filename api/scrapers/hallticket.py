from __future__ import annotations

from typing import Any

from bs4 import BeautifulSoup

from . import clean_text, extract_csrf, extract_select_options, parse_generic_table

HALLTICKET_URL = "index.php?r=examsection%2Fhallticket%2Fstudenthallticket"


def parse_hallticket_response(status_code: int, html: str) -> dict[str, Any]:
    lower = html.lower()
    if status_code >= 500 or "internal server error" in lower or "yii\base\error" in lower:
        return {
            "published": False,
            "message": "Hallticket not yet published for this term.",
            "exams": [],
        }

    soup = BeautifulSoup(html, "html.parser")
    exams: list[dict[str, str]] = []
    for table in soup.find_all("table"):
        _, rows = parse_generic_table(table)
        exams.extend(rows)

    if not exams:
        return {
            "published": False,
            "message": "Hallticket not yet published for this term.",
            "exams": [],
        }

    return {
        "published": True,
        "message": "Hallticket ready for download/print.",
        "student_info": clean_text(soup.find("h3").get_text()) if soup.find("h3") else "",
        "exams": exams,
    }


async def fetch_hallticket(
    client,
    year_id: str = "",
    sem_id: str = "",
    regularity: str = "Regular",
) -> dict[str, Any]:
    page = await client.get(HALLTICKET_URL)
    options = {
        "academic_years": extract_select_options(page.text, ["academicyear", "year"]),
        "semesters": extract_select_options(page.text, ["semesterid", "semester"]),
    }

    if not year_id and not sem_id:
        parsed = parse_hallticket_response(page.status_code, page.text)
        parsed["options"] = options
        return parsed

    csrf = extract_csrf(page.text)
    posted = await client.post(
        HALLTICKET_URL,
        data={
            "_csrf": csrf,
            "DynamicModel[academicyear]": year_id,
            "DynamicModel[semesterid]": sem_id,
            "DynamicModel[regularity]": regularity,
        },
    )
    parsed = parse_hallticket_response(posted.status_code, posted.text)
    parsed["options"] = options
    return parsed
