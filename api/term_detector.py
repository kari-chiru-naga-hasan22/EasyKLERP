from __future__ import annotations

from datetime import date, datetime
import re
from typing import Any, Optional

from api.academic_calendar import TRACK_REGISTRY
from api.clock import ist_today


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


def detect_student_track(
    study_year: int,
    profile_summary: Optional[dict[str, Any]] = None,
    sem_options: Optional[list[dict[str, str]]] = None,
) -> str:
    """
    Determine the student's academic track ID:
    - ug_sem_y3_y4: III & IV Year Regular (Y23 / Y24)
    - ug_sem_y2:    II Year Regular (Y25 Regular)
    - ug_trim_y2:   II Year Trimester (Y25 Trimester: T4, T5, T6 + Summer)
    - ug_trim_y1:   I Year Trimester (Y26 Trimester: T1, T2, T3 + Summer)
    """
    if study_year >= 3:
        return "ug_sem_y3_y4"

    # Check semester dropdown options for trimester keywords
    has_tri_dropdown = False
    has_t4_t6_dropdown = False
    has_t1_t3_dropdown = False
    if sem_options:
        for opt in sem_options:
            lbl = opt.get("label", "").lower()
            if any(k in lbl for k in ("trim", "trimester")):
                has_tri_dropdown = True
            if any(k in lbl for k in ("t4", "t5", "t6", "term 4", "term 5", "term 6", "term4", "term5", "term6")):
                has_t4_t6_dropdown = True
            if any(k in lbl for k in ("t1", "t2", "t3", "term 1", "term 2", "term 3", "term1", "term2", "term3")):
                has_t1_t3_dropdown = True

    # Check profile summary keywords
    profile_text = ""
    if profile_summary:
        profile_text = " ".join(
            str(v).lower() for v in profile_summary.values() if isinstance(v, (str, int))
        )
    profile_has_tri = "trimester" in profile_text or "tri-sem" in profile_text

    if study_year == 2:
        if has_t4_t6_dropdown or (has_tri_dropdown and not has_t1_t3_dropdown) or profile_has_tri:
            return "ug_trim_y2"
        return "ug_sem_y2"

    # Year 1 (Y26): Default is Trimester
    if study_year <= 1:
        # If dropdown exists and has ONLY regular semester options ("odd sem", "even sem" and no trim/term), fall back
        if sem_options and not (has_tri_dropdown or has_t1_t3_dropdown):
            # Check if dropdown contains only Odd/Even
            labels = [opt.get("label", "").lower() for opt in sem_options]
            if any("odd" in l or "even" in l for l in labels) and not any("term" in l or "trim" in l for l in labels):
                return "ug_sem_y2"
        return "ug_trim_y1"

    return "ug_sem_y3_y4"


def start_year(label: str) -> int:
    """2026 for "2026-2027", or 0 when the label has no year."""
    match = re.search(r"20\d\d", label or "")
    return int(match.group(0)) if match else 0


def study_year_in(academic_year: str, admission_date: Optional[date] = None, uni_id: Optional[str] = None) -> int:
    """Which year of the programme a student is in during that academic year."""
    if admission_date is not None:
        admitted = admission_date.year
    elif uni_id and len(uni_id) >= 2 and uni_id[:2].isdigit():
        admitted = 2000 + int(uni_id[:2])
    else:
        return 1
    return max(1, start_year(academic_year) - admitted + 1)


