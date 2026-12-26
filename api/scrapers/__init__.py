from __future__ import annotations

import asyncio
import logging
import math
import re
from typing import Any, Optional
from urllib.parse import urljoin

from bs4 import BeautifulSoup
from fastapi import HTTPException

from api.auth import is_login_page, page_error

logger = logging.getLogger(__name__)

KLERP_BASE_URL = "https://newerp.kluniversity.in"

try:
    import lxml  # noqa: F401
    _PARSER = "lxml"
except ImportError:
    _PARSER = "html.parser"


# Every ERP page repeats the profile photo inside its HTML: about 1 MB that only slows reading down.
_INLINE_IMAGE_RE = re.compile(r"""(=\s*(["']))\s*data:\s*image/[^"']*\2""", re.IGNORECASE)


def make_soup(html: str, keep_images: bool = False) -> BeautifulSoup:
    """Return a BeautifulSoup tree using fast lxml if available, else html.parser."""
    return BeautifulSoup(html if keep_images else _INLINE_IMAGE_RE.sub(r"\1\2", html), _PARSER)


def clean_text(value: Any) -> str:
    if value is None:
        return ""
    text = re.sub(r"\s+", " ", str(value)).strip()
    # The ERP prints "(not set)" where it has nothing to show
    return "" if text == "(not set)" else text


def ensure_authenticated_html(html: str, final_url: str = "") -> str:
    """Detect mid-session KLERP logouts that return HTTP 200 with login page HTML."""
    if html and is_login_page(html, final_url):
        raise HTTPException(
            status_code=401,
            detail="Your ERP session ended. Sign in again to continue.",
        )
    return html


async def get_page(client, url: str) -> str:
    """HTML of a page the answer cannot do without."""
    res = await client.get(url)
    if getattr(res, "status_code", 200) != 200:
        logger.warning("HTTP %s for %s", res.status_code, url[:120])
        raise page_error()
    return ensure_authenticated_html(res.text, str(getattr(res, "url", "")))


async def load_page(client, url: str) -> Optional[str]:
    """
    HTML of a page that adds to the main answer, or None when the ERP did not return it, so the caller
    can mark its answer as partial. An ended session is still raised, because nothing else would load.
    """
    try:
        return await get_page(client, url)
    except HTTPException:
        raise
    except Exception as exc:
        logger.warning("Could not load %s: %r", url[:120], exc)
        return None


class GridPages(list):
    """The HTML pages of one ERP table. `complete` is False when some of them did not load."""

    complete = True


def safe_int(value: Any, default: int = 0) -> int:
    text = clean_text(value).replace(",", "").replace("%", "")
    match = re.search(r"-?\d+", text)
    if not match:
        return default
    try:
        return int(match.group(0))
    except ValueError:
        return default


def safe_float(value: Any, default: float = 0.0) -> float:
    text = clean_text(value).replace(",", "").replace("%", "")
    match = re.search(r"-?\d+(?:\.\d+)?", text)
    if not match:
        return default
    try:
        return float(match.group(0))
    except ValueError:
        return default


def extract_csrf(html: str) -> str:
    soup = make_soup(html)
    inp = soup.find("input", {"name": "_csrf"})
    if inp and inp.has_attr("value"):
        return inp["value"]
    meta = soup.find("meta", {"name": "csrf-token"})
    if meta and meta.has_attr("content"):
        return meta["content"]
    return ""


async def post_search_form(client, url: str, form_url: str, csrf: str, fields: dict[str, str]):
    """Send one of the ERP's search forms, which only read data. Any page's CSRF token works for all of them."""
    return await client.post(
        url,
        data={"_csrf": csrf, **{f"DynamicModel[{name}]": value for name, value in fields.items()}},
        headers={
            "X-CSRF-Token": csrf,
            "X-Requested-With": "XMLHttpRequest",
            "Referer": f"{KLERP_BASE_URL}/{form_url}",
        },
    )


def extract_select_options(html: str, name_or_id_substrings: list[str]) -> list[dict[str, str]]:
    soup = make_soup(html)
    target = None
    for select in soup.find_all("select"):
        ident = f"{select.get('id', '')} {select.get('name', '')}".lower()
        if any(sub.lower() in ident for sub in name_or_id_substrings):
            target = select
            break
    if target is None:
        return []

    options: list[dict[str, str]] = []
    for opt in target.find_all("option"):
        val = (opt.get("value") or "").strip()
        label = clean_text(opt.get_text())
        if not val or label.lower().startswith("select"):
            continue
        options.append({"id": val, "label": label})
    return options


