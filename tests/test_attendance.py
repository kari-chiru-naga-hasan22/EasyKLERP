import asyncio
from types import SimpleNamespace

from api.scrapers.attendance import (
    calculate_bunk_and_recovery,
    calculate_subject_mode_metrics,
    fetch_today_attendance_status,
    parse_attendance_table,
    parse_course_register_html,
)


def test_verified_no_tcbr_seven_subjects():
    # Dataset 1 (zero TCBR across all 7 verified live courses)
    cases = [
        ([{"ltps": "L", "conducted": 22, "attended": 20, "absent": 2, "tcbr": 0, "fr_date": "N"},
          {"ltps": "P", "conducted": 26, "attended": 22, "absent": 4, "tcbr": 0, "fr_date": "N"}], 89),
        ([{"ltps": "L", "conducted": 33, "attended": 30, "absent": 3, "tcbr": 0, "fr_date": "N"},
          {"ltps": "P", "conducted": 30, "attended": 26, "absent": 4, "tcbr": 0, "fr_date": "N"}], 90),
        ([{"ltps": "L", "conducted": 31, "attended": 27, "absent": 4, "tcbr": 0, "fr_date": "N"},
          {"ltps": "P", "conducted": 24, "attended": 20, "absent": 4, "tcbr": 0, "fr_date": "N"},
          {"ltps": "S", "conducted": 28, "attended": 20, "absent": 8, "tcbr": 0, "fr_date": "N"}], 84),
        ([{"ltps": "L", "conducted": 48, "attended": 42, "absent": 6, "tcbr": 0, "fr_date": "N"},
          {"ltps": "T", "conducted": 13, "attended": 11, "absent": 2, "tcbr": 0, "fr_date": "N"},
          {"ltps": "P", "conducted": 30, "attended": 26, "absent": 4, "tcbr": 0, "fr_date": "N"}], 87),
        ([{"ltps": "L", "conducted": 15, "attended": 15, "absent": 0, "tcbr": 0, "fr_date": "N"},
          {"ltps": "S", "conducted": 56, "attended": 44, "absent": 12, "tcbr": 0, "fr_date": "N"}], 90),
        ([{"ltps": "L", "conducted": 39, "attended": 36, "absent": 3, "tcbr": 0, "fr_date": "N"},
          {"ltps": "P", "conducted": 28, "attended": 20, "absent": 8, "tcbr": 0, "fr_date": "N"}], 87),
        ([{"ltps": "S", "conducted": 30, "attended": 20, "absent": 10, "tcbr": 0, "fr_date": "N"}], 67),
    ]
    for comps, expected_pct in cases:
        res = calculate_subject_mode_metrics(comps, "official")
        assert res["percentage"] == expected_pct


def test_verified_tcbr_official_and_all_tcbr_modes():
    # Dataset 2 (with TCBR and mixed Fr Date Y/N across all 7 verified courses)
    oop = [
        {"ltps": "L", "conducted": 38, "attended": 29, "absent": 2, "tcbr": 7, "fr_date": "Y"},
        {"ltps": "P", "conducted": 28, "attended": 22, "absent": 0, "tcbr": 6, "fr_date": "N"},
        {"ltps": "S", "conducted": 20, "attended": 14, "absent": 2, "tcbr": 4, "fr_date": "N"},
    ]
    assert calculate_subject_mode_metrics(oop, "official")["percentage"] == 87
    assert calculate_subject_mode_metrics(oop, "all_tcbr")["percentage"] == 95
    assert calculate_subject_mode_metrics(oop, "raw")["percentage"] == 77

    vp = [
        {"ltps": "L", "conducted": 39, "attended": 28, "absent": 2, "tcbr": 9, "fr_date": "Y"},
        {"ltps": "P", "conducted": 28, "attended": 18, "absent": 4, "tcbr": 6, "fr_date": "N"},
    ]
    assert calculate_subject_mode_metrics(vp, "official")["percentage"] == 85
    assert calculate_subject_mode_metrics(vp, "all_tcbr")["percentage"] == 91

    iot = [
        {"ltps": "S", "conducted": 30, "attended": 26, "absent": 0, "tcbr": 4, "fr_date": "N"},
    ]
    assert calculate_subject_mode_metrics(iot, "official")["percentage"] == 87
    assert calculate_subject_mode_metrics(iot, "all_tcbr")["percentage"] == 100

    wsn = [
        {"ltps": "L", "conducted": 26, "attended": 20, "absent": 0, "tcbr": 6, "fr_date": "Y"},
        {"ltps": "P", "conducted": 22, "attended": 16, "absent": 0, "tcbr": 6, "fr_date": "Y"},
    ]
    assert calculate_subject_mode_metrics(wsn, "official")["percentage"] == 100

    dtsp = [
        {"ltps": "L", "conducted": 33, "attended": 21, "absent": 3, "tcbr": 9, "fr_date": "Y"},
        {"ltps": "P", "conducted": 30, "attended": 20, "absent": 4, "tcbr": 6, "fr_date": "Y"},
    ]
    assert calculate_subject_mode_metrics(dtsp, "official")["percentage"] == 87

    aes = [
        {"ltps": "L", "conducted": 50, "attended": 36, "absent": 2, "tcbr": 12, "fr_date": "Y"},
        {"ltps": "T", "conducted": 14, "attended": 10, "absent": 1, "tcbr": 3, "fr_date": "Y"},
        {"ltps": "P", "conducted": 30, "attended": 18, "absent": 6, "tcbr": 6, "fr_date": "Y"},
    ]
    assert calculate_subject_mode_metrics(aes, "official")["percentage"] == 91

    ed = [
        {"ltps": "L", "conducted": 14, "attended": 11, "absent": 0, "tcbr": 3, "fr_date": "Y"},
        {"ltps": "S", "conducted": 50, "attended": 34, "absent": 6, "tcbr": 10, "fr_date": "Y"},
    ]
    assert calculate_subject_mode_metrics(ed, "official")["percentage"] == 93


