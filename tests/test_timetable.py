from api.scrapers.timetable import (
    extract_course_code,
    extract_slot_assoc_section,
    extract_slot_ltps,
    extract_slot_section,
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


def test_never_merges_across_breaks_and_tg_alerts_matches_canonical():
    from api.scrapers.timetable import (
        KL_PERIOD_TIMES,
        can_merge_periods,
        detect_lunch_period,
    )
    from api.tg_alerts.engine import _PERIOD_STARTS

    # Intra-session merges allowed
    for a, b in ((1, 2), (3, 4), (5, 6), (7, 8), (8, 9), (10, 11)):
        assert can_merge_periods(a, b) is True

    # Cross-break merges forbidden
    for a, b in ((2, 3), (4, 5), (6, 7), (9, 10)):
        assert can_merge_periods(a, b) is False

    # Dynamic lunch detection tie-breaker P6 -> P7 -> P5
    assert detect_lunch_period({"MON": [{"period_start": 5, "period_end": 5}, {"period_start": 7, "period_end": 7}]}) == 6
    assert detect_lunch_period({"MON": [{"period_start": 6, "period_end": 6}, {"period_start": 8, "period_end": 8}]}) == 7
    assert detect_lunch_period({"MON": [{"period_start": 4, "period_end": 4}, {"period_start": 6, "period_end": 6}]}) == 5
    assert detect_lunch_period({"MON": [{"period_start": 5, "period_end": 7}]}) is None
    assert detect_lunch_period({"MON": [{"period_start": 3, "period_end": 3}, {"period_start": 8, "period_end": 8}]}) == 6

    # Periods > 11 are cleanly ignored
    p12_html = """
    <table>
      <tbody>
        <tr>
          <td>MON</td>
          """ + "".join("<td>FREE</td>" for _ in range(10)) + """
          <td>24SC2006-L-S-1-R101</td>
          <td>24SC9999-L-S-1-R999</td>
          <td>24SC8888-L-S-1-R888</td>
        </tr>
        <tr><td>TUE</td><td>FREE</td></tr>
      </tbody>
    </table>
    """
    p12_mon = parse_timetable_html(p12_html)["weekly"]["MON"]
    assert len(p12_mon) == 1
    assert p12_mon[0]["period_start"] == 11
    assert p12_mon[0]["course_code"] == "24SC2006"

    # Identical class in P2 and P3 must stay as two separate cards
    html = """
    <table>
      <tbody>
        <tr>
          <td>MON</td>
          <td>FREE</td>
          <td>24SC2006-L-S-1-R101</td>
          <td>24SC2006-L-S-1-R101</td>
        </tr>
        <tr><td>TUE</td><td>FREE</td></tr>
      </tbody>
    </table>
    """
    mon = parse_timetable_html(html)["weekly"]["MON"]
    assert len(mon) == 2
    assert (mon[0]["period_start"], mon[0]["period_end"]) == (2, 2)
    assert (mon[0]["start_time"], mon[0]["end_time"]) == ("08:00", "08:50")
    assert (mon[1]["period_start"], mon[1]["period_end"]) == (3, 3)
    assert (mon[1]["start_time"], mon[1]["end_time"]) == ("09:20", "10:10")

    # Telegram alerts engine shares exact canonical starts
    assert _PERIOD_STARTS == {p: times[0] for p, times in KL_PERIOD_TIMES.items()}


def test_extract_slot_section_and_assoc_variants():
    assert extract_slot_section("24EC3112-L-S-52-MA-R204") == "S-52"
    assert extract_slot_assoc_section("24EC3112-L-S-52-MA-R204") == "MA"

    assert extract_slot_section("24EC3112 - P - S-52-B - R204") == "S-52"
    assert extract_slot_assoc_section("24EC3112 - P - S-52-B - R204") == "B"

    assert extract_slot_section("24CS03EF - S - S-12") == "S-12"
    assert extract_slot_assoc_section("24CS03EF - S - S-12") == ""

    assert extract_slot_section("24EDS3101A-T-S-51A-R101") == "S-51A"
    assert extract_slot_section("24EC07HF-L-S-51 (MA)-R204") == "S-51"
    assert extract_slot_assoc_section("24EC07HF-L-S-51 (MA)-R204") == "MA"

    assert extract_slot_section("24SDEC06-L-S52-R302") == "S-52"
    assert extract_slot_section("24SC2006 (L)") == ""
    assert extract_slot_assoc_section("24SC2006 (L)") == ""
    assert extract_slot_section("24SDEC06 (S)") == ""

    html = """
    <table><tbody>
      <tr>
        <td>MON</td>
        <td>24EC3112-L-S-52-MA-R204</td>
        <td>24SC2006 (L)</td>
      </tr>
      <tr><td>TUE</td><td>FREE</td></tr>
    </tbody></table>
    """
    mon = parse_timetable_html(html)["weekly"]["MON"]
    assert mon[0]["section"] == "S-52"
    assert mon[0]["assoc_section"] == "MA"
    assert mon[1]["section"] == ""
    assert mon[1]["assoc_section"] == ""
