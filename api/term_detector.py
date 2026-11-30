from __future__ import annotations

from datetime import date, datetime
from typing import Any, Optional


def parse_admission_date(raw_date: Optional[str]) -> Optional[date]:
    if not raw_date:
        return None
    cleaned = raw_date.strip().replace("/", "-")
    for fmt in ("%d-%m-%Y", "%Y-%m-%d", "%d-%b-%Y", "%d %b %Y"):
        try:
            return datetime.strptime(cleaned, fmt).date()
        except ValueError:
            continue
    return None


def detect_current_academic_term(
    admission_date: Optional[date] = None,
    today: Optional[date] = None,
) -> dict[str, Any]:
    """
    Determine KL University Academic Year, Semester label, and Study Year.
    - Jul..Nov (7..11) -> YYYY-(YYYY+1), Odd Sem, sem_offset = 1, acad_start = YYYY
    - Dec (12)         -> YYYY-(YYYY+1), Even Sem, sem_offset = 2, acad_start = YYYY (e.g. Dec 2026 -> 2026-2027)
    - Jan..May (1..5)  -> (YYYY-1)-YYYY, Even Sem, sem_offset = 2, acad_start = YYYY-1 (e.g. Jan-May 2027 -> 2026-2027)
    - Jun (6)          -> (YYYY-1)-YYYY, Summer Term, sem_offset = 2, acad_start = YYYY-1
    """
    today = today or date.today()
    month = today.month
    year = today.year

    if 7 <= month <= 11:
        acad_start = year
        semester = "Odd Sem"
        sem_offset = 1
    elif month == 12:
        acad_start = year
        semester = "Even Sem"
        sem_offset = 2
    elif 1 <= month <= 5:
        acad_start = year - 1
        semester = "Even Sem"
        sem_offset = 2
    else:  # month == 6
        acad_start = year - 1
        semester = "Summer Term"
        sem_offset = 2

    academic_year = f"{acad_start}-{acad_start + 1}"

    if admission_date is not None:
        study_year = max(1, (acad_start - admission_date.year) + 1)
    else:
        study_year = 1

    semester_number = max(1, (study_year - 1) * 2 + sem_offset)

    return {
        "academic_year": academic_year,
        "semester": semester,
        "study_year": study_year,
        "semester_number": semester_number,
    }


def match_dropdown_options(
    year_options: list[dict[str, str]],
    sem_options: list[dict[str, str]],
    detected_term: dict[str, Any],
) -> dict[str, Any]:
    """Match calculated academic year & semester labels against scraped KLERP <option> IDs."""
    target_year = detected_term["academic_year"].strip().lower()
    target_sem = detected_term["semester"].strip().lower()

    matched_year = None
    for opt in year_options:
        label = opt["label"].strip().lower()
        if label == target_year or target_year in label:
            matched_year = opt
            break
    if not matched_year and year_options:
        matched_year = year_options[-1]

    matched_sem = None
    for opt in sem_options:
        label = opt["label"].strip().lower()
        if label == target_sem or target_sem.split()[0] in label:
            matched_sem = opt
            break
    if not matched_sem and target_sem == "summer term":
        # Fallback to Even Sem if Summer Term option is not present in dropdown
        for opt in sem_options:
            if "even" in opt["label"].strip().lower():
                matched_sem = opt
                break
    if not matched_sem and sem_options:
        matched_sem = sem_options[0]

    return {
        "academic_year_id": matched_year["id"] if matched_year else "",
        "academic_year_label": matched_year["label"] if matched_year else detected_term["academic_year"],
        "semester_id": matched_sem["id"] if matched_sem else "",
        "semester_label": matched_sem["label"] if matched_sem else detected_term["semester"],
        "study_year": detected_term["study_year"],
        "semester_number": detected_term["semester_number"],
    }
