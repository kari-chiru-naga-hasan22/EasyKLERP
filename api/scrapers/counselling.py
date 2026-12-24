from __future__ import annotations

from typing import Any

from . import fetch_paginated_grid, get_page, make_soup, parse_generic_table

COUNSELLING_URL = "index.php?r=studentinfo%2Fstudentcouncellingdairy%2Fcounselling_diary_stuview"


async def fetch_counselling(client) -> dict[str, Any]:
    # The ERP shows 20 entries a page, so later ones are only on the next pages
    pages = await fetch_paginated_grid(client, await get_page(client, COUNSELLING_URL))
    entries: list[dict[str, str]] = []
    for html in pages:
        for table in make_soup(html).find_all("table"):
            _, rows = parse_generic_table(table)
            entries.extend(rows)
    return {"entries": entries, "partial": not pages.complete}