def detect_current_academic_term(
    admission_date: Optional[date] = None,
    today: Optional[date] = None,
    track_id: Optional[str] = None,
    uni_id: Optional[str] = None,
) -> dict[str, Any]:
    """
    Determine KL University Academic Year, Semester label, Study Year, and Track ID.
    - Jul..Dec -> YYYY-(YYYY+1) academic year (acad_start = YYYY)
    - Jan..Jun -> (YYYY-1)-YYYY academic year (acad_start = YYYY-1)
    Resolves the exact term based on the track's term windows.
    """
    today = today or ist_today()
    month = today.month
    year = today.year
    today_str = today.strftime("%Y-%m-%d")

    # Academic Year boundary
    if 7 <= month <= 12:
        acad_start = year
    else:
        acad_start = year - 1
    academic_year = f"{acad_start}-{acad_start + 1}"

    study_year = study_year_in(academic_year, admission_date, uni_id)

    # Detect track if not provided
    if not track_id:
        track_id = detect_student_track(study_year)

    track_def = TRACK_REGISTRY.get(track_id) or TRACK_REGISTRY["ug_sem_y3_y4"]
    terms_dict = track_def.get("terms", {})

    # If academic year is 2026-2027, use precise calendar windows
    semester = None
    sem_offset = 1

    if academic_year == "2026-2027" and terms_dict:
        # 1. Check if today falls cleanly into a term [term_start, term_end]
        for t_label, t_data in terms_dict.items():
            if t_data["term_start"] <= today_str <= t_data["term_end"]:
                semester = t_label
                break

        # 2. If between terms or before first term, find closest term
        if not semester:
            term_list = sorted(terms_dict.items(), key=lambda kv: kv[1]["term_start"])
            if today_str < term_list[0][1]["term_start"]:
                semester = term_list[0][0]
            elif today_str > term_list[-1][1]["term_end"]:
                semester = term_list[-1][0]
            else:
                for i in range(len(term_list) - 1):
                    if term_list[i][1]["term_end"] < today_str < term_list[i + 1][1]["term_start"]:
                        semester = term_list[i + 1][0]
                        break

    # Fallback generic logic (for future years or unknown dates)
    if not semester:
        is_trimester = "trim" in track_id
        if is_trimester:
            # 3 terms per year: Term 1/4 (Jul-Oct), Term 2/5 (Nov-Feb), Term 3/6 (Mar-May), Summer (Jun)
            prefix = "Trimester-"
            base_idx = 4 if track_id == "ug_trim_y2" else 1
            if 7 <= month <= 10:
                semester = f"{prefix}{base_idx}"
            elif month in (11, 12, 1, 2):
                semester = f"{prefix}{base_idx + 1}"
            elif 3 <= month <= 5:
                semester = f"{prefix}{base_idx + 2}"
            else:
                semester = "Summer Term"
        else:
            if 7 <= month <= 11:
                semester = "Odd Sem"
            elif month == 12 or 1 <= month <= 5:
                semester = "Even Sem"
            else:
                semester = "Summer Term"

    # Compute semester number
    if semester == "Odd Sem":
        sem_offset = 1
    elif semester in ("Even Sem", "Summer Term"):
        sem_offset = 2
    elif "Trimester" in semester:
        match = re.search(r"(\d+)", semester)
        if match:
            sem_offset = int(match.group(1))

    if "trim" in track_id:
        semester_number = sem_offset
    else:
        semester_number = max(1, (study_year - 1) * 2 + sem_offset)

    return {
        "academic_year": academic_year,
        "semester": semester,
        "study_year": study_year,
        "track_id": track_id,
        "semester_number": semester_number,
    }


def _get_aliases_for_term(term_label: str) -> list[str]:
    """Generate search aliases for term dropdown matching."""
    norm = term_label.strip().lower()
    aliases = [norm]

    # Handle Trimester-X
    m = re.search(r"trimester[- ]?(\d+)", norm)
    if m:
        num = m.group(1)
        aliases.extend([
            f"trimester-{num}",
            f"trimester {num}",
            f"trim {num}",
            f"trim-{num}",
            f"t{num}",
            f"term {num}",
            f"term{num}",
        ])
    elif "even" in norm:
        aliases.extend(["even sem", "even", "sem 2", "semester 2"])
    elif "odd" in norm:
        aliases.extend(["odd sem", "odd", "sem 1", "semester 1"])
    elif "summer" in norm:
        aliases.extend(["summer term", "summer", "supple", "supplementary"])

    return aliases


