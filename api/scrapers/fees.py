from __future__ import annotations

import asyncio
import re
from typing import Any
from urllib.parse import urljoin

from fastapi import HTTPException

from . import (
    KLERP_BASE_URL,
    clean_text,
    extract_csrf,
    extract_sidebar_links,
    fetch_paginated_grid,
    get_page,
    load_page,
    make_soup,
    parse_generic_table,
    safe_int,
)

MY_PAYMENTS_URL = "index.php?r=feepayments%2Fstudentfeeorderdetailsinfo%2Fmy_fee_orders"
DUES_URL = "index.php?r=nodues%2Fnoduesstudentdocumentsinfo%2Fmy_dues_fines_student"
GETCHILD_DETAILS_URL = "index.php?r=feepayments%2Fstudentfeeorderdetailsinfo%2Fgetchild_details"
GETCHILD_ISVAR_URL = "index.php?r=feepayments%2Fstudentfeeorderdetailsinfo%2Fgetchild_isvariable"


def parse_payment_option_text(text: str, category: str) -> dict[str, Any] | None:
    """
    Parse 'Payment For' option strings such as:
    - 'Condonation Fine-500'
    - 'Migration Fee-150'
    - 'OD Certification fee OL (National)-2000'
    - 'Photo Copy of Answer script-0'
    """
    cleaned = clean_text(text)
    if not cleaned or cleaned.lower().startswith("select"):
        return None
    match = re.match(r"^(.*?)-\s*(?:Rs\.?|₹)?\s*([\d,]+(?:\.\d+)?)\s*$", cleaned)
    if match:
        item_name = match.group(1).strip()
        price = safe_int(match.group(2))
        return {"category": category, "item": item_name, "price": price, "raw": cleaned}
    return {"category": category, "item": cleaned, "price": None, "raw": cleaned}


def extract_payment_for_dropdown(html: str, category: str) -> list[dict[str, Any]]:
    soup = make_soup(html)
    select = soup.find("select", {"id": "catid-2"})
    if select is None:
        for candidate in soup.find_all("select"):
            ident = f"{candidate.get('id', '')} {candidate.get('name', '')}".lower()
            if "payment" in ident or "feeitem" in ident or "catid" in ident:
                select = candidate
                break
    if select is None:
        return []

    items: list[dict[str, Any]] = []
    for opt in select.find_all("option"):
        parsed = parse_payment_option_text(opt.get_text(), category)
        if parsed:
            items.append(parsed)
    return items


def _named_columns(row: dict[str, str]) -> dict[str, str]:
    """Leave out the ERP's icon columns, which have no heading and no text."""
    return {k: v for k, v in row.items() if not re.match(r"col_\d+", k)}


def parse_fee_structure(html: str) -> list[dict[str, Any]]:
    """The semester, hostel, transport and fine tables, each under the heading the ERP gives it."""
    sections: list[dict[str, Any]] = []
    for idx, table in enumerate(make_soup(html).find_all("table")):
        headers, rows = parse_generic_table(table)
        if not rows:
            continue
        heading = table.find_previous("h4")
        title = clean_text(heading.get_text()) if heading else ""
        title = re.sub(r"\s+of\s+\d{6,}\s*$", "", title)
        title = re.sub(r"^Student\s+|\s+Details$", "", title)
        sections.append(
            {
                "title": title or f"Fee table {idx + 1}",
                "headers": [h for h in headers if h],
                "rows": [_named_columns(r) for r in rows],
            }
        )
    return sections


def parse_dues_summary(html: str) -> dict[str, str]:
    """The first table of the dues page: one column for each kind of fee."""
    table = make_soup(html).find("table")
    if table is None:
        return {}
    _, rows = parse_generic_table(table)
    return {k: v for k, v in (rows[0] if rows else {}).items() if v and not k.startswith("#")}


