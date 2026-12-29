from __future__ import annotations

import asyncio
import math
import re
import statistics
from typing import Any, Optional
from urllib.parse import parse_qsl, urlencode, urljoin, urlparse, urlunparse

from lxml import html as lxml_html

from . import KLERP_BASE_URL, clean_text, get_page, load_page

DEFAULT_CRT_ATTENDANCE_PATH = "index.php?r=crt%2Fcrtattendance%2Findex"

_SUMMARY_TOTAL_RE = re.compile(r"of\s+([\d,]+)\s+item", re.IGNORECASE)
_SUMMARY_RANGE_RE = re.compile(r"(\d+)\s*[-–]\s*(\d+)\s+of", re.IGNORECASE)
_INT_RE = re.compile(r"\b(\d{4,10})\b")
_STATUS_RE = re.compile(r"^(P|A|PRESENT|ABSENT)$", re.IGNORECASE)


def _normalize_crt_href(href: str) -> str:
    raw = (href or "").strip()
    if not raw or raw.startswith("#") or raw.lower().startswith("javascript"):
        return ""
    if raw.startswith("http://") or raw.startswith("https://"):
        parsed = urlparse(raw)
        if parsed.netloc.lower() != "newerp.kluniversity.in":
            return ""
        path = parsed.path.lstrip("/")
        return f"{path}?{parsed.query}" if parsed.query else path
    return raw.lstrip("/")


def detect_crt_menu(html_text: str) -> tuple[bool, str]:
    """
    Fast zero-BS4 check using lxml.html to detect whether the KL ERP left sidebar
    includes a CRT -> Attendance link. Returns (has_crt_menu, relative_path).
    """
    if not html_text or "crt" not in html_text.lower():
        return False, ""
    try:
        doc = lxml_html.fromstring(html_text)
    except Exception:
        return False, ""

    fallback_path = ""
    for a in doc.xpath("//a[@href]"):
        href = (a.get("href") or "").strip()
        if not href or href.startswith("#") or href.lower().startswith("javascript"):
            continue
        href_low = href.lower()
        text_low = clean_text(a.text_content()).lower()

        if "crt" in href_low and "attendance" in href_low:
            norm = _normalize_crt_href(href)
            if norm:
                return True, norm
        if "crt" in text_low and "attendance" in text_low:
            norm = _normalize_crt_href(href)
            if norm:
                return True, norm
        if not fallback_path and re.search(r"r=crt\b|r=crt%", href_low) and "timetable" not in href_low:
            if "att" in href_low or "att" in text_low:
                fallback_path = _normalize_crt_href(href)

    if fallback_path:
        return True, fallback_path
    return False, ""


def _parse_summary(doc) -> tuple[int, int]:
    """Return (total_items, per_page) from Yii2 GridView .summary element."""
    summaries = doc.xpath("//*[contains(concat(' ', normalize-space(@class), ' '), ' summary ')]")
    if not summaries:
        return -1, 20
    text = clean_text(summaries[0].text_content())
    if not text:
        return -1, 20
    m_total = _SUMMARY_TOTAL_RE.search(text)
    if not m_total:
        return -1, 20
    total = int(m_total.group(1).replace(",", ""))
    per_page = 20
    m_range = _SUMMARY_RANGE_RE.search(text)
    if m_range:
        start_i = int(m_range.group(1))
        end_i = int(m_range.group(2))
        if end_i >= start_i:
            per_page = end_i - start_i + 1
    return total, per_page


def _normalize_status(raw: str) -> Optional[str]:
    txt = clean_text(raw).upper()
    m = _STATUS_RE.match(txt)
    if not m:
        return None
    token = m.group(1)
    if token.startswith("P"):
        return "P"
    if token.startswith("A"):
        return "A"
    return None


