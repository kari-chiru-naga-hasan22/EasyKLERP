"""What skipping a day's classes would do to a student's attendance. Same rules as src/lib/morningTriage.ts."""
from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import date, datetime
from typing import Optional

from api.academic_calendar import PUBLIC_HOLIDAYS_2026_27
from api.scrapers.attendance import LTPS_WEIGHTS, get_component_weight, percent_rounded_up

from .snapshot import Calendar, Slot, Snapshot

SAFE = "safe"
CONDONATION = "condonation"  # Below 85% after skipping
MUST_ATTEND = "must_attend"  # Below 75% after skipping
FIRST_CLASS = "first_class"  # No class counted yet, so there is no percentage to lose

_SEVERITY = {SAFE: 0, CONDONATION: 1, MUST_ATTEND: 2}
_DAY_KEYS = ("MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN")

# The same times as src/lib/periodTimings.ts. The ERP states none, and later periods are not known.
_PERIOD_STARTS = {
    1: "07:10",
    2: "08:00",
    3: "09:20",
    4: "10:10",
    5: "11:10",
    6: "12:00",
    7: "13:00",
    8: "13:50",
    9: "14:40",
    10: "15:50",
    11: "16:40",
}

# For students whose app has not sent its calendar yet
_HOLIDAYS_ONLY = Calendar.model_validate({"holidays": PUBLIC_HOLIDAYS_2026_27})


@dataclass(frozen=True)
class NoClasses:
    kind: str  # "sunday", "before", "after", "holiday" or "exam"
    name: str = ""
    day: Optional[date] = None  # The first or last day of classes


@dataclass(frozen=True)
class PlannedClass:
    course_name: str
    ltps: str
    periods: int
    time: str
    room: str
    verdict: str
    now_pct: int = 0
    skip_pct: int = 0


@dataclass(frozen=True)
class SubjectDay:
    """All classes a subject has on one day, for a student who skips every one of them."""

    course_name: str
    classes: int
    now_pct: int
    skip_pct: int
    verdict: str


@dataclass(frozen=True)
class DayPlan:
    day: date
    closed: Optional[NoClasses] = None
    classes: list[PlannedClass] = field(default_factory=list)
    # Only subjects where skipping all classes is worse than skipping any single one
    adds_up: list[SubjectDay] = field(default_factory=list)

    def with_verdict(self, verdict: str) -> list[PlannedClass]:
        return [c for c in self.classes if c.verdict == verdict]

    @property
    def has_risk(self) -> bool:
        return bool(self.with_verdict(CONDONATION) or self.with_verdict(MUST_ATTEND) or self.adds_up)


def why_no_classes(
    calendar: Calendar,
    day: date,
    *,
    practical: bool = False,
    has_started: bool = False,
) -> Optional[NoClasses]:
    """
    None on a normal class day. During lab exams only practicals stop. A calendar that says the
    term has not begun is wrong for a student whose classes are already being counted.
    """
    if day.weekday() == 6:
        return NoClasses("sunday")
    if calendar.classworkStart and day < calendar.classworkStart and not has_started:
        return NoClasses("before", day=calendar.classworkStart)
    if calendar.lastInstructionDay and day > calendar.lastInstructionDay:
        return NoClasses("after", day=calendar.lastInstructionDay)
    for holiday in calendar.holidays:
        if holiday.enabled and holiday.date == day:
            return NoClasses("holiday", holiday.name)
    for exam in calendar.exclusions:
        if not exam.enabled or exam.alongWithClasswork or not exam.startDate or not exam.endDate:
            continue
        if exam.startDate <= day <= exam.endDate and (exam.appliesTo == "all" or practical):
            return NoClasses("exam", exam.name)
    return None


def class_type(slot: Slot) -> str:
    if slot.ltps.upper() in LTPS_WEIGHTS:
        return slot.ltps.upper()
    named = re.search(r"\(([LTPS])\)", slot.label, re.IGNORECASE)
    return named.group(1).upper() if named else "L"


def period_count(slot: Slot) -> int:
    if slot.periods:
        return slot.periods
    return max(1, slot.period_end - slot.period_start + 1) if slot.period_start else 1


def class_time(slot: Slot) -> str:
    if re.match(r"\d{1,2}:\d{2}", slot.start_time):
        return slot.start_time
    if slot.period_start in _PERIOD_STARTS:
        return _PERIOD_STARTS[slot.period_start]
    if slot.period_end > slot.period_start:
        return f"Period {slot.period_start}–{slot.period_end}"
    return f"Period {slot.period_start}" if slot.period_start else "Time not known"


def verdict_for(percentage: int) -> str:
    if percentage >= 85:
        return SAFE
    return CONDONATION if percentage >= 75 else MUST_ATTEND


def plan_day(snapshot: Snapshot, day: date) -> DayPlan:
    calendar = snapshot.calendar or _HOLIDAYS_ONLY
    has_started = any(subject.conducted for subject in snapshot.attendance)
    closed = why_no_classes(calendar, day, has_started=has_started)
    if closed:
        return DayPlan(day, closed)

    subjects = {subject.course_code.upper(): subject for subject in snapshot.attendance}
    labs_stopped = why_no_classes(calendar, day, practical=True, has_started=has_started) is not None
    slots = [
        slot
        for key, day_slots in snapshot.timetable_weekly.items()
        if key.strip().upper()[:3] == _DAY_KEYS[day.weekday()]
        for slot in day_slots
    ]

    classes: list[PlannedClass] = []
    counted: dict[str, list[tuple[PlannedClass, int]]] = {}
    for slot in sorted(slots, key=lambda s: (s.period_start or 99, s.start_time)):
        code = slot.course_code.upper()
        ltps = class_type(slot)
        if ltps == "P" and labs_stopped:
            continue
        periods = period_count(slot)
        subject = subjects.get(code)
        about = {
            "course_name": (subject.name if subject else "") or slot.course_name or slot.label or code or "Class",
            "ltps": ltps,
            "periods": periods,
            "time": class_time(slot),
            "room": slot.room,
        }
        if subject is None or not subject.conducted:
            # The ERP lists a subject only once its first class is counted
            classes.append(PlannedClass(**about, verdict=FIRST_CLASS))
            continue
        weight = periods * get_component_weight(ltps)
        skip_pct = percent_rounded_up(subject.attended, subject.conducted + weight)
        planned = PlannedClass(
            **about,
            verdict=verdict_for(skip_pct),
            now_pct=percent_rounded_up(subject.attended, subject.conducted),
            skip_pct=skip_pct,
        )
        classes.append(planned)
        counted.setdefault(code, []).append((planned, weight))

    adds_up: list[SubjectDay] = []
    for code, same_subject in counted.items():
        subject = subjects[code]
        skip_pct = percent_rounded_up(subject.attended, subject.conducted + sum(w for _, w in same_subject))
        verdict = verdict_for(skip_pct)
        if _SEVERITY[verdict] > max(_SEVERITY[planned.verdict] for planned, _ in same_subject):
            adds_up.append(
                SubjectDay(subject.name, len(same_subject), same_subject[0][0].now_pct, skip_pct, verdict)
            )
    return DayPlan(day, classes=classes, adds_up=adds_up)


def age_in_days(synced_at: Optional[datetime], now: datetime) -> Optional[int]:
    """How old the student's data is, or None when there is none."""
    if synced_at is None:
        return None
    return max(0, int((now - synced_at).total_seconds() // 86400))