def match_dropdown_options(
    year_options: list[dict[str, str]],
    sem_options: list[dict[str, str]],
    detected_term: dict[str, Any],
) -> dict[str, Any]:
    """Match calculated academic year & semester labels against scraped KLERP <option> IDs."""
    target_year = detected_term["academic_year"].strip().lower()
    target_sem = detected_term["semester"].strip().lower()

    # Match academic year. The ERP lists years in no particular order, future ones included.
    matched_year = next((o for o in year_options if o["label"].strip().lower() == target_year), None)
    if not matched_year:
        past = [o for o in year_options if 0 < start_year(o["label"]) <= start_year(target_year)]
        matched_year = max(past, key=lambda o: start_year(o["label"]), default=None)

    # Match semester using aliases
    target_aliases = _get_aliases_for_term(target_sem)
    matched_sem = None

    for opt in sem_options:
        opt_lbl = opt["label"].strip().lower()
        for alias in target_aliases:
            if opt_lbl == alias or alias in opt_lbl:
                matched_sem = opt
                break
        if matched_sem:
            break

    # Smart fallbacks
    if not matched_sem:
        # Fallback 1: If Summer Term not found, fallback to previous regular/trimester term
        if "summer" in target_sem:
            track_id = detected_term.get("track_id", "")
            if track_id == "ug_trim_y2":
                fallbacks = ["trimester-6", "t6", "term 6", "term6", "even"]
            elif track_id == "ug_trim_y1":
                fallbacks = ["trimester-3", "t3", "term 3", "term3", "even"]
            else:
                fallbacks = ["even sem", "even"]

            for opt in sem_options:
                opt_lbl = opt["label"].strip().lower()
                if any(fb in opt_lbl for fb in fallbacks):
                    matched_sem = opt
                    break

        # Fallback 2: If Trimester term not found in dropdown (e.g. ERP only has Even Sem / Term3)
        if not matched_sem and "trimester" in target_sem:
            for opt in sem_options:
                opt_lbl = opt["label"].strip().lower()
                # If term3 or term 3 in option, check
                if "term" in opt_lbl or "even" in opt_lbl:
                    matched_sem = opt
                    break

        # Fallback 3: Pick the first option
        if not matched_sem and sem_options:
            matched_sem = sem_options[0]

    return {
        "academic_year_id": matched_year["id"] if matched_year else "",
        "academic_year_label": matched_year["label"] if matched_year else detected_term["academic_year"],
        "semester_id": matched_sem["id"] if matched_sem else "",
        "semester_label": matched_sem["label"] if matched_sem else detected_term["semester"],
        "study_year": detected_term["study_year"],
        "semester_number": detected_term["semester_number"],
        "track_id": detected_term.get("track_id", "ug_sem_y3_y4"),
    }


def resolve_term_ids(
    year_options: list[dict[str, str]],
    sem_options: list[dict[str, str]],
    year_id: str = "",
    sem_id: str = "",
    uni_id: str = "",
) -> tuple[str, str]:
    """The ERP ids of the term asked for, or of the running term when the request names none."""
    year_id, sem_id = str(year_id).strip(), str(sem_id).strip()
    if not year_id or not sem_id:
        term = match_dropdown_options(year_options, sem_options, detect_current_academic_term(uni_id=uni_id))
        year_id = year_id or term["academic_year_id"]
        sem_id = sem_id or term["semester_id"]
    return year_id, sem_id


def get_previous_term_label(
    track_id: str,
    current_semester: str,
    current_academic_year: str,
) -> Optional[tuple[str, str]]:
    """Return (previous_semester_label, academic_year) for a newly rolled-over term."""
    sem_norm = current_semester.strip().lower()
    start = start_year(current_academic_year)
    last_academic_year = f"{start - 1}-{start}"

    if "summer" in sem_norm:
        if track_id == "ug_trim_y2":
            return ("Trimester-6", current_academic_year)
        if track_id == "ug_trim_y1":
            return ("Trimester-3", current_academic_year)
        return ("Even Sem", current_academic_year)

    if "even" in sem_norm:
        return ("Odd Sem", current_academic_year)
    if "odd" in sem_norm:
        return ("Even Sem", last_academic_year)

    if "trimester-6" in sem_norm or sem_norm in ("t6", "term 6", "term6"):
        return ("Trimester-5", current_academic_year)
    if "trimester-5" in sem_norm or sem_norm in ("t5", "term 5", "term5"):
        return ("Trimester-4", current_academic_year)
    if "trimester-4" in sem_norm or sem_norm in ("t4", "term 4", "term4"):
        return ("Trimester-3", last_academic_year)
    if "trimester-3" in sem_norm or sem_norm in ("t3", "term 3", "term3"):
        return ("Trimester-2", current_academic_year)
    if "trimester-2" in sem_norm or sem_norm in ("t2", "term 2", "term2"):
        return ("Trimester-1", current_academic_year)

    return None
