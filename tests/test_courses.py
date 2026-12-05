import asyncio
from types import SimpleNamespace

from api.scrapers.courses import (
    fetch_courses_and_internals,
    parse_exact_credits,
    parse_handout_evaluation_plan,
)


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


def test_parse_handout_evaluation_plan_and_resolve_minus_one():
    dtsp_handout_html = """
    <html><body>
      <table>
        <tr><th colspan="4">EVALUATION PLAN:</th></tr>
        <tr><th>Evaluation Type</th><th>Evaluation Component</th><th>Weightage/Marks</th><th>Value</th></tr>
        <tr>
          <td rowspan="4">In Semester Formative Evaluation Total= 24 %</td>
          <td rowspan="2">ALM</td>
          <td>Weightage</td>
          <td>8</td>
        </tr>
        <tr><td>Max Marks</td><td>40</td></tr>
        <tr>
          <td rowspan="2">Home Assignment and Textbook</td>
          <td>Weightage</td>
          <td>16</td>
        </tr>
        <tr><td>Max Marks</td><td>100</td></tr>
        <tr>
          <td rowspan="2">In Semester Summative Evaluation Total= 36 %</td>
          <td rowspan="2">Semester in Exam-I</td>
          <td>Weightage</td>
          <td>36</td>
        </tr>
        <tr><td>Max Marks</td><td>50</td></tr>
        <tr>
          <td rowspan="4">End Semester Summative Evaluation Total= 40 %</td>
          <td rowspan="2">End Semester Exam</td>
          <td>Weightage</td>
          <td>24</td>
        </tr>
        <tr><td>Max Marks</td><td>100</td></tr>
        <tr>
          <td rowspan="2">Lab End Semester Exam</td>
          <td>Weightage</td>
          <td>16</td>
        </tr>
        <tr><td>Max Marks</td><td>100</td></tr>
      </table>
    </body></html>
    """
    plan = parse_handout_evaluation_plan(dtsp_handout_html)
    assert plan["internal_max"] == 60.0
    assert plan["external_max"] == 40.0
    by_name = {c["name"]: c for c in plan["components"]}
    assert by_name["ALM"]["weightage"] == 8.0
    assert by_name["ALM"]["max_marks"] == 40.0
    assert by_name["End Semester Exam"]["category"] == "external"
    assert by_name["End Semester Exam"]["weightage"] == 24.0

    wsn_handout_html = dtsp_handout_html.replace("<td>40</td>", "<td>100</td>", 1)

    handouts_list_html = """
    <html><body><table>
      <tr><th>#</th><th>Code</th><th>Name</th><th>S</th><th>F</th><th>H</th></tr>
      <tr><td>1</td><td>24EC3112</td><td>DTSP</td><td>S1</td><td>F1</td><td>Prof A</td><td><a href="/handout?id=dtsp">View</a></td></tr>
      <tr><td>2</td><td>24EC2229F</td><td>WSN</td><td>S1</td><td>F1</td><td>Prof B</td><td><a href="/handout?id=wsn">View</a></td></tr>
    </table></body></html>
    """
    internals_list_html = """
    <html><body><table>
      <tr><th>#</th><th>Y</th><th>S</th><th>Code</th><th>Name</th><th>Components</th></tr>
      <tr><td>1</td><td>29</td><td>1</td><td>24EC3112</td><td>DTSP</td><td><a href="/int?id=dtsp_alm">ALM</a></td></tr>
      <tr><td>2</td><td>29</td><td>1</td><td>24EC2229F</td><td>WSN</td><td><a href="/int?id=wsn_alm">ALM</a></td></tr>
    </table></body></html>
    """
    dtsp_alm_html = """
    <html><body><table>
      <tr><th>Max Marks</th><th>Weight</th><th>CO1</th><th>CO2</th><th>CO3</th><th>CO4</th><th>Total Marks</th><th>Weighted Marks</th></tr>
      <tr><td>-1</td><td>-1</td><td>10</td><td>10</td><td>10</td><td>9</td><td>-1</td><td>-1</td></tr>
    </table></body></html>
    """
    wsn_alm_html = """
    <html><body><table>
      <tr><th>Max Marks</th><th>Weight</th><th>CO1</th><th>CO2</th><th>CO3</th><th>CO4</th><th>Total Marks</th><th>Weighted Marks</th></tr>
      <tr><td>-1</td><td>-1</td><td>18</td><td>25</td><td>25</td><td>25</td><td>-1</td><td>-1</td></tr>
    </table></body></html>
    """

    class FakeClient:
        async def get(self, url: str):
            if "handout?id=dtsp" in url:
                return SimpleNamespace(status_code=200, text=dtsp_handout_html)
            if "handout?id=wsn" in url:
                return SimpleNamespace(status_code=200, text=wsn_handout_html)
            if "int?id=dtsp_alm" in url:
                return SimpleNamespace(status_code=200, text=dtsp_alm_html)
            if "int?id=wsn_alm" in url:
                return SimpleNamespace(status_code=200, text=wsn_alm_html)
            return SimpleNamespace(status_code=200, text="<html><body></body></html>")

        async def post(self, url: str, data=None, headers=None):
            if "getstudentcourseshandoutsbyid" in url:
                return SimpleNamespace(status_code=200, text=handouts_list_html)
            if "getstudentinternalmarks" in url:
                return SimpleNamespace(status_code=200, text=internals_list_html)
            return SimpleNamespace(status_code=200, text="<html><body></body></html>")

    res = asyncio.run(fetch_courses_and_internals(FakeClient(), year_id="29", sem_id="1"))
    courses = {c["course_code"]: c for c in res["courses"]}
    dtsp_alm = courses["24EC3112"]["components"][0]
    assert dtsp_alm["total_marks"] == 39.0
    assert dtsp_alm["max_marks"] == 40.0
    assert dtsp_alm["weight"] == 8.0
    assert dtsp_alm["weighted_marks"] == 7.8
    assert dtsp_alm["source"] == "handout"
    assert dtsp_alm["max_marks_source"] == "handout"
    assert dtsp_alm["weightage_source"] == "handout"
    assert courses["24EC3112"]["evaluation_plan"]["internal_max"] == 60.0
    assert courses["24EC3112"]["evaluation_plan"]["external_max"] == 40.0

    wsn_alm = courses["24EC2229F"]["components"][0]
    assert wsn_alm["total_marks"] == 93.0
    assert wsn_alm["max_marks"] == 100.0
    assert wsn_alm["weight"] == 8.0
    assert wsn_alm["weighted_marks"] == 7.44
    assert wsn_alm["source"] == "handout"
    assert wsn_alm["max_marks_source"] == "handout"


