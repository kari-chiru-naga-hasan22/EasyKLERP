from __future__ import annotations

import asyncio
from datetime import datetime
import re
from typing import Any

from bs4 import BeautifulSoup

from . import clean_text

CANDIDATE_LIBRARY_URLS = [
    "index.php?r=library%2Flibraryissuedbooks%2Findex",
    "index.php?r=library%2Fstudentlibrary%2Findex",
    "index.php?r=library%2Fbookissue%2Fstudentindex",
]

CANDIDATE_NODUE_URLS = [
    "index.php?r=nodue%2Fnodue%2Fstudentindex",
    "index.php?r=nodue%2Fstudentnodue%2Findex",
    "index.php?r=studentnodue%2Findex",
]


def _parse_amount(raw: str) -> float:
    m = re.search(r"(\d+(?:\.\d+)?)", (raw or "").replace(",", ""))
    return float(m.group(1)) if m else 0.0


def _compute_book_status(due_date_str: str, fine_inr: float, raw_status: str = "") -> str:
    rs = raw_status.strip().lower()
    if fine_inr > 0 or "overdue" in rs:
        return "Overdue"
    if due_date_str:
        cleaned = due_date_str.strip().replace("/", "-")
        for fmt in ("%d-%m-%Y", "%Y-%m-%d", "%d-%b-%Y"):
            try:
                due_dt = datetime.strptime(cleaned, fmt).date()
                diff = (due_dt - datetime.now().date()).days
                if diff < 0:
                    return "Overdue"
                if diff <= 3:
                    return "Due Soon"
                return "Active"
            except ValueError:
                continue
    if "return" in rs:
        return "Returned"
    return "Active"


def parse_library_html(html: str) -> dict[str, list[dict[str, Any]]]:
    """Parse issued books and optional borrow history tables from KLERP Library HTML."""
    soup = BeautifulSoup(html, "html.parser")
    issued_books: list[dict[str, Any]] = []
    history: list[dict[str, Any]] = []

    for table in soup.find_all("table"):
        headers = [clean_text(th.get_text()).lower() for th in table.find_all("th")]
        if not headers:
            first_tr = table.find("tr")
            if first_tr:
                headers = [clean_text(c.get_text()).lower() for c in first_tr.find_all(["th", "td"])]

        if not any(k in " ".join(headers) for k in ("book", "title", "accession", "due", "issue")):
            continue

        is_history_table = any("return" in h for h in headers) and not any("due" in h for h in headers)

        rows = table.find_all("tr")[1:]
        for tr in rows:
            cells = [clean_text(td.get_text()) for td in tr.find_all("td")]
            if not cells or len(cells) < 2:
                continue
            row_joined = " ".join(cells).lower()
            if "no results found" in row_joined or "no records" in row_joined:
                continue

            row_map: dict[str, str] = {}
            for idx, h in enumerate(headers):
                if idx < len(cells):
                    row_map[h] = cells[idx]

            def pick(*keys: str) -> str:
                for k in keys:
                    for h, val in row_map.items():
                        if k in h:
                            return val
                return ""

            title = pick("book title", "title", "book name", "book") or cells[1 if len(cells) > 1 else 0]
            author = pick("author")
            accession_no = pick("accession", "acc no", "book no", "barcode")
            issue_date = pick("issue date", "issued on", "issue")
            due_date = pick("due date", "due on", "due")
            return_date = pick("return date", "returned")
            fine_str = pick("fine", "penalty", "dues", "amount")
            raw_status = pick("status")
            fine_inr = _parse_amount(fine_str)

            item = {
                "title": title,
                "author": author or "—",
                "accession_no": accession_no or "—",
                "issue_date": issue_date or "—",
                "due_date": due_date or return_date or "—",
                "status": "Returned" if (is_history_table or return_date) else _compute_book_status(due_date, fine_inr, raw_status),
                "fine_inr": fine_inr,
            }
            if is_history_table or item["status"] == "Returned":
                history.append(item)
            else:
                issued_books.append(item)

    return {"issued_books": issued_books, "history": history}


