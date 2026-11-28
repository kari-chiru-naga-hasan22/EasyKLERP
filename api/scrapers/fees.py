from __future__ import annotations

import asyncio
import re
from typing import Any
from urllib.parse import urljoin

from bs4 import BeautifulSoup

from . import (
    KLERP_BASE_URL,
    clean_text,
    extract_csrf,
    extract_sidebar_links,
    fetch_paginated_grid,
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
    soup = BeautifulSoup(html, "html.parser")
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


async def fetch_fees_overview(client) -> dict[str, Any]:
    """Strictly read-only: My Payments (paginated) + My SEM Fee Structure + Dues/Fines."""
    pay_res, dues_res = await asyncio.gather(
        client.get(MY_PAYMENTS_URL),
        client.get(DUES_URL),
        return_exceptions=True,
    )
    pay_html = pay_res.text if not isinstance(pay_res, Exception) else ""
    dues_html = dues_res.text if not isinstance(dues_res, Exception) else ""

    sidebar_links = extract_sidebar_links(pay_html) if pay_html else []

    # Paginate My Payments
    payment_pages = await fetch_paginated_grid(client, pay_html, max_pages=10) if pay_html else []
    payments: list[dict[str, str]] = []
    for html in payment_pages:
        soup = BeautifulSoup(html, "html.parser")
        for table in soup.find_all("table"):
            _, rows = parse_generic_table(table)
            payments.extend(rows)

    # Locate dynamic encrypted My SEM Fee Structure link
    fee_structure_tables: list[dict[str, Any]] = []
    sem_fee_href = ""
    for link in sidebar_links:
        if "student_fee_dues" in link["href"] or "sem fee structure" in link["label"].lower():
            sem_fee_href = link["href"]
            break

    if sem_fee_href:
        try:
            struct_res = await client.get(urljoin(f"{KLERP_BASE_URL}/", sem_fee_href))
            soup = BeautifulSoup(struct_res.text, "html.parser")
            for idx, table in enumerate(soup.find_all("table")):
                headers, rows = parse_generic_table(table)
                if rows:
                    caption = ""
                    prev_heading = table.find_previous(["h3", "h4", "h5", "div"])
                    if prev_heading:
                        caption = clean_text(prev_heading.get_text())[:80]
                    fee_structure_tables.append(
                        {"title": caption or f"Fee Table {idx + 1}", "headers": headers, "rows": rows}
                    )
        except Exception:
            pass

    # Parse Dues & Fines
    dues_dict: dict[str, str] = {}
    if dues_html:
        soup_d = BeautifulSoup(dues_html, "html.parser")
        tables_d = soup_d.find_all("table")
        if tables_d:
            headers_d = [clean_text(th.get_text()) for th in tables_d[0].find_all(["th", "td"])]
            rows_d = tables_d[0].find_all("tr")
            if len(rows_d) > 1:
                vals_d = [clean_text(td.get_text()) for td in rows_d[1].find_all("td")]
                for h, v in zip(headers_d, vals_d):
                    if h and v and not h.startswith("#"):
                        dues_dict[h] = v

    return {
        "payments": payments,
        "dues": dues_dict,
        "sem_fee_structure": fee_structure_tables,
    }


async def fetch_global_fee_catalog(client) -> dict[str, Any]:
    """
    Discover all PAY - * sidebar links dynamically and concurrently extract every
    'Payment For' dropdown item + price (read-only; never submits payment orders).
    """
    home_res = await client.get(MY_PAYMENTS_URL)
    sidebar_links = extract_sidebar_links(home_res.text)

    pay_links = [
        link for link in sidebar_links
        if link["label"].upper().startswith("PAY -") or "idesc=" in link["href"]
    ]

    sem = asyncio.Semaphore(6)

    async def _scan_module(link: dict[str, str]) -> list[dict[str, Any]]:
        category = re.sub(r"^PAY\s*-\s*", "", link["label"], flags=re.IGNORECASE).strip() or "Other"
        async with sem:
            try:
                res = await client.get(urljoin(f"{KLERP_BASE_URL}/", link["href"]))
                items = extract_payment_for_dropdown(res.text, category)
                if items:
                    return items

                # Handle DepDrop (e.g. Tuition Fee uses getchild_details + getchild_isvariable)
                soup = BeautifulSoup(res.text, "html.parser")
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
            except Exception:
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
    return {"catalog": catalog, "categories": categories}
