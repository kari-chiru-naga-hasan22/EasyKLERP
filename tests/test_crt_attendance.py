from __future__ import annotations

import asyncio
import json
import subprocess
import sys

import pytest

from api.scrapers.crt import (
    build_crt_payload,
    classify_day_pattern,
    detect_crt_menu,
    fetch_crt_attendance,
    group_rows_into_days,
    parse_crt_grid_page,
)


def _grid_html(summary: str, rows: list[tuple[int, str]], pager_pages: list[int] | None = None) -> str:
    trs = "\n".join(
        f'<tr data-key="{rid}"><td>{idx + 1}</td><td>{rid}</td><td>CRT</td><td>{st}</td></tr>'
        for idx, (rid, st) in enumerate(rows)
    )
    pager = ""
    if pager_pages:
        lis = "".join(
            f'<li><a href="/index.php?r=crt%2Fcrtattendance%2Findex&amp;page={p}">{p}</a></li>'
            for p in pager_pages
        )
        pager = f'<ul class="pagination">{lis}</ul>'
    return f"""
    <html><body>
      <div class="grid-view">
        <div class="summary">{summary}</div>
        <table>
          <thead><tr><th>#</th><th>Crsattdataiid</th><th>Course</th><th>Status</th></tr></thead>
          <tbody>{trs}</tbody>
        </table>
        {pager}
      </div>
    </body></html>
    """


class _FakeResponse:
    def __init__(self, text: str, status_code: int = 200, url: str = "https://newerp.kluniversity.in/index.php"):
        self.text = text
        self.status_code = status_code
        self.url = url


class _FakeClient:
    def __init__(self, pages: dict[str, str]):
        self.pages = pages
        self.calls: list[str] = []

    async def get(self, url: str):
        self.calls.append(url)
        for key, html in self.pages.items():
            if key in url:
                return _FakeResponse(html, url=url)
        return _FakeResponse("", status_code=404, url=url)


def test_detect_crt_menu_positive_and_negative():
    html_yes = """
    <nav>
      <a href="index.php?r=studentattendance%2Fstudentdailyattendance%2Fsearchgetinput">Attendance</a>
      <a href="index.php?r=crt%2Fstudentcrt%2Fattendance">CRT Attendance</a>
    </nav>
    """
    has_crt, path = detect_crt_menu(html_yes)
    assert has_crt is True
    assert path == "index.php?r=crt%2Fstudentcrt%2Fattendance"

    html_no = '<nav><a href="index.php?r=site%2Findex">Home</a></nav>'
    has_crt_no, path_no = detect_crt_menu(html_no)
    assert has_crt_no is False
    assert path_no == ""


def test_parse_single_page_16_items_and_zero_raw_ids():
    # Day 1: morning 58028.. (+127), afternoon 59500.. (+127)
    # Day 2: morning 71391.. (+127), afternoon 72800.. (+127)
    day1_m = [(58028 + i * 127, "P") for i in range(4)]
    day1_a = [(59500 + i * 127, "P") for i in range(4)]
    day2_m = [(71391 + i * 127, "P") for i in range(4)]
    day2_a = [(72800 + i * 127, "A") for i in range(4)]
    all_rows = day1_m + day1_a + day2_m + day2_a
    raw_ids = {rid for rid, _ in all_rows}

    html = _grid_html("Showing 1-16 of 16 items.", all_rows)
    total, per_page, parsed = parse_crt_grid_page(html)
    assert total == 16
    assert per_page == 16
    assert len(parsed) == 16

    payload = build_crt_payload(parsed)
    assert payload["registered"] is True
    assert payload["present_hours"] == 12
    assert payload["absent_hours"] == 4
    assert payload["total_hours"] == 16
    assert payload["total_days"] == 2
    assert payload["walkout_days"] == 1
    assert payload["overall_removal_risk"] == "high"
    assert payload["days"][0]["pattern"] == "clean"
    assert payload["days"][0]["removal_risk"] == "none"
    assert payload["days"][1]["pattern"] == "walkout"
    assert payload["days"][1]["removal_risk"] == "high"

    # Strict check: NO raw Crsattdataiid integer appears anywhere in serialized days/payload
    serialized_days = json.dumps(payload["days"])
    for rid in raw_ids:
        assert str(rid) not in serialized_days