def parse_nodue_html(html: str) -> list[dict[str, Any]]:
    """Parse No-Due clearance table from KLERP HTML."""
    soup = BeautifulSoup(html, "html.parser")
    nodue_rows: list[dict[str, Any]] = []

    for table in soup.find_all("table"):
        headers = [clean_text(th.get_text()).lower() for th in table.find_all("th")]
        if not headers:
            first_tr = table.find("tr")
            if first_tr:
                headers = [clean_text(c.get_text()).lower() for c in first_tr.find_all(["th", "td"])]

        if not any(k in " ".join(headers) for k in ("department", "nodue", "no due", "clearance", "status", "dues")):
            continue

        for tr in table.find_all("tr")[1:]:
            cells = [clean_text(td.get_text()) for td in tr.find_all("td")]
            if not cells or len(cells) < 2:
                continue
            row_joined = " ".join(cells).lower()
            if "no results found" in row_joined or "no records" in row_joined:
                continue

            row_map: dict[str, str] = {}
            for idx, h in enumerate(headers):
                if idx < len(cells):
                    row_map[h] = cells[idx]

            def pick(*keys: str) -> str:
                for k in keys:
                    for h, val in row_map.items():
                        if k in h:
                            return val
                return ""

            dept = pick("department", "section", "unit") or cells[1 if len(cells) > 1 and cells[0].isdigit() else 0]
            raw_status = pick("status", "clearance") or "Cleared"
            remarks = pick("remark", "reason", "comment") or "—"
            dues_str = pick("due", "fine", "amount")
            dues_inr = _parse_amount(dues_str)

            status_norm = "Pending" if ("pending" in raw_status.lower() or "due" in raw_status.lower() or dues_inr > 0) else "Cleared"
            nodue_rows.append(
                {
                    "department": dept,
                    "status": status_norm,
                    "remarks": remarks,
                    "dues_inr": dues_inr,
                }
            )

    return nodue_rows


async def _discover_sidebar_urls(client) -> tuple[list[str], list[str]]:
    lib_urls: list[str] = []
    nodue_urls: list[str] = []
    try:
        res = await client.get("index.php?r=site%2Findexindi")
        soup = BeautifulSoup(res.text, "html.parser")
        for a in soup.find_all("a", href=True):
            txt = clean_text(a.get_text()).lower()
            href = a["href"].strip()
            if not href or href.startswith("#") or "logout" in href.lower():
                continue
            if "nodue" in txt or "no-due" in txt or "nodue" in href.lower():
                nodue_urls.append(href.lstrip("/"))
            elif any(k in txt or k in href.lower() for k in ("library", "issued book", "circulation")):
                lib_urls.append(href.lstrip("/"))
    except Exception:
        pass
    return lib_urls + CANDIDATE_LIBRARY_URLS, nodue_urls + CANDIDATE_NODUE_URLS


async def fetch_library_and_nodue(client) -> dict[str, Any]:
    """Fetch Library issued books, history, and No-Due clearance concurrently."""
    lib_candidates, nodue_candidates = await _discover_sidebar_urls(client)

    async def _fetch_first_valid(urls: list[str], parser):
        for u in urls:
            try:
                res = await client.get(u)
                if res.status_code == 200 and "<table" in res.text.lower():
                    return parser(res.text)
            except Exception:
                continue
        return None

    lib_res, nodue_res = await asyncio.gather(
        _fetch_first_valid(lib_candidates, parse_library_html),
        _fetch_first_valid(nodue_candidates, parse_nodue_html),
    )

    issued_books = (lib_res or {}).get("issued_books", [])
    history = (lib_res or {}).get("history", [])
    nodue = nodue_res if isinstance(nodue_res, list) else []

    overdue_count = sum(1 for b in issued_books if b.get("status") == "Overdue")
    total_fine_inr = sum(float(b.get("fine_inr") or 0) for b in issued_books) + sum(
        float(n.get("dues_inr") or 0) for n in nodue
    )
    nodue_cleared = all(n.get("status") == "Cleared" for n in nodue) and total_fine_inr == 0

    return {
        "summary": {
            "issued_count": len(issued_books),
            "overdue_count": overdue_count,
            "total_fine_inr": round(total_fine_inr, 2),
            "nodue_cleared": nodue_cleared,
        },
        "issued_books": issued_books,
        "history": history,
        "nodue": nodue,
    }
