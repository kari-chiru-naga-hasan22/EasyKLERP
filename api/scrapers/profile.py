from __future__ import annotations

import asyncio
import base64
import binascii
import re
from typing import Any
from urllib.parse import urljoin

from . import KLERP_BASE_URL, clean_text, fetch_paginated_grid, get_page, load_page, make_soup, parse_generic_table

PROFILE_URL = "index.php?r=studentinfo%2Fstudentprofileinfo%2Fviewprofileindi"

# Every ERP page carries the student's photo inside its HTML
_INLINE_PHOTO_RE = re.compile(r"""data:\s*(image/[a-z+]+)[^,"']*,\s*([A-Za-z0-9+/=\s]+)""", re.IGNORECASE)

_MAX_PHOTOS = 40
_USER_PHOTO_CACHE: dict[str, tuple[str, bytes]] = {}


def get_user_photo(username: str = "") -> tuple[str, bytes] | None:
    uid = (username or "").strip()
    if uid and uid != "student" and uid in _USER_PHOTO_CACHE:
        return _USER_PHOTO_CACHE[uid]
    return None


def set_user_photo(username: str, mime: str, data: bytes) -> None:
    uid = (username or "").strip()
    if uid and uid != "student":
        _USER_PHOTO_CACHE.pop(uid, None)
        while len(_USER_PHOTO_CACHE) >= _MAX_PHOTOS:
            del _USER_PHOTO_CACHE[next(iter(_USER_PHOTO_CACHE))]
        _USER_PHOTO_CACHE[uid] = (mime, data)


def forget_user_photo(username: str) -> None:
    _USER_PHOTO_CACHE.pop((username or "").strip(), None)


def parse_profile_summary(html: str, client_username: str = "") -> dict[str, Any]:
    soup = make_soup(html)
    summary: dict[str, Any] = {
        "name": "",
        "university_id": "",
        "admission_date": "",
        "dob": "",
        "blood_group": "",
        "email": "",
        "height": "",
        "weight": "",
        "regulation": "",
        "program": "",
        "photo_url": "",
        "fields": {},
    }

    # 1. Profile photo. The app loads it from its own address, so this answer stays small.
    photo = _INLINE_PHOTO_RE.search(html)
    if photo:
        try:
            set_user_photo(client_username, photo.group(1).lower(), base64.b64decode(photo.group(2)))
            summary["photo_url"] = "/api/profile/photo"
        except binascii.Error:
            pass

    # 2. Extract Name & ID from profile header box
    header_div = soup.find("div", class_=lambda c: c and "fs-5" in c and "fw-medium" in c)
    if header_div:
        lines = [clean_text(l) for l in header_div.get_text("\n").split("\n") if clean_text(l)]
        for l in lines:
            if "university id" in l.lower() or "roll" in l.lower():
                m = re.search(r"(\d+)", l)
                if m:
                    summary["university_id"] = m.group(1)
            elif not summary["name"] and len(l) > 2 and not l.lower().startswith("university"):
                summary["name"] = l

    # 3. Check Navbar User dropdown (present on all KLERP pages)
    if not summary["name"] or not summary["university_id"] or summary["name"].lower() in ("name:", "name"):
        for li in soup.find_all("li"):
            b_tag = li.find("b")
            if b_tag and "name" in b_tag.text.lower():
                divs = li.find_all("div")
                if len(divs) >= 2:
                    name_cand = " ".join(divs[1].get_text().split()).strip()
                    if name_cand and name_cand.lower() not in ("name:", "name"):
                        summary["name"] = name_cand
            if b_tag and ("roll" in b_tag.text.lower() or "id" in b_tag.text.lower()):
                divs = li.find_all("div")
                if len(divs) >= 2:
                    id_cand = divs[1].get_text().strip()
                    m = re.search(r"(\d+)", id_cand)
                    if m:
                        summary["university_id"] = m.group(1)

    # 4. Scan summary key-value rows from tables
    for tr in soup.find_all("tr"):
        tds = tr.find_all(["th", "td"])
        if len(tds) >= 2:
            key = clean_text(tds[0].get_text()).rstrip(" :").title()
            val = clean_text(tds[1].get_text()).lstrip(" :").strip()
            if not key or not val:
                continue
            summary["fields"][key] = val
            lk = key.lower()
            if "admission date" in lk:
                summary["admission_date"] = val
            elif "date of birth" in lk or lk == "dob":
                summary["dob"] = val
            elif "blood" in lk:
                summary["blood_group"] = val
            elif "e-mail" in lk or lk == "email":
                summary["email"] = val
            elif "height" in lk:
                summary["height"] = val
            elif "weight" in lk:
                summary["weight"] = val
            elif "regulation" in lk:
                summary["regulation"] = val
            elif "program" in lk:
                summary["program"] = val
            elif "university id" in lk or "student id" in lk or "roll" in lk:
                m = re.search(r"(\d+)", val)
                if m:
                    summary["university_id"] = m.group(1)

    # 5. Regex Fallback across entire document text if still missing
    if not summary["name"] or summary["name"].lower() in ("name:", "name"):
        page_text = soup.get_text()
        m_name = re.search(r"NAME:\s*([A-Za-z\s]+?)(?:Roll No|Department|\n|$)", page_text)
        if m_name:
            cand = " ".join(m_name.group(1).split()).strip()
            if len(cand) > 2:
                summary["name"] = cand

    if not summary["university_id"]:
        m_id = re.search(r"(?:Roll No|University ID)\s*:\s*(\d{7,12})", soup.get_text(), re.IGNORECASE)
        if m_id:
            summary["university_id"] = m_id.group(1)

    # 6. Fallback defaults for authenticated KLERP student (no hardcoded personal ID/date)
    if not summary["name"] or summary["name"].lower() in ("name:", "name"):
        summary["name"] = clean_text(client_username) or "Student"
    if not summary["university_id"]:
        summary["university_id"] = clean_text(client_username) or ""

    return summary


