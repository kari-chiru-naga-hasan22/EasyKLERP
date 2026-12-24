from __future__ import annotations

import re
from typing import Any
from urllib.parse import urljoin

from api.auth import KlerpUnavailableError

from . import (
    KLERP_BASE_URL,
    clean_text,
    extract_csrf,
    extract_select_options,
    get_page,
    make_soup,
    parse_generic_table,
)

HALLTICKET_URL = "index.php?r=studentinfo%2Fstudentendexamresult%2Fhallticket"

NOT_PUBLISHED = "The hall ticket for this term is not yet published."
REGULARITY_IDS = {"regular": "1", "supplementary": "2"}


def parse_term_options(html: str) -> list[dict[str, str]]:
    """
    The form lists a student's terms as "year - 3 - Even Sem", with values like
    "825641-34-29-2-3-1591": record, programme, academic year, semester, study year, schedule.
    """
    terms: list[dict[str, str]] = []
    for option in extract_select_options(html, ["study_year"]):
        parts = option["id"].split("-")
        if len(parts) >= 5:
            terms.append(
                {
                    "id": option["id"],
                    "label": option["label"],
                    "year_id": parts[2],
                    "sem_id": parts[3],
                    "study_year": parts[4],
                }
            )
    return terms


def _explain(erp_message: str) -> str:
    low = erp_message.lower()
    if "closed" in low:
        return "The ERP has closed hall ticket downloads for this term."
    if "no schedule" in low:
        return NOT_PUBLISHED
    return erp_message or NOT_PUBLISHED


def parse_hallticket_response(status_code: int, html: str) -> dict[str, Any]:
    lower = html.lower()
    if status_code >= 400 or "internal server error" in lower or "yii\\base\\error" in lower:
        return {"published": False, "message": NOT_PUBLISHED, "exams": []}

    soup = make_soup(html)
    exams: list[dict[str, str]] = []
    for table in soup.find_all("table"):
        _, rows = parse_generic_table(table)
        exams.extend(rows)

    file_url = ""
    for link in soup.find_all("a", href=True):
        if re.search(r"hallticket|pdf|download|print", link["href"], re.IGNORECASE):
            file_url = urljoin(f"{KLERP_BASE_URL}/", link["href"].strip())
            break

    if not exams and not file_url:
        return {"published": False, "message": _explain(clean_text(soup.get_text(" "))), "exams": []}

    heading = soup.find("h3")
    return {
        "published": True,
        "message": "Your hall ticket is ready.",
        "student_info": clean_text(heading.get_text()) if heading else "",
        "exams": exams,
    }


async def _request_hallticket(client, term_id: str, regularity: str, csrf: str):
    return await client.post(
        HALLTICKET_URL,
        data={
            "_csrf": csrf,
            "DynamicModel[study_year]": term_id,
            "DynamicModel[regular_supply]": REGULARITY_IDS.get(regularity.strip().lower(), "1"),
        },
        headers={
            "X-CSRF-Token": csrf,
            "X-Requested-With": "XMLHttpRequest",
            "Referer": f"{KLERP_BASE_URL}/{HALLTICKET_URL}",
        },
    )


async def fetch_hallticket(
    client,
    year_id: str = "",
    sem_id: str = "",
    regularity: str = "Regular",
) -> dict[str, Any]:
    form_html = await get_page(client, HALLTICKET_URL)
    terms = parse_term_options(form_html)
    term = next((t for t in terms if t["year_id"] == year_id and t["sem_id"] == sem_id), None)
    if term is None:
        message = "The ERP has no exams listed for you in this term." if terms else NOT_PUBLISHED
        return {"published": False, "message": message, "exams": [], "terms": terms}

    try:
        res = await _request_hallticket(client, term["id"], regularity, extract_csrf(form_html))
    except KlerpUnavailableError as exc:
        if exc.upstream_status != 500:
            raise
        # The ERP answers this form with an error page while there is nothing to print
        return {"published": False, "message": NOT_PUBLISHED, "exams": [], "terms": terms}

    if res.content.startswith(b"%PDF"):
        return {
            "published": True,
            "message": "Your hall ticket is ready.",
            "exams": [],
            "has_file": True,
            "terms": terms,
        }
    return {**parse_hallticket_response(res.status_code, res.text), "terms": terms}


async def fetch_hallticket_file(client, year_id: str, sem_id: str, regularity: str) -> bytes | None:
    """The hall ticket PDF, or None when the ERP does not offer one."""
    form_html = await get_page(client, HALLTICKET_URL)
    for term in parse_term_options(form_html):
        if term["year_id"] == year_id and term["sem_id"] == sem_id:
            res = await _request_hallticket(client, term["id"], regularity, extract_csrf(form_html))
            return res.content if res.content.startswith(b"%PDF") else None
    return None