def extract_sidebar_links(html: str) -> list[dict[str, str]]:
    """Extract dynamic sidebar hrefs (including encrypted idesc/id tokens)."""
    soup = make_soup(html)
    links: list[dict[str, str]] = []
    seen: set[str] = set()
    for a in soup.find_all("a", href=True):
        href = a["href"].strip()
        label = clean_text(a.get_text())
        if not href or href.startswith("#") or href.startswith("javascript"):
            continue
        if href in seen:
            continue
        seen.add(href)
        links.append({"label": label, "href": href})
    return links


def parse_generic_table(table) -> tuple[list[str], list[dict[str, str]]]:
    headers: list[str] = []
    thead = table.find("thead")
    if thead:
        header_row = thead.find("tr")
        if header_row:
            headers = [clean_text(th.get_text()) for th in header_row.find_all(["th", "td"])]
    if not headers:
        first_tr = table.find("tr")
        if first_tr:
            headers = [clean_text(c.get_text()) for c in first_tr.find_all(["th", "td"])]

    rows: list[dict[str, str]] = []
    tbody = table.find("tbody") or table
    for tr in tbody.find_all("tr"):
        if tr.find("th") and not tr.find("td"):
            continue
        tds = tr.find_all("td")
        if not tds:
            continue
        if len(tds) == 1 and ("no results found" in clean_text(tds[0].get_text()).lower()):
            continue
        row: dict[str, str] = {}
        for idx, td in enumerate(tds):
            key = headers[idx] if idx < len(headers) and headers[idx] else f"col_{idx}"
            row[key] = clean_text(td.get_text())
            link = td.find("a", href=True)
            if link:
                row[f"{key}_href"] = link["href"].strip()
        rows.append(row)
    return headers, rows


def extract_grid_page_urls(first_html: str, max_pages: int = 12) -> list[str]:
    """
    Inspect Page 1 for Yii2 GridView pagination.
    Returns list of full URLs for pages 2..N in order, or empty list if cannot be safely determined.
    """
    soup = make_soup(first_html)
    pager = soup.find("ul", class_="pagination")
    if not pager:
        return []

    page_urls: dict[int, str] = {}
    sample_url = ""

    page_param_re = re.compile(r"([?&][^=&]*page=)(\d+)", re.IGNORECASE)

    for li in pager.find_all("li"):
        classes = li.get("class") or []
        if "disabled" in classes:
            continue
        a = li.find("a", href=True)
        if not a:
            continue
        href = a["href"].strip()
        if not href or href == "#":
            continue

        sample_url = href
        txt = a.get_text().strip()
        if txt.isdigit():
            page_urls[int(txt)] = href
        elif "last" in classes:
            m = page_param_re.search(href)
            if m:
                page_urls[int(m.group(2))] = href

    # Also check .summary e.g. "Showing 1-20 of 47 items."
    summary_el = soup.find(class_=lambda c: c and "summary" in c)
    total_items = 0
    per_page = 20
    if summary_el:
        summary_text = summary_el.get_text()
        m_range = re.search(r"(\d+)\s*[-–]\s*(\d+)", summary_text)
        m_total = re.search(r"of\s+(\d+)", summary_text, re.IGNORECASE)
        if m_range:
            start_i = int(m_range.group(1))
            end_i = int(m_range.group(2))
            per_page = max(1, end_i - start_i + 1)
        if m_total:
            total_items = int(m_total.group(1))

    total_pages = 1
    if total_items > 0:
        total_pages = math.ceil(total_items / per_page)
    elif page_urls:
        total_pages = max(page_urls.keys())

    total_pages = min(total_pages, max_pages)
    if total_pages <= 1:
        return []

    has_page_param = bool(page_param_re.search(sample_url))
    target_urls: list[str] = []

    for p in range(2, total_pages + 1):
        if p in page_urls:
            target_urls.append(urljoin(f"{KLERP_BASE_URL}/", page_urls[p]))
        elif has_page_param:
            new_url = page_param_re.sub(r"\g<1>" + str(p), sample_url, count=1)
            target_urls.append(urljoin(f"{KLERP_BASE_URL}/", new_url))
        else:
            return []

    return target_urls


