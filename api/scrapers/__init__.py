from __future__ import annotations

import re
from typing import Any, Optional
from urllib.parse import urljoin

from bs4 import BeautifulSoup

KLERP_BASE_URL = "https://newerp.kluniversity.in"


def clean_text(value: Any) -> str:
    if value is None:
        return ""
    return re.sub(r"\s+", " ", str(value)).strip()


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
    soup = BeautifulSoup(html, "html.parser")
    inp = soup.find("input", {"name": "_csrf"})
    if inp and inp.has_attr("value"):
        return inp["value"]
    meta = soup.find("meta", {"name": "csrf-token"})
    if meta and meta.has_attr("content"):
        return meta["content"]
    return ""


def extract_select_options(html: str, name_or_id_substrings: list[str]) -> list[dict[str, str]]:
    soup = BeautifulSoup(html, "html.parser")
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
    soup = BeautifulSoup(html, "html.parser")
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


async def fetch_paginated_grid(
    client,
    first_html: str,
    max_pages: int = 12,
) -> list[str]:
    """Traverse Yii2 GridView ul.pagination links and collect all page HTMLs."""
    pages = [first_html]
    visited: set[str] = set()
    current_html = first_html

    for _ in range(max_pages - 1):
        soup = BeautifulSoup(current_html, "html.parser")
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
        res = await client.get(urljoin(f"{KLERP_BASE_URL}/", href))
        current_html = res.text
        pages.append(current_html)

    return pages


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

