import asyncio
from types import SimpleNamespace

from api.scrapers.courses import fetch_courses_and_internals, parse_exact_credits


def test_parse_exact_credits_preserves_decimals_and_zero():
    assert parse_exact_credits("4") == 4.0
    assert parse_exact_credits("4.5") == 4.5
    assert parse_exact_credits("1.5") == 1.5
    assert parse_exact_credits("0") == 0.0
    assert parse_exact_credits("0.0") == 0.0
    assert parse_exact_credits(0) == 0.0
    assert parse_exact_credits(4.5) == 4.5
    assert parse_exact_credits("-") is None
    assert parse_exact_credits("N/A") is None
    assert parse_exact_credits("") is None
    assert parse_exact_credits(None) is None


def test_fetch_courses_preserves_fractional_and_zero_credits():
    handouts_html = """
    <html><body>
      <select id="dynamicmodel-academicyear"><option value="29" selected>2026-2027</option></select>
      <select id="dynamicmodel-semester"><option value="1" selected>Odd Sem</option></select>
      <table>
        <tr><th>#</th><th>Course Code</th><th>Course Name</th><th>Credits</th><th>Section</th><th>Faculty</th><th>Handout</th></tr>
        <tr><td>1</td><td>24CS101</td><td>Algorithms</td><td>4.5</td><td>S1</td><td>Prof A</td><td><a href="/handout?id=1">View</a></td></tr>
        <tr><td>2</td><td>24UC001</td><td>Mandatory Seminar</td><td>0</td><td>S1</td><td>Prof B</td><td><a href="/handout?id=2">View</a></td></tr>
        <tr><td>3</td><td>24EC202</td><td>Embedded</td><td>-</td><td>S1</td><td>Prof C</td><td><a href="/handout?id=3">View</a></td></tr>
      </table>
    </body></html>
    """
    handout_3_html = """
    <html><body>
      <table>
        <tr><th>Course Code</th><td>24EC202</td></tr>
        <tr><th>Credits</th><td>1.5</td></tr>
      </table>
    </body></html>
    """

    class FakeClient:
        async def get(self, url: str):
            if "handout?id=3" in url:
                return SimpleNamespace(status_code=200, text=handout_3_html)
            if "getstudentcourseshandouts" in url:
                return SimpleNamespace(status_code=200, text=handouts_html)
            return SimpleNamespace(status_code=200, text="<html><body></body></html>")

        async def post(self, url: str, data=None, headers=None):
            if "getstudentcourseshandoutsbyid" in url:
                return SimpleNamespace(status_code=200, text=handouts_html)
            return SimpleNamespace(status_code=200, text="<html><body></body></html>")

    res = asyncio.run(fetch_courses_and_internals(FakeClient(), year_id="29", sem_id="1"))
    by_code = {c["course_code"]: c for c in res["courses"]}
    assert by_code["24CS101"]["credits"] == 4.5
    assert by_code["24UC001"]["credits"] == 0.0
    assert by_code["24EC202"]["credits"] == 1.5