async def fetch_paginated_grid(
    client,
    first_html: str,
    max_pages: int = 12,
) -> GridPages:
    """
    Traverse Yii2 GridView ul.pagination links.
    Fetches pages 2..N in parallel, or one after the other if pagination is non-standard.
    """
    target_urls = extract_grid_page_urls(first_html, max_pages=max_pages)
    if target_urls:
        sem = asyncio.Semaphore(6)

        async def _fetch_page(u: str) -> Optional[str]:
            async with sem:
                return await load_page(client, u) or await load_page(client, u)

        fetched = await asyncio.gather(*[_fetch_page(u) for u in target_urls])
        pages = GridPages([first_html, *(p for p in fetched if p is not None)])
        pages.complete = all(p is not None for p in fetched)
        return pages

    # Robust sequential traversal fallback
    pages = GridPages([first_html])
    visited: set[str] = set()
    current_html = first_html

    for _ in range(max_pages - 1):
        soup = make_soup(current_html)
        pager = soup.find("ul", class_="pagination")
        if not pager:
            break
        next_li = pager.find("li", class_="next")
        if not next_li or "disabled" in (next_li.get("class") or []):
            break
        a = next_li.find("a", href=True)
        if not a:
            break
        href = a["href"].strip()
        if not href or href in visited or href == "#":
            break
        visited.add(href)
        next_html = await load_page(client, urljoin(f"{KLERP_BASE_URL}/", href))
        if next_html is None:
            pages.complete = False
            break
        current_html = next_html
        pages.append(current_html)

    return pages


def parse_course_names(html: str) -> dict[str, str]:
    """Course code -> name from any ERP table that has both columns."""
    names: dict[str, str] = {}
    for table in make_soup(html).find_all("table"):
        headers, rows = parse_generic_table(table)
        by_norm = {re.sub(r"[^a-z]", "", h.lower()): h for h in headers}
        code_key = by_norm.get("coursecode")
        name_key = by_norm.get("coursedesc") or by_norm.get("coursename")
        if not code_key or not name_key:
            continue
        for row in rows:
            code = row.get(code_key, "").upper()
            if code and row.get(name_key):
                names[code] = row[name_key]
    return names


FALLBACK_ACADEMIC_YEARS = [
    {"id": "29", "label": "2026-2027"},
    {"id": "19", "label": "2025-2026"},
    {"id": "16", "label": "2024-2025"},
    {"id": "15", "label": "2023-2024"},
]

FALLBACK_SEMESTERS = [
    {"id": "1", "label": "Odd Sem"},
    {"id": "2", "label": "Even Sem"},
    {"id": "3", "label": "Summer Term"},
    {"id": "4", "label": "Term3"},
]

COURSE_NAMES = {
    "24EDS3101A": "ADVANCED EMBEDDED SYSTEMS",
    "24CS03EF": "VISUAL PROGRAMMING",
    "24SDEC06": "EMBEDDED DESIGN",
    "24EC3112": "DISCRETE TIME SIGNAL PROCESSING",
    "24SC2006": "OBJECT ORIENTED PROGRAMMING",
    "24EC2229F": "WIRELESS SENSOR NETWORKS",
    "24CC3026": "EMBEDDED SYSTEM APPLICATION & IOT PROGRAMMING - L1",
    "24EC2210": "NETWORK PROTOCOLS AND SECURITY",
    "24EC2208": "DIGITAL COMMUNICATION",
    "24EC2209": "ELECTROMAGNETIC WAVES AND TRANSMISSION LINES",
    "24EC2211": "VLSI DESIGN",
    "24SDEC02": "MACHINE LEARNING WITH PYTHON PROGRAMMING",
    "24CS01EF": "PYTHON FULL STACK DEVELOPMENT",
    "24IN2223F": "EMBEDDED SYSTEMS PROGRAMMING AND RTOS FOUNDATIONS",
    "24SP2114": "VOLLEYBALL",
    "23UC0014": "GLOBAL LOGIC BUILDING CONTEST PRACTICUM",
    "24CC3005": "ARTIFICIAL INTELLIGENCE AND MACHINE LEARNING USING PYTHON",
    "24EC2106": "PROCESSORS AND CONTROLLERS",
    "24EC2105": "SIGNALS AND COMMUNICATION SYSTEMS",
    "24EC2104": "ANALOG ELECTRONIC CIRCUIT DESIGN",
    "24SDEC01": "ELECTRONIC SYSTEM DESIGN",
    "24CS02EF": "DATA STRUCTURES & ALGORITHMS",
    "24AD2001": "DESIGN THINKING & INNOVATION",
    "23MT2007": "PROBABILITY & STOCHASTIC PROCESSES",
    "CRTCODL1V1": "CAMPUS RECRUITMENT TRAINING - LOGIC BUILDING",
    "23UC0013": "SKILLING FOR ENGINEERS",
    "24UC0022": "COMMUNICATION SKILLS",
    "24MT1002": "DISCRETE MATHEMATICS",
    "23SC1101": "COMPUTATIONAL THINKING FOR STRUCTURED DESIGN",
    "24EC1101": "FUNDAMENTALS OF IOT AND SENSORS",
    "23UC0026": "HUMAN VALUES & PROFESSIONAL ETHICS",
    "24UC1102": "LANGUAGE SKILLS FOR ENGINEERS",
}

