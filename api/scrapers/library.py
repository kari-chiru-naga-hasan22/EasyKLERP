from __future__ import annotations

import asyncio
from datetime import datetime
import re
from typing import Any, Optional

from api.clock import ist_today

from . import clean_text, get_page, load_page, make_soup

# The student menu links to these pages: My Book Borrowings, My Dues History and My Dues/Fines
BORROWINGS_URL = "index.php?r=library%2Fborrowers%2Fmy_circulation_history"
LIBRARY_DUES_URL = "index.php?r=library%2Faccountlines%2Fmy_dues_history"
DUES_URL = "index.php?r=nodues%2Fnoduesstudentdocumentsinfo%2Fmy_dues_fines_student"

DATE_FORMATS = ("%d-%m-%Y", "%Y-%m-%d", "%d-%b-%Y")


def _parse_amount(raw: str) -> float:
    m = re.search(r"-?\d+(?:\.\d+)?", (raw or "").replace(",", ""))
    return float(m.group(0)) if m else 0.0


def _parse_date(raw: str):
    token = (raw or "").strip().replace("/", "-").split(" ")[0]
    for fmt in DATE_FORMATS:
        try:
            return datetime.strptime(token, fmt).date()
        except ValueError:
            continue
    return None


def _compute_book_status(due_date_str: str, fine_inr: float, raw_status: str = "") -> str:
    rs = raw_status.strip().lower()
    if fine_inr > 0 or "overdue" in rs:
        return "Overdue"
    due = _parse_date(due_date_str)
    if due:
        days_left = (due - ist_today()).days
        if days_left < 0:
            return "Overdue"
        return "Due Soon" if days_left <= 3 else "Active"
    if "return" in rs:
        return "Returned"
    return "Active"


def _read_tables(html: str):
    """Yield (headers, list of {header: cell}) for each table, without its "No results found" rows."""
    for table in make_soup(html).find_all("table"):
        headers = [clean_text(th.get_text()).lower() for th in table.find_all("th")]
        body_rows = table.find_all("tr")
        if not headers and body_rows:
            headers = [clean_text(c.get_text()).lower() for c in body_rows[0].find_all(["th", "td"])]
        rows: list[dict[str, str]] = []
        for tr in body_rows[1:]:
            cells = [clean_text(td.get_text()) for td in tr.find_all("td")]
            joined = " ".join(cells).lower()
            if len(cells) < 2 or "no results found" in joined or "no records" in joined:
                continue
            rows.append(dict(zip(headers, cells)))
        yield headers, rows


def _pick(row: dict[str, str], *keys: str) -> str:
    for key in keys:
        for header, value in row.items():
            if key in header:
                return value
    return ""


def parse_library_html(html: str) -> dict[str, list[dict[str, Any]]]:
    """Split the borrowed books into those the student still has and those already returned."""
    issued_books: list[dict[str, Any]] = []
    history: list[dict[str, Any]] = []

    for headers, rows in _read_tables(html):
        if not any(k in " ".join(headers) for k in ("book", "title", "accession", "due", "issue")):
            continue
        for row in rows:
            due_date = _pick(row, "due")
            return_date = _pick(row, "return")
            fine_inr = max(0.0, _parse_amount(_pick(row, "fine", "penalty", "amount")))
            raw_status = _pick(row, "status")
            returned = bool(_parse_date(return_date)) or raw_status.strip().lower().startswith("return")
            book = {
                "title": _pick(row, "book title", "title", "book name", "book") or "Untitled book",
                "author": ", ".join(
                    part.strip()
                    for part in _pick(row, "author").strip('"').split(",")
                    if part.strip() and part.strip().upper() != "NA"
                ) or "—",
                "accession_no": _pick(row, "accession", "acc no", "book no", "barcode") or "—",
                "issue_date": _pick(row, "issue") or "—",
                "due_date": due_date or "—",
                "return_date": return_date or "—",
                "status": "Returned" if returned else _compute_book_status(due_date, fine_inr, raw_status),
                "fine_inr": fine_inr,
            }
            (history if returned else issued_books).append(book)

    history.sort(key=lambda b: str(_parse_date(b["return_date"]) or ""), reverse=True)
    return {"issued_books": issued_books, "history": history}


def parse_library_fines(html: str) -> float:
    """What the student still owes the library."""
    owed = 0.0
    for headers, rows in _read_tables(html):
        if any("outstanding" in h for h in headers):
            owed += sum(_parse_amount(_pick(row, "outstanding")) for row in rows)
    return round(max(0.0, owed), 2)


def parse_nodue_html(html: str) -> list[dict[str, Any]]:
    """Each office with what the student owes it, from the dues page or a no-dues application."""
    nodue_rows: list[dict[str, Any]] = []

    for headers, rows in _read_tables(html):
        joined = " ".join(headers)
        if sum(h.endswith(" due") for h in headers) >= 3:
            # "Consolidate Due List": one row with a column for each kind of fee
            for row in rows[:1]:
                for header, value in row.items():
                    if header.endswith(" due"):
                        nodue_rows.append(_due_row(header[: -len(" due")].capitalize(), _parse_amount(value)))
            continue
        if "year of study" in joined or not any(
            k in joined for k in ("department", "nodue", "no due", "clearance", "status", "dues")
        ):
            continue

        for row in rows:
            amount = _parse_amount(_pick(row, "to pay", "dues", "due amount", "fine amount", "amount"))
            status = _pick(row, "status", "clearance").lower()
            nodue_rows.append(
                _due_row(
                    _pick(row, "department", "authority", "section", "unit") or "University office",
                    amount,
                    remarks=_pick(row, "remark", "reason", "comment", "details"),
                    pending="pending" in status or "due" in status.split(),
                )
            )

    return nodue_rows


def _due_row(department: str, amount: float, remarks: str = "", pending: bool = False) -> dict[str, Any]:
    owed = max(0.0, amount)
    return {
        "department": department,
        "status": "Pending" if pending or owed > 0 else "Cleared",
        "remarks": remarks or "—",
        "dues_inr": owed,
    }


async def fetch_library_and_nodue(client) -> dict[str, Any]:
    """Borrowed books, library fines and what the student owes each office."""
    books_html, fines_html, dues_html = await asyncio.gather(
        get_page(client, BORROWINGS_URL),
        load_page(client, LIBRARY_DUES_URL),
        load_page(client, DUES_URL),
    )

    books = parse_library_html(books_html)
    issued_books = books["issued_books"]
    library_fine: Optional[float] = parse_library_fines(fines_html) if fines_html is not None else None
    nodue = parse_nodue_html(dues_html) if dues_html is not None else []

    total_owed = (library_fine or 0.0) + sum(row["dues_inr"] for row in nodue)
    known = library_fine is not None and dues_html is not None
    return {
        "summary": {
            "issued_count": len(issued_books),
            "overdue_count": sum(1 for b in issued_books if b["status"] == "Overdue"),
            "library_fine_inr": library_fine,
            "total_fine_inr": round(total_owed, 2),
            # None means the ERP did not answer, which is not the same as having no dues
            "nodue_cleared": all(r["status"] == "Cleared" for r in nodue) and total_owed == 0 if known else None,
        },
        "issued_books": issued_books,
        "history": books["history"],
        "nodue": nodue,
        "partial": not known,
    }
