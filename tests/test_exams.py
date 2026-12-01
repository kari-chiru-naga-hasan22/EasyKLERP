import asyncio
from types import SimpleNamespace

from api.scrapers import extract_grid_page_urls, fetch_paginated_grid
from api.scrapers.exams import (
    _collect_seating_rows,
    fetch_exams_bundle,
    parse_seating_table,
)


def test_parse_seating_table_handles_headers_and_blank_seat():
    html = """
    <div class="grid-view">
      <div class="summary">Showing 1-2 of 2 items.</div>
      <table>
        <thead>
          <tr>
            <th>#</th>
            <th>Academic Year</th>
            <th>Exam Date</th>
            <th>Exam Type</th>
            <th>Exam Slot</th>
            <th>Course Code</th>
            <th>COurse Name</th>
            <th>Room No</th>
            <th>Seat No</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>1</td>
            <td>2026-2027</td>
            <td>12-11-2026</td>
            <td>In-Sem 2</td>
            <td>FN (09:30-11:00)</td>
            <td>24CS2101</td>
            <td>Data Structures</td>
            <td>C-402</td>
            <td></td>
          </tr>
          <tr>
            <td>2</td>
            <td>2026-2027</td>
            <td>25-11-2026</td>
            <td>End Sem</td>
            <td>AN (13:30-16:30)</td>
            <td>24EC2103</td>
            <td>Digital Logic</td>
            <td>R-105</td>
            <td>B-14</td>
          </tr>
        </tbody>
      </table>
    </div>
    """
    rows = parse_seating_table(html)
    assert len(rows) == 2
    assert rows[0]["course_code"] == "24CS2101"
    assert rows[0]["course_name"] == "Data Structures"
    assert rows[0]["exam_date"] == "12-11-2026"
    assert rows[0]["slot"] == "FN (09:30-11:00)"
    assert rows[0]["exam_type"] == "In-Sem 2"
    assert rows[0]["room_no"] == "C-402"
    assert rows[0]["seat_no"] == ""
    assert rows[1]["seat_no"] == "B-14"


def test_parse_seating_table_skips_empty_grid_message():
    html = """
    <div class="grid-view">
      <table>
        <thead><tr><th>Course Code</th><th>Room No</th></tr></thead>
        <tbody><tr><td colspan="2" class="empty">No results found.</td></tr></tbody>
      </table>
    </div>
    """
    assert parse_seating_table(html) == []


def test_collect_seating_rows_sorts_newest_first_and_deduplicates():
    page1 = """
    <div class="grid-view">
      <table>
        <thead><tr><th>Exam Date</th><th>Exam Slot</th><th>Course Code</th><th>Room No</th></tr></thead>
        <tbody>
          <tr><td>05-10-2026</td><td>FN</td><td>24CS101</td><td>C-101</td></tr>
          <tr><td>19-11-2026</td><td>AN</td><td>24CS102</td><td>C-202</td></tr>
        </tbody>
      </table>
    </div>
    """
    page2 = """
    <div class="grid-view">
      <table>
        <thead><tr><th>Exam Date</th><th>Exam Slot</th><th>Course Code</th><th>Room No</th></tr></thead>
        <tbody>
          <tr><td>19-11-2026</td><td>AN</td><td>24CS102</td><td>C-202</td></tr>
          <tr><td>28-11-2026</td><td>FN</td><td>24CS103</td><td>M-303</td></tr>
        </tbody>
      </table>
    </div>
    """
    rows = _collect_seating_rows([page1, page2])
    assert [r["course_code"] for r in rows] == ["24CS103", "24CS102", "24CS101"]


def test_extract_grid_page_urls_supports_dp_page_param():
    html = """
    <div class="grid-view">
      <div class="summary">Showing 1-20 of 55 items.</div>
      <ul class="pagination">
        <li class="prev disabled"><span>&laquo;</span></li>
        <li class="active"><a href="/index.php?r=examsection%2Fstud_my_seating_plan&amp;dp-1-page=1">1</a></li>
        <li><a href="/index.php?r=examsection%2Fstud_my_seating_plan&amp;dp-1-page=2">2</a></li>
        <li class="next"><a href="/index.php?r=examsection%2Fstud_my_seating_plan&amp;dp-1-page=2">&raquo;</a></li>
      </ul>
    </div>
    """
    urls = extract_grid_page_urls(html, max_pages=10)
    assert len(urls) == 2
    assert "dp-1-page=2" in urls[0]
    assert "dp-1-page=3" in urls[1]
    assert "examsection%2Fstud_my_seating_plan" in urls[1]


def test_fetch_paginated_grid_sequential_fallback_on_non_200():
    page1 = """
    <div class="grid-view">
      <table><tbody><tr><td>Row1</td></tr></tbody></table>
      <ul class="pagination">
        <li class="active"><a href="/index.php?r=test&amp;custom=1">1</a></li>
        <li class="next"><a href="/index.php?r=test&amp;custom=2">&raquo;</a></li>
      </ul>
    </div>
    """
    page2 = """
    <div class="grid-view">
      <table><tbody><tr><td>Row2</td></tr></tbody></table>
      <ul class="pagination">
        <li class="next disabled"><span>&raquo;</span></li>
      </ul>
    </div>
    """

    class FakeClient:
        async def get(self, url: str):
            if "custom=2" in url:
                return SimpleNamespace(status_code=200, text=page2)
            return SimpleNamespace(status_code=500, text="error")

    pages = asyncio.run(fetch_paginated_grid(FakeClient(), page1, max_pages=5))
    assert len(pages) == 2
    assert "Row2" in pages[1]


def test_fetch_exams_bundle_returns_seating_when_other_tab_fails():
    seat_html = """
    <div class="grid-view">
      <table>
        <thead><tr><th>Exam Date</th><th>Exam Slot</th><th>Course Code</th><th>Room No</th></tr></thead>
        <tbody>
          <tr><td>01-12-2026</td><td>FN</td><td>24CS301</td><td>S-101</td></tr>
        </tbody>
      </table>
    </div>
    """

    class FakeClient:
        async def get(self, url: str):
            if "stud_my_seating_plan" in url:
                return SimpleNamespace(status_code=200, text=seat_html)
            if "view_my_answer_scripts" in url:
                raise RuntimeError("network timeout")
            return SimpleNamespace(status_code=200, text="<html><body></body></html>")

    bundle = asyncio.run(fetch_exams_bundle(FakeClient()))
    assert len(bundle["seating"]) == 1
    assert bundle["seating"][0]["course_code"] == "24CS301"
    assert bundle["answer_scripts"] == []