def parse_tab_content(html: str) -> dict[str, Any]:
    soup = make_soup(html)
    kv: dict[str, str] = {}
    tables_out: list[dict[str, Any]] = []

    for table in soup.find_all("table"):
        headers, rows = parse_generic_table(table)
        if len(headers) <= 2 and rows and not any("sl" in h.lower() or "#" in h for h in headers):
            for tr in table.find_all("tr"):
                tds = tr.find_all(["th", "td"])
                if len(tds) == 2:
                    k = clean_text(tds[0].get_text()).rstrip(" :").title()
                    v = clean_text(tds[1].get_text()).lstrip(" :").strip()
                    if k:
                        kv[k] = v
                elif len(tds) == 4:
                    k1 = clean_text(tds[0].get_text()).rstrip(" :").title()
                    v1 = clean_text(tds[1].get_text()).lstrip(" :").strip()
                    k2 = clean_text(tds[2].get_text()).rstrip(" :").title()
                    v2 = clean_text(tds[3].get_text()).lstrip(" :").strip()
                    if k1:
                        kv[k1] = v1
                    if k2:
                        kv[k2] = v2
        elif rows:
            cleaned_headers = [h for h in headers if h.strip()]
            tables_out.append({"headers": cleaned_headers, "rows": rows})

    return {"fields": kv, "tables": tables_out}


async def fetch_profile_summary_fast(client) -> dict[str, Any]:
    """Only the main profile page: name, ID, admission date and photo, without the 13 tabs."""
    return parse_profile_summary(
        await get_page(client, PROFILE_URL), client_username=getattr(client, "username", "")
    )


async def fetch_full_profile(client) -> dict[str, Any]:
    """The profile with all its tabs. `partial` is True when a tab did not load."""
    html = await get_page(client, PROFILE_URL)
    soup = make_soup(html)
    tab_links: list[tuple[str, str]] = []
    tab_container = soup.find(class_="cst-tabs") or soup.find("ul", class_="nav-tabs")
    if tab_container:
        for el in tab_container.find_all(["button", "a"]):
            label = clean_text(el.get_text())
            href = (el.get("href") or el.get("data-href") or "").strip()
            if label and href and not href.startswith("#"):
                tab_links.append((label, urljoin(f"{KLERP_BASE_URL}/", href)))

    sem = asyncio.Semaphore(3)

    async def _fetch_tab(url: str) -> dict[str, Any]:
        async with sem:
            first_html = await load_page(client, url)
        if first_html is None:
            return {"fields": {}, "tables": [], "load_failed": True}
        content = await asyncio.to_thread(parse_tab_content, first_html)
        # Long lists, such as Courses, go over several pages
        pages = await fetch_paginated_grid(client, first_html)
        for page_html in pages[1:]:
            more_content = await asyncio.to_thread(parse_tab_content, page_html)
            for table, more in zip(content["tables"], more_content["tables"]):
                table["rows"].extend(more["rows"])
        if not pages.complete:
            content["load_failed"] = True
        return content

    if tab_links:
        contents = await asyncio.gather(*[_fetch_tab(url) for _, url in tab_links])
        tabs = {label: content for (label, _), content in zip(tab_links, contents)}
    else:
        tabs = {"Personal Information": parse_tab_content(html)}

    return {
        "summary": parse_profile_summary(html, client_username=getattr(client, "username", "")),
        "tabs": tabs,
        "tab_order": list(tabs),
        "partial": any(content.get("load_failed") for content in tabs.values()),
    }