def parse_crt_grid_page(html_text: str) -> tuple[int, int, list[tuple[int, str]]]:
    """
    Parse one Yii2 GridView page of CRT -> Attendance using lxml.html only.
    Returns (total_items, per_page, [(crsattdataiid, 'P'|'A'), ...]).
    """
    if not html_text:
        return 0, 20, []
    doc = lxml_html.fromstring(html_text)
    total, per_page = _parse_summary(doc)

    # Empty grid check
    empty_nodes = doc.xpath("//*[contains(concat(' ', normalize-space(@class), ' '), ' empty ')]")
    if total == 0 or (total == -1 and empty_nodes and "no results" in clean_text(empty_nodes[0].text_content()).lower()):
        return 0, per_page, []

    rows: list[tuple[int, str]] = []
    tables = doc.xpath("//div[contains(@class,'grid-view')]//table") or doc.xpath("//table")
    for table in tables:
        headers = [clean_text(th.text_content()).lower() for th in table.xpath(".//thead//th")]
        status_idx: Optional[int] = None
        id_idx: Optional[int] = None
        for idx, h in enumerate(headers):
            if status_idx is None and any(k in h for k in ("status", "att", "present")):
                status_idx = idx
            if id_idx is None and any(k in h for k in ("crsattdataiid", "attdata", "id")):
                id_idx = idx

        trs = table.xpath(".//tbody//tr") or table.xpath(".//tr[td]")
        for tr in trs:
            tds = tr.xpath("./td")
            if not tds:
                continue
            if len(tds) == 1 and "no results" in clean_text(tds[0].text_content()).lower():
                continue

            row_id: Optional[int] = None
            data_key = (tr.get("data-key") or "").strip()
            if data_key.isdigit():
                row_id = int(data_key)
            elif id_idx is not None and id_idx < len(tds):
                m_id = _INT_RE.search(clean_text(tds[id_idx].text_content()))
                if m_id:
                    row_id = int(m_id.group(1))
            if row_id is None:
                for td in tds[:2]:
                    raw = clean_text(td.text_content())
                    if raw.isdigit() and len(raw) >= 4:
                        row_id = int(raw)
                        break

            status: Optional[str] = None
            if status_idx is not None and status_idx < len(tds):
                status = _normalize_status(tds[status_idx].text_content())
            if status is None:
                for td in tds:
                    cand = _normalize_status(td.text_content())
                    if cand is not None:
                        status = cand
                        break

            if row_id is not None and status is not None:
                rows.append((row_id, status))
        if rows:
            break

    if total == -1:
        total = len(rows)
    return total, per_page, rows


def _build_page_urls(first_html: str, base_path: str, total: int, per_page: int, max_pages: int = 15) -> list[str]:
    if total <= per_page or per_page <= 0:
        return []
    total_pages = min(math.ceil(total / per_page), max_pages)
    if total_pages <= 1:
        return []

    doc = lxml_html.fromstring(first_html)
    page_hrefs: dict[int, str] = {}
    sample_href = ""
    page_param_re = re.compile(r"([?&][^=&]*page=)(\d+)", re.IGNORECASE)

    for a in doc.xpath("//ul[contains(@class,'pagination')]//a[@href]"):
        href = (a.get("href") or "").strip()
        if not href or href == "#":
            continue
        sample_href = href
        txt = clean_text(a.text_content())
        if txt.isdigit():
            page_hrefs[int(txt)] = href

    urls: list[str] = []
    for p in range(2, total_pages + 1):
        if p in page_hrefs:
            urls.append(urljoin(f"{KLERP_BASE_URL}/", page_hrefs[p]))
        elif sample_href and page_param_re.search(sample_href):
            rewritten = page_param_re.sub(r"\g<1>" + str(p), sample_href, count=1)
            urls.append(urljoin(f"{KLERP_BASE_URL}/", rewritten))
        else:
            full = urljoin(f"{KLERP_BASE_URL}/", base_path)
            parsed = urlparse(full)
            qs = parse_qsl(parsed.query, keep_blank_values=True)
            qs = [(k, v) for k, v in qs if k.lower() != "page"]
            qs.append(("page", str(p)))
            urls.append(urlunparse(parsed._replace(query=urlencode(qs))))
    return urls


def classify_day_pattern(hours: list[str]) -> tuple[str, str]:
    """
    Classify a CRT day's ordered P/A sequence into (pattern, removal_risk).
    - all P                     -> ('clean', 'none')
    - all A                     -> ('full_day_absent', 'low')
    - leading A's then all P    -> ('late_arrival', 'low')
    - any P followed by any A   -> ('walkout', 'high')
    """
    if not hours:
        return "clean", "none"
    has_p = "P" in hours
    has_a = "A" in hours
    if has_p and not has_a:
        return "clean", "none"
    if has_a and not has_p:
        return "full_day_absent", "low"
    first_p = hours.index("P")
    last_a = len(hours) - 1 - hours[::-1].index("A")
    if first_p > last_a:
        return "late_arrival", "low"
    return "walkout", "high"


