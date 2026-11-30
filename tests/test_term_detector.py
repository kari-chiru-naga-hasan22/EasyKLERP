from datetime import date
from api.term_detector import (
    detect_current_academic_term,
    detect_student_track,
    match_dropdown_options,
    parse_admission_date,
)


def test_parse_admission_date():
    assert parse_admission_date("19-08-2024") == date(2024, 8, 19)
    assert parse_admission_date("2024-08-19") == date(2024, 8, 19)
    assert parse_admission_date("invalid") is None


def test_detect_student_track():
    # Year 3/4 -> ug_sem_y3_y4
    assert detect_student_track(3) == "ug_sem_y3_y4"
    assert detect_student_track(4) == "ug_sem_y3_y4"

    # Year 2 with regular dropdown
    reg_dropdown = [{"id": "1", "label": "Odd Sem"}, {"id": "2", "label": "Even Sem"}]
    assert detect_student_track(2, sem_options=reg_dropdown) == "ug_sem_y2"

    # Year 2 with trimester dropdown or profile
    tri_dropdown = [{"id": "4", "label": "Trimester-4"}, {"id": "5", "label": "Trimester-5"}]
    assert detect_student_track(2, sem_options=tri_dropdown) == "ug_trim_y2"
    assert detect_student_track(2, profile_summary={"program": "B.Tech Trimester"}) == "ug_trim_y2"

    # Year 1 (Y26) -> ug_trim_y1 by default
    assert detect_student_track(1) == "ug_trim_y1"


def test_detect_terms_across_calendar():
    adm = date(2024, 8, 19)
    # Nov 28, 2026 -> Odd Sem, Track ug_sem_y3_y4
    odd_nov = detect_current_academic_term(adm, today=date(2026, 11, 28))
    assert odd_nov["academic_year"] == "2026-2027"
    assert odd_nov["semester"] == "Odd Sem"
    assert odd_nov["study_year"] == 3
    assert odd_nov["track_id"] == "ug_sem_y3_y4"
    assert odd_nov["semester_number"] == 5

    # Dec 1, 2026 -> Even Sem (December switch rule)
    dec = detect_current_academic_term(adm, today=date(2026, 12, 1))
    assert dec["academic_year"] == "2026-2027"
    assert dec["semester"] == "Even Sem"
    assert dec["study_year"] == 3
    assert dec["track_id"] == "ug_sem_y3_y4"
    assert dec["semester_number"] == 6

    # Jan 15, 2027 -> Even Sem
    jan = detect_current_academic_term(adm, today=date(2027, 1, 15))
    assert jan["academic_year"] == "2026-2027"
    assert jan["semester"] == "Even Sem"

    # May 2, 2027 -> Even Sem
    may = detect_current_academic_term(adm, today=date(2027, 5, 2))
    assert may["semester"] == "Even Sem"

    # Jun 10, 2027 -> Summer Term
    summer = detect_current_academic_term(adm, today=date(2027, 6, 10))
    assert summer["semester"] == "Summer Term"

    # Jul 1, 2027 -> Next Academic Year Odd Sem
    jul = detect_current_academic_term(adm, today=date(2027, 7, 1))
    assert jul["academic_year"] == "2027-2028"
    assert jul["semester"] == "Odd Sem"
    assert jul["study_year"] == 4


def test_detect_trimester_tracks():
    # Y26 Trimester Student (adm year 2026 -> Year 1)
    adm_y26 = date(2026, 8, 1)
    t1 = detect_current_academic_term(adm_y26, today=date(2026, 9, 15), track_id="ug_trim_y1")
    assert t1["semester"] == "Trimester-1"

    t2 = detect_current_academic_term(adm_y26, today=date(2026, 12, 10), track_id="ug_trim_y1")
    assert t2["semester"] == "Trimester-2"

    t3 = detect_current_academic_term(adm_y26, today=date(2027, 3, 1), track_id="ug_trim_y1")
    assert t3["semester"] == "Trimester-3"

    # Y25 Trimester Student (adm year 2025 -> Year 2)
    adm_y25 = date(2025, 8, 1)
    t4 = detect_current_academic_term(adm_y25, today=date(2026, 9, 15), track_id="ug_trim_y2")
    assert t4["semester"] == "Trimester-4"

    t5 = detect_current_academic_term(adm_y25, today=date(2026, 12, 10), track_id="ug_trim_y2")
    assert t5["semester"] == "Trimester-5"

    t6 = detect_current_academic_term(adm_y25, today=date(2027, 3, 1), track_id="ug_trim_y2")
    assert t6["semester"] == "Trimester-6"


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

    # Trimester matching with aliases
    tri_sems = [
        {"id": "101", "label": "Term 4"},
        {"id": "102", "label": "Term 5"},
        {"id": "103", "label": "Term 6"},
    ]
    detected_t5 = {
        "academic_year": "2026-2027",
        "semester": "Trimester-5",
        "study_year": 2,
        "track_id": "ug_trim_y2",
        "semester_number": 5,
    }
    matched_t5 = match_dropdown_options(years, tri_sems, detected_t5)
    assert matched_t5["semester_id"] == "102"
    assert matched_t5["semester_label"] == "Term 5"
