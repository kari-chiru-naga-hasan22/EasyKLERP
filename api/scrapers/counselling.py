from __future__ import annotations

from typing import Any

from bs4 import BeautifulSoup

from . import parse_generic_table

COUNSELLING_URL = "index.php?r=studentinfo%2Fstudentcouncellingdairy%2Fcounselling_diary_stuview"


async def fetch_counselling(client) -> dict[str, Any]:
    res = await client.get(COUNSELLING_URL)
    soup = BeautifulSoup(res.text, "html.parser")
    entries: list[dict[str, str]] = []
    for table in soup.find_all("table"):
        _, rows = parse_generic_table(table)
        entries.extend(rows)
    return {"entries": entries}