def test_bunk_and_recovery_math():
    # 2800 / 2800 = 100% -> skipping 5 lectures gives 2800/3300 = 84.85% -> ceil 85%
    res = calculate_bunk_and_recovery(2800, 2800, 100, target_pct=85)
    assert res["skippable"] == 5
    assert res["recover"] == 0

    # Below 75%: 500/750 = 66.67% (ceil 67%), weight=25
    rec = calculate_bunk_and_recovery(500, 750, 25, target_pct=75)
    assert rec["skippable"] == 0
    assert rec["recover"] > 0


def test_parse_attendance_html_fixture():
    html = """
    <select id="dynamicmodel-academicyear">
      <option value="">Select</option>
      <option value="16">2026-2027</option>
    </select>
    <select id="dynamicmodel-semesterid">
      <option value="1">Odd Sem</option>
    </select>
    <table>
      <thead><tr><th>#</th><th>Coursecode</th><th>Coursedesc</th><th>Ltps</th><th>Section</th><th>Year</th><th>Semester</th><th>Fr Date</th><th>Total Conducted</th><th>Total Attended</th><th>Total Absent</th><th>Tcbr</th><th>Percentage</th><th>Attendance Register</th></tr></thead>
      <tbody>
        <tr><td>1</td><td>24SC2006</td><td>OBJECT ORIENTED PROGRAMMING</td><td>L</td><td>S-59-MA</td><td>2026-2027</td><td>Odd Sem</td><td>Y</td><td>38</td><td>29</td><td>2</td><td>7</td><td>94%</td><td><a href="/reg/1">Register</a></td></tr>
        <tr><td>2</td><td>24SC2006</td><td>OBJECT ORIENTED PROGRAMMING</td><td>P</td><td>S-59-B</td><td>2026-2027</td><td>Odd Sem</td><td>N</td><td>28</td><td>22</td><td>0</td><td>6</td><td>79%</td><td><a href="/reg/2">Register</a></td></tr>
        <tr><td>3</td><td>24SC2006</td><td>OBJECT ORIENTED PROGRAMMING</td><td>S</td><td>S-59-B</td><td>2026-2027</td><td>Odd Sem</td><td>N</td><td>20</td><td>14</td><td>2</td><td>4</td><td>70%</td><td><a href="/reg/3">Register</a></td></tr>
      </tbody>
    </table>
    """
    parsed = parse_attendance_table(html)
    assert len(parsed["subjects"]) == 1
    subj = parsed["subjects"][0]
    assert subj["modes"]["official"]["percentage"] == 87
    assert subj["modes"]["all_tcbr"]["percentage"] == 95
    assert parsed["options"]["academic_years"][0]["id"] == "16"


def test_parse_course_register_html_and_today_status():
    html = """
    <html><body>
      <table>
        <thead>
          <tr>
            <th>#</th>
            <th>08/08/26 H 10</th>
            <th>04/12/26 H 8</th>
            <th>04/12/26 H 9</th>
            <th>04/12/26 H 10</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>1</td>
            <td>P</td>
            <td>P</td>
            <td>A</td>
            <td>-</td>
          </tr>
        </tbody>
      </table>
    </body></html>
    """
    entries = parse_course_register_html(html)
    assert len(entries) == 4
    assert entries[0] == {"date": "2026-08-08", "hour": 10, "status": "P"}
    assert entries[1] == {"date": "2026-12-04", "hour": 8, "status": "P"}
    assert entries[2] == {"date": "2026-12-04", "hour": 9, "status": "A"}
    assert entries[3] == {"date": "2026-12-04", "hour": 10, "status": "-"}

    class FakeClient:
        async def get(self, url: str):
            return SimpleNamespace(status_code=200, text=html)

    statuses = asyncio.run(
        fetch_today_attendance_status(
            FakeClient(),
            [
                {"key": "24EC2229F:P", "register_url": "index.php?r=reg&id=1"},
                {"key": "24CS101:L", "register_url": ""},
            ],
            "2026-12-04",
        )
    )
    assert statuses["24EC2229F:P"] == [
        {"hour": 8, "status": "P"},
        {"hour": 9, "status": "A"},
    ]
    assert statuses["24CS101:L"] == []

    # Empty date returns [] cleanly
    empty_statuses = asyncio.run(
        fetch_today_attendance_status(
            FakeClient(),
            [{"key": "24EC2229F:P", "register_url": "index.php?r=reg&id=1"}],
            "2026-12-25",
        )
    )
    assert empty_statuses["24EC2229F:P"] == []