def group_rows_into_days(rows: list[tuple[int, str]]) -> list[dict[str, Any]]:
    """
    Sort rows ascending by internal Crsattdataiid, split into half-day sessions
    using median stride detection, pair consecutive [morning, afternoon] sessions
    into CRT days (max 8 hrs/day), and strip all raw IDs from the output.
    """
    if not rows:
        return []

    # Deduplicate by internal id while preserving order, then sort ascending
    by_id: dict[int, str] = {}
    for rid, status in rows:
        by_id[int(rid)] = status
    ordered = sorted(by_id.items(), key=lambda pair: pair[0])

    # Compute stride-based session splits
    diffs = [ordered[i][0] - ordered[i - 1][0] for i in range(1, len(ordered))]
    small_diffs = [d for d in diffs if 0 < d < 500]
    if small_diffs:
        base_step = statistics.median(small_diffs)
        split_threshold = max(500.0, 3.0 * float(base_step))
        sessions: list[list[str]] = [[ordered[0][1]]]
        for i in range(1, len(ordered)):
            gap = ordered[i][0] - ordered[i - 1][0]
            if gap > split_threshold:
                sessions.append([ordered[i][1]])
            else:
                sessions[-1].append(ordered[i][1])
    else:
        # Completely non-uniform strides: fall back to fixed 8-row day chunks
        statuses = [s for _, s in ordered]
        sessions = [statuses[i : i + 8] for i in range(0, len(statuses), 8)]

    # Pair consecutive [morning, afternoon] sessions into days (max 8 hrs/day)
    raw_days: list[tuple[list[str], list[str]]] = []
    idx = 0
    while idx < len(sessions):
        cur = sessions[idx]
        if len(cur) > 8:
            # Oversized single session: chunk cleanly into 8-hr days
            for offset in range(0, len(cur), 8):
                chunk = cur[offset : offset + 8]
                raw_days.append((chunk[:4], chunk[4:8]))
            idx += 1
            continue

        if idx + 1 < len(sessions) and len(cur) <= 4 and len(cur) + len(sessions[idx + 1]) <= 8:
            nxt = sessions[idx + 1]
            raw_days.append((cur, nxt))
            idx += 2
        else:
            raw_days.append((cur[:4], cur[4:8]))
            idx += 1

    days_out: list[dict[str, Any]] = []
    total_days = len(raw_days)
    for d_idx, (morning, afternoon) in enumerate(raw_days):
        seq = [*morning, *afternoon]
        pattern, risk = classify_day_pattern(seq)
        in_progress = (d_idx == total_days - 1) and (len(seq) < 8)
        # Never expose raw Crsattdataiid integers anywhere in the serialized day object
        days_out.append(
            {
                "day_number": d_idx + 1,
                "morning": list(morning),
                "afternoon": list(afternoon),
                "pattern": pattern,
                "removal_risk": risk,
                "in_progress": in_progress,
            }
        )

    return days_out


def build_crt_payload(rows: list[tuple[int, str]]) -> dict[str, Any]:
    if not rows:
        return {"registered": False}

    days = group_rows_into_days(rows)
    present_hours = sum(1 for d in days for s in (*d["morning"], *d["afternoon"]) if s == "P")
    absent_hours = sum(1 for d in days for s in (*d["morning"], *d["afternoon"]) if s == "A")
    total_hours = present_hours + absent_hours
    if total_hours == 0:
        return {"registered": False}

    percentage = round((present_hours / total_hours) * 100.0, 1)
    walkout_days = sum(1 for d in days if d["pattern"] == "walkout")
    low_risk_absent_days = sum(1 for d in days if d["pattern"] in ("full_day_absent", "late_arrival"))

    return {
        "registered": True,
        "unchanged": False,
        "present_hours": present_hours,
        "absent_hours": absent_hours,
        "total_hours": total_hours,
        "percentage": percentage,
        "total_days": len(days),
        "walkout_days": walkout_days,
        "low_risk_absent_days": low_risk_absent_days,
        "overall_removal_risk": "high" if walkout_days > 0 else "low",
        "days": days,
    }


async def fetch_crt_attendance(
    client,
    crt_path: str = "",
    known_count: Optional[int] = None,
) -> dict[str, Any]:
    """
    Fetch CRT -> Attendance lazily from KL ERP using lxml.html only.
    Supports incremental `known_count` short-circuit (1 HTTP request when unchanged).
    """
    path = _normalize_crt_href(crt_path) or DEFAULT_CRT_ATTENDANCE_PATH
    first_html = await get_page(client, path)
    total, per_page, first_rows = parse_crt_grid_page(first_html)

    if total == 0:
        return {"registered": False}

    if known_count is not None and known_count == total and total > per_page:
        return {
            "registered": True,
            "unchanged": True,
            "total_hours": total,
        }

    all_rows = list(first_rows)
    page_urls = _build_page_urls(first_html, path, total, per_page)
    if page_urls:
        sem = asyncio.Semaphore(3)

        async def _fetch_one(u: str) -> Optional[str]:
            async with sem:
                return await load_page(client, u)

        extra_pages = await asyncio.gather(*[_fetch_one(u) for u in page_urls])
        for p_html in extra_pages:
            if not p_html:
                continue
            _, _, p_rows = parse_crt_grid_page(p_html)
            all_rows.extend(p_rows)

    return build_crt_payload(all_rows)