async def fetch_fees_overview(client) -> dict[str, Any]:
    """Strictly read-only: My Payments (paginated) + My SEM Fee Structure + Dues/Fines."""
    pay_html, dues_html = await asyncio.gather(
        get_page(client, MY_PAYMENTS_URL),
        load_page(client, DUES_URL),
    )

    # The menu link to My SEM Fee Structure carries a code that is different for every student
    fee_link = next(
        (
            link["href"]
            for link in extract_sidebar_links(pay_html)
            if "student_fee_dues" in link["href"] or "sem fee structure" in link["label"].lower()
        ),
        "",
    )

    async def _no_structure() -> None:
        return None

    payment_pages, structure_html = await asyncio.gather(
        fetch_paginated_grid(client, pay_html, max_pages=10),
        load_page(client, urljoin(f"{KLERP_BASE_URL}/", fee_link)) if fee_link else _no_structure(),
    )

    payments: list[dict[str, str]] = []
    for html in payment_pages:
        for table in make_soup(html).find_all("table"):
            _, rows = parse_generic_table(table)
            payments.extend(_named_columns(r) for r in rows)

    return {
        "payments": payments,
        "dues": parse_dues_summary(dues_html) if dues_html is not None else {},
        "sem_fee_structure": parse_fee_structure(structure_html) if structure_html is not None else [],
        "partial": not payment_pages.complete or dues_html is None or structure_html is None,
    }


async def fetch_global_fee_catalog(client) -> dict[str, Any]:
    """
    Discover all PAY - * sidebar links dynamically and concurrently extract every
    'Payment For' dropdown item + price (read-only; never submits payment orders).
    """
    sidebar_links = extract_sidebar_links(await get_page(client, MY_PAYMENTS_URL))
    failed: list[str] = []

    pay_links = [
        link for link in sidebar_links
        if re.match(r"\W*PAY\s*-", link["label"], re.IGNORECASE) or "idesc=" in link["href"]
    ]

    sem = asyncio.Semaphore(6)

    async def _scan_module(link: dict[str, str]) -> list[dict[str, Any]]:
        category = re.sub(r"^\W*PAY\s*-\s*", "", link["label"], flags=re.IGNORECASE).strip() or "Other"
        async with sem:
            try:
                res = await client.get(urljoin(f"{KLERP_BASE_URL}/", link["href"]))
                items = extract_payment_for_dropdown(res.text, category)
                if items:
                    return items

                # Handle DepDrop (e.g. Tuition Fee uses getchild_details + getchild_isvariable)
                soup = make_soup(res.text)
                csrf = extract_csrf(res.text)
                parent_sel = soup.find("select", {"id": "catid-1"}) or soup.find("select")
                if not parent_sel:
                    return []

                parent_vals = [
                    (o.get("value") or "").strip()
                    for o in parent_sel.find_all("option")
                    if (o.get("value") or "").strip()
                ][:4]

                dep_items: list[dict[str, Any]] = []
                for pval in parent_vals:
                    dep_res = await client.post(
                        GETCHILD_DETAILS_URL,
                        data={"_csrf": csrf, "depdrop_parents[]": pval},
                        headers={"X-Requested-With": "XMLHttpRequest"},
                    )
                    try:
                        payload = dep_res.json()
                    except Exception:
                        continue
                    for entry in payload.get("output", []) or []:
                        name = clean_text(entry.get("name", ""))
                        parsed = parse_payment_option_text(name, category)
                        if parsed:
                            if parsed["price"] is None and entry.get("id"):
                                var_res = await client.post(
                                    GETCHILD_ISVAR_URL,
                                    data={"_csrf": csrf, "id": entry["id"]},
                                    headers={"X-Requested-With": "XMLHttpRequest"},
                                )
                                try:
                                    vjson = var_res.json()
                                    if "amount" in vjson:
                                        parsed["price"] = safe_int(vjson["amount"])
                                except Exception:
                                    pass
                            dep_items.append(parsed)
                return dep_items
            except HTTPException:
                raise
            except Exception:
                failed.append(category)
                return []

    batches = await asyncio.gather(*[_scan_module(l) for l in pay_links])
    seen: set[tuple[str, str]] = set()
    catalog: list[dict[str, Any]] = []
    for batch in batches:
        for item in batch:
            key = (item["category"], item["item"])
            if key not in seen:
                seen.add(key)
                catalog.append(item)

    categories = sorted({item["category"] for item in catalog})
    return {"catalog": catalog, "categories": categories, "partial": bool(failed) or not catalog}