def test_fuzzy_match_disambiguation_and_co_max_inference():
    from api.scrapers.courses import _match_handout_component, _infer_max_marks_from_cos

    plan_comps = [
        {"name": "Semester in Exam-I", "category": "internal", "weightage": 14.0, "max_marks": 50.0},
        {"name": "Home Assignment and Textbook", "category": "internal", "weightage": 6.0, "max_marks": 40.0},
        {"name": "Lab End Semester Exam", "category": "external", "weightage": 16.0, "max_marks": 100.0},
    ]
    # Exam-II must NOT match Exam-I
    assert _match_handout_component("Semester in Exam-II", plan_comps) is None
    # Lab In Semester must NOT match Lab End Semester
    assert _match_handout_component("Lab In Semester Exam", plan_comps) is None
    # '&' matches 'and'
    matched = _match_handout_component("Home Assignment & Textbook", plan_comps)
    assert matched is not None and matched["max_marks"] == 40.0

    # Conservative CO-based inference when no handout exists: 4 COs <= 10 -> 40.0 (NOT 100)
    inferred = _infer_max_marks_from_cos([
        {"co": "CO1", "marks": 10.0},
        {"co": "CO2", "marks": 10.0},
        {"co": "CO3", "marks": 10.0},
        {"co": "CO4", "marks": 9.0},
    ])
    assert inferred == 40.0


