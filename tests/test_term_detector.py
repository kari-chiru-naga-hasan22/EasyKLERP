from datetime import date
from api.term_detector import (
    detect_current_academic_term,
    match_dropdown_options,
    parse_admission_date,
)


def test_parse_admission_date():
    assert parse_admission_date("19-08-2024") == date(2024, 8, 19)
    assert parse_admission_date("2024-08-19") == date(2024, 8, 19)
    assert parse_admission_date("invalid") is None


def test_detect_terms_across_calendar():
    adm = date(2024, 8, 19)
    # Nov 28, 2026 -> Odd Sem
    odd_nov = detect_current_academic_term(adm, today=date(2026, 11, 28))
    assert odd_nov == {
        "academic_year": "2026-2027",
        "semester": "Odd Sem",
        "study_year": 3,
        "semester_number": 5,
    }

    # Dec 1, 2026 -> Even Sem (December switch rule)
    dec = detect_current_academic_term(adm, today=date(2026, 12, 1))
    assert dec == {
        "academic_year": "2026-2027",
        "semester": "Even Sem",
        "study_year": 3,
        "semester_number": 6,
    }

    # Jan 15, 2027 -> Even Sem
    jan = detect_current_academic_term(adm, today=date(2027, 1, 15))
    assert jan == {
        "academic_year": "2026-2027",
        "semester": "Even Sem",
        "study_year": 3,
        "semester_number": 6,
    }

    # May 2, 2027 -> Even Sem
    may = detect_current_academic_term(adm, today=date(2027, 5, 2))
    assert may == {
        "academic_year": "2026-2027",
        "semester": "Even Sem",
        "study_year": 3,
        "semester_number": 6,
    }

    # Jun 10, 2027 -> Summer Term
    summer = detect_current_academic_term(adm, today=date(2027, 6, 10))
    assert summer == {
        "academic_year": "2026-2027",
        "semester": "Summer Term",
        "study_year": 3,
        "semester_number": 6,
    }

    # Jul 1, 2027 -> Next Academic Year Odd Sem
    jul = detect_current_academic_term(adm, today=date(2027, 7, 1))
    assert jul == {
        "academic_year": "2027-2028",
        "semester": "Odd Sem",
        "study_year": 4,
        "semester_number": 7,
    }


def test_match_dropdown_options():
    years = [{"id": "14", "label": "2024-2025"}, {"id": "16", "label": "2026-2027"}]
    sems = [{"id": "1", "label": "Odd Sem"}, {"id": "2", "label": "Even Sem"}]
    detected = detect_current_academic_term(date(2024, 8, 19), today=date(2026, 11, 28))
    matched = match_dropdown_options(years, sems, detected)
    assert matched["academic_year_id"] == "16"
    assert matched["semester_id"] == "1"
    assert matched["study_year"] == 3

    # Summer fallback to Even Sem if Summer not in sems
    detected_summer = detect_current_academic_term(date(2024, 8, 19), today=date(2027, 6, 10))
    matched_summer = match_dropdown_options(years, sems, detected_summer)
    assert matched_summer["semester_id"] == "2"
    assert "Even" in matched_summer["semester_label"]