def test_stride_grouping_incomplete_7_hour_day_does_not_bleed():
    # Day 1 has 7 hours (4 morning + 3 afternoon); Day 2 starts after a large ID jump
    day1_m = [(50000 + i * 127, "P") for i in range(4)]
    day1_a = [(51500 + i * 127, "P") for i in range(3)]
    day2_m = [(71391 + i * 127, "A") for i in range(4)]
    day2_a = [(72900 + i * 127, "P") for i in range(4)]

    days = group_rows_into_days(day1_m + day1_a + day2_m + day2_a)
    assert len(days) == 2
    assert len(days[0]["morning"]) + len(days[0]["afternoon"]) == 7
    assert days[0]["in_progress"] is False
    assert days[1]["morning"] == ["A", "A", "A", "A"]
    assert days[1]["afternoon"] == ["P", "P", "P", "P"]
    assert days[1]["pattern"] == "late_arrival"
    assert days[1]["removal_risk"] == "low"


def test_classify_all_removal_risk_patterns():
    assert classify_day_pattern(["P", "P", "P", "P", "P", "P", "P", "P"]) == ("clean", "none")
    assert classify_day_pattern(["A", "A", "A", "A", "A", "A", "A", "A"]) == ("full_day_absent", "low")
    assert classify_day_pattern(["A", "A", "P", "P", "P", "P", "P", "P"]) == ("late_arrival", "low")
    assert classify_day_pattern(["P", "P", "P", "P", "A", "A", "A", "A"]) == ("walkout", "high")
    # Partial live-day edge cases
    assert classify_day_pattern(["P", "P", "A", "A"]) == ("walkout", "high")
    assert classify_day_pattern(["A", "A"]) == ("full_day_absent", "low")


def test_fetch_unregistered_and_known_count_short_circuit():
    empty_html = '<div class="grid-view"><div class="empty">No results found.</div></div>'
    empty_client = _FakeClient({"crt": empty_html})
    res_empty = asyncio.run(fetch_crt_attendance(empty_client, "index.php?r=crt%2Fatt"))
    assert res_empty == {"registered": False}
    assert len(empty_client.calls) == 1

    # Multi-page (24 items, 20 per page)
    p1_rows = [(50000 + i * 127, "P") for i in range(20)]
    p2_rows = [(80000 + i * 127, "P") for i in range(4)]
    p1_html = _grid_html("Showing 1-20 of 24 items.", p1_rows, pager_pages=[2])
    p2_html = _grid_html("Showing 21-24 of 24 items.", p2_rows, pager_pages=[1, 2])

    # Short-circuit when known_count matches total (>20) -> 1 single request
    sc_client = _FakeClient({"page=2": p2_html, "r=crt": p1_html})
    res_sc = asyncio.run(fetch_crt_attendance(sc_client, "index.php?r=crt%2Fatt", known_count=24))
    assert res_sc == {"registered": True, "unchanged": True, "total_hours": 24}
    assert len(sc_client.calls) == 1

    # Full fetch when known_count differs -> fetches page 1 + page 2
    full_client = _FakeClient({"page=2": p2_html, "r=crt": p1_html})
    res_full = asyncio.run(fetch_crt_attendance(full_client, "index.php?r=crt%2Fatt", known_count=16))
    assert res_full["registered"] is True
    assert res_full["total_hours"] == 24
    assert len(full_client.calls) == 2


@pytest.mark.parametrize("mod", ["onnxruntime", "cv2", "numpy", "PIL", "ddddocr"])
def test_cold_import_excludes_heavy_ocr_modules(mod: str):
    code = f"import api.index, sys; assert {mod!r} not in sys.modules"
    proc = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True)
    assert proc.returncode == 0, f"{mod} was imported at startup: {proc.stderr}"
