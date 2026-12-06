from api.scrapers.timetable import (
    extract_course_code,
    extract_slot_ltps,
    parse_timetable_html,
)


def test_extract_course_code_and_ltps():
    assert extract_course_code("24EC3112-L-S-52-MA-R204") == "24EC3112"
    assert extract_slot_ltps("24EC3112-L-S-52-MA-R204") == "L"

    assert extract_course_code("24EC3112 - P - S-52-B") == "24EC3112"
    assert extract_slot_ltps("24EC3112 - P - S-52-B") == "P"

    assert extract_course_code("24SC2006 (L)") == "24SC2006"
    assert extract_slot_ltps("24SC2006 (L)") == "L"

    assert extract_course_code("24SC2006 (P)") == "24SC2006"
    assert extract_slot_ltps("24SC2006 (P)") == "P"

    assert extract_course_code("24CS03EF - S - S-12") == "24CS03EF"
    assert extract_slot_ltps("24CS03EF - S - S-12") == "S"

    assert extract_slot_ltps("24EDS3101A-T-S-10") == "T"


def test_parse_timetable_html_colspan_and_merge():
    html = """
    <table>
      <thead>
        <tr><th>Day</th><th>P1</th><th>P2</th><th>P3</th><th>P4</th></tr>
      </thead>
      <tbody>
        <tr>
          <td>MON</td>
          <td colspan="2">24EC3112 - P - S-52-B - R204</td>
          <td>24SC2006 (L)</td>
          <td>-</td>
        </tr>
        <tr>
          <td>TUE</td>
          <td>24EC3112-L-S-52-MA-R204</td>
          <td>24EC3112-L-S-52-MA-R204</td>
          <td>24CS03EF-S-S-1-R101</td>
          <td>FREE</td>
        </tr>
      </tbody>
    </table>
    """
    parsed = parse_timetable_html(html)
    mon = parsed["weekly"]["MON"]
    assert len(mon) == 2
    assert mon[0]["course_code"] == "24EC3112"
    assert mon[0]["ltps"] == "P"
    assert mon[0]["period_start"] == 1
    assert mon[0]["period_end"] == 2
    assert mon[0]["periods"] == 2

    assert mon[1]["course_code"] == "24SC2006"
    assert mon[1]["ltps"] == "L"
    assert mon[1]["period_start"] == 3
    assert mon[1]["periods"] == 1

    tue = parsed["weekly"]["TUE"]
    assert len(tue) == 2
    assert tue[0]["course_code"] == "24EC3112"
    assert tue[0]["ltps"] == "L"
    assert tue[0]["periods"] == 2
    assert tue[1]["course_code"] == "24CS03EF"
    assert tue[1]["ltps"] == "S"
    assert tue[1]["periods"] == 1


def test_canonical_period_timings_p1_to_p11():
    from api.scrapers.timetable import KL_PERIOD_TIMES

    expected = {
        1: ("07:10", "08:00"),
        2: ("08:00", "08:50"),
        3: ("09:20", "10:10"),
        4: ("10:10", "11:00"),
        5: ("11:10", "12:00"),
        6: ("12:00", "12:50"),
        7: ("13:00", "13:50"),
        8: ("13:50", "14:40"),
        9: ("14:40", "15:30"),
        10: ("15:50", "16:40"),
        11: ("16:40", "17:30"),
    }
    assert KL_PERIOD_TIMES == expected
