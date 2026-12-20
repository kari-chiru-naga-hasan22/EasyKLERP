from __future__ import annotations

import math
import re
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from typing import Any
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from api.scrapers.attendance import LTPS_WEIGHTS, get_component_weight

try:
    IST: Any = ZoneInfo("Asia/Kolkata")
except ZoneInfoNotFoundError:
    IST = timezone(timedelta(hours=5, minutes=30), name="IST")

# Python weekday(): Mon=0 .. Sun=6
WEEKDAY_KEYS = ("MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN")
WEEKDAY_LABELS = {
    "MON": "Monday",
    "TUE": "Tuesday",
    "WED": "Wednesday",
    "THU": "Thursday",
    "FRI": "Friday",
    "SAT": "Saturday",
    "SUN": "Sunday",
}

KL_PERIOD_TIMES: dict[int, tuple[str, str]] = {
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


@dataclass
class SlotVerdict:
    course_code: str
    course_name: str
    ltps: str
    periods: int
    start_time: str
    end_time: str
    start_min: int
    room: str
    matched: bool
    current_pct: int
    if_skipped_pct: int
    delta_pct: int
    verdict: str  # "safe" | "condoned" | "must_attend" | "unmatched"


@dataclass
class SubjectCompoundImpact:
    course_code: str
    course_name: str
    current_pct: int
    after_all_skipped_pct: int
    after_verdict: str
    slot_count: int
    total_periods: int
    worst_single_verdict: str
    compounds_worse: bool
    components_label: str


@dataclass
class TomorrowTriagePlan:
    today_ymd: str
    tomorrow_ymd: str
    tomorrow_day_key: str
    tomorrow_day_label: str
    is_sunday: bool
    slots: list[SlotVerdict] = field(default_factory=list)
    compounded: list[SubjectCompoundImpact] = field(default_factory=list)
    safe_count: int = 0
    condoned_count: int = 0
    must_attend_count: int = 0

    @property
    def has_risk(self) -> bool:
        if self.must_attend_count > 0 or self.condoned_count > 0:
            return True
        return any(c.compounds_worse and c.after_verdict != "safe" for c in self.compounded)


def to_ist(dt: datetime | None = None) -> datetime:
    if dt is None:
        return datetime.now(IST)
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc).astimezone(IST)
    return dt.astimezone(IST)


def parse_iso(value: str | None) -> datetime | None:
    if not value:
        return None
    raw = str(value).strip()
    if raw.endswith("Z"):
        raw = raw[:-1] + "+00:00"
    try:
        dt = datetime.fromisoformat(raw)
    except ValueError:
        return None
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)


def _parse_hhmm_minutes(hhmm: str) -> int:
    m = re.match(r"^(\d{1,2}):(\d{2})", (hhmm or "").strip())
    if not m:
        return 9999
    return int(m.group(1)) * 60 + int(m.group(2))


def get_slot_time_range(slot: dict[str, Any]) -> tuple[str, str, int]:
    p_start = int(slot.get("period_start") or 0)
    p_end = int(slot.get("period_end") or p_start or 0)
    fallback_start = KL_PERIOD_TIMES.get(p_start, ("09:20", "10:10"))[0]
    fallback_end = KL_PERIOD_TIMES.get(p_end, KL_PERIOD_TIMES.get(p_start, ("09:20", "10:10")))[1]
    start_raw = str(slot.get("start_time") or "").strip()
    end_raw = str(slot.get("end_time") or "").strip()
    start_time = start_raw if re.match(r"^\d{1,2}:\d{2}", start_raw) else fallback_start
    end_time = end_raw if re.match(r"^\d{1,2}:\d{2}", end_raw) else fallback_end
    return start_time, end_time, _parse_hhmm_minutes(start_time)


def infer_slot_ltps(slot: dict[str, Any]) -> str:
    ltps = str(slot.get("ltps") or "").strip().upper()
    if ltps in LTPS_WEIGHTS:
        return ltps
    label = str(slot.get("label") or "")
    m = re.search(r"\(([LTPS])\)", label, re.IGNORECASE)
    if m:
        return m.group(1).upper()
    return "L"


def get_slot_periods(slot: dict[str, Any]) -> int:
    periods = slot.get("periods")
    if isinstance(periods, (int, float)) and periods > 0:
        return int(periods)
    p_start = int(slot.get("period_start") or 0)
    p_end = int(slot.get("period_end") or 0)
    if p_end >= p_start > 0:
        return p_end - p_start + 1
    return 1


def classify_triage_verdict(if_skipped_pct: int) -> str:
    if if_skipped_pct >= 85:
        return "safe"
    if if_skipped_pct >= 75:
        return "condoned"
    return "must_attend"


def _verdict_severity(verdict: str) -> int:
    return {"unmatched": 0, "safe": 1, "condoned": 2, "must_attend": 3}.get(verdict, 0)


def simulate_official_skip(
    weighted_att: int | float,
    weighted_con: int | float,
    deltas: dict[str, int],
) -> int:
    """KL ceiling rule parity with src/lib/attendanceMath.ts simulateAttendance."""
    num = float(weighted_att)
    den = float(weighted_con)
    for ltps, skip_count in deltas.items():
        w = get_component_weight(ltps)
        den += max(0, int(skip_count)) * w
    if den <= 0:
        return 0
    return int(math.ceil((num / den) * 100))


def _resolve_day_slots(
    weekly: dict[str, list[dict[str, Any]]] | None,
    day_key: str,
) -> list[dict[str, Any]]:
    if not isinstance(weekly, dict):
        return []
    target = day_key.upper()[:3]
    for k, slots in weekly.items():
        if str(k).strip().upper()[:3] == target and isinstance(slots, list):
            return sorted(slots, key=lambda s: get_slot_time_range(s)[2])
    return []


def build_tomorrow_triage(
    weekly: dict[str, list[dict[str, Any]]] | None,
    subjects: list[dict[str, Any]] | None,
    now: datetime | None = None,
) -> TomorrowTriagePlan:
    now_ist = to_ist(now)
    tomorrow_ist = now_ist + timedelta(days=1)
    today_ymd = now_ist.strftime("%Y-%m-%d")
    tomorrow_ymd = tomorrow_ist.strftime("%Y-%m-%d")
    tomorrow_key = WEEKDAY_KEYS[tomorrow_ist.weekday()]
    tomorrow_label = WEEKDAY_LABELS[tomorrow_key]

    if tomorrow_key == "SUN":
        return TomorrowTriagePlan(
            today_ymd=today_ymd,
            tomorrow_ymd=tomorrow_ymd,
            tomorrow_day_key=tomorrow_key,
            tomorrow_day_label=tomorrow_label,
            is_sunday=True,
        )

    subject_map: dict[str, dict[str, Any]] = {}
    for subj in subjects or []:
        if not isinstance(subj, dict):
            continue
        code = str(subj.get("course_code") or "").strip().upper()
        if code:
            subject_map[code] = subj

    raw_slots = _resolve_day_slots(weekly, tomorrow_key)
    plan = TomorrowTriagePlan(
        today_ymd=today_ymd,
        tomorrow_ymd=tomorrow_ymd,
        tomorrow_day_key=tomorrow_key,
        tomorrow_day_label=tomorrow_label,
        is_sunday=False,
    )

    # Track per-subject multi-period compounding
    grouped_deltas: dict[str, dict[str, int]] = {}
    grouped_slots: dict[str, list[SlotVerdict]] = {}

    for slot in raw_slots:
        code = str(slot.get("course_code") or "").strip().upper()
        ltps = infer_slot_ltps(slot)
        periods = get_slot_periods(slot)
        start_time, end_time, start_min = get_slot_time_range(slot)
        room = str(slot.get("room") or "").strip()

        subj = subject_map.get(code)
        if not subj:
            sv = SlotVerdict(
                course_code=code or "CLASS",
                course_name=str(slot.get("course_name") or slot.get("label") or code or "Class"),
                ltps=ltps,
                periods=periods,
                start_time=start_time,
                end_time=end_time,
                start_min=start_min,
                room=room,
                matched=False,
                current_pct=0,
                if_skipped_pct=0,
                delta_pct=0,
                verdict="unmatched",
            )
            plan.slots.append(sv)
            continue

        official = (subj.get("modes") or {}).get("official") or {}
        w_att = official.get("weighted_attended", 0)
        w_con = official.get("weighted_conducted", 0)
        cur_pct = int(official.get("percentage") or 0)
        if w_con > 0 and not cur_pct:
            cur_pct = int(math.ceil((float(w_att) / float(w_con)) * 100))

        after_pct = simulate_official_skip(w_att, w_con, {ltps: periods})
        verdict = classify_triage_verdict(after_pct)

        sv = SlotVerdict(
            course_code=code,
            course_name=str(subj.get("course_name") or slot.get("course_name") or code),
            ltps=ltps,
            periods=periods,
            start_time=start_time,
            end_time=end_time,
            start_min=start_min,
            room=room,
            matched=True,
            current_pct=cur_pct,
            if_skipped_pct=after_pct,
            delta_pct=after_pct - cur_pct,
            verdict=verdict,
        )
        plan.slots.append(sv)
        if verdict == "safe":
            plan.safe_count += 1
        elif verdict == "condoned":
            plan.condoned_count += 1
        elif verdict == "must_attend":
            plan.must_attend_count += 1

        grouped_deltas.setdefault(code, {})
        grouped_deltas[code][ltps] = grouped_deltas[code].get(ltps, 0) + periods
        grouped_slots.setdefault(code, []).append(sv)

    for code, slot_list in grouped_slots.items():
        if len(slot_list) < 2:
            continue
        subj = subject_map[code]
        official = (subj.get("modes") or {}).get("official") or {}
        w_att = official.get("weighted_attended", 0)
        w_con = official.get("weighted_conducted", 0)
        cur_pct = slot_list[0].current_pct
        deltas = grouped_deltas[code]
        after_all = simulate_official_skip(w_att, w_con, deltas)
        after_verdict = classify_triage_verdict(after_all)
        worst_single = max(
            (s.verdict for s in slot_list),
            key=_verdict_severity,
        )
        compounds_worse = _verdict_severity(after_verdict) > _verdict_severity(worst_single)
        comp_label = "+".join(f"{cnt}{k}" for k, cnt in sorted(deltas.items()))
        plan.compounded.append(
            SubjectCompoundImpact(
                course_code=code,
                course_name=slot_list[0].course_name,
                current_pct=cur_pct,
                after_all_skipped_pct=after_all,
                after_verdict=after_verdict,
                slot_count=len(slot_list),
                total_periods=sum(s.periods for s in slot_list),
                worst_single_verdict=worst_single,
                compounds_worse=compounds_worse,
                components_label=comp_label,
            )
        )

    return plan


def is_muted(student: dict[str, Any], now: datetime | None = None) -> bool:
    muted_until = student.get("muted_until")
    if not muted_until:
        return False
    if str(muted_until).lower() == "indefinite":
        return True
    until_dt = parse_iso(str(muted_until))
    if not until_dt:
        return False
    return to_ist(now) < to_ist(until_dt)


def get_staleness_tier(last_synced_at: str | None, now: datetime | None = None) -> tuple[str, int]:
    """Return (tier, age_days): 'active' (<4d), 'stale_nudge' (4-14d), 'silent' (>14d)."""
    synced_dt = parse_iso(last_synced_at)
    if not synced_dt:
        return "silent", 999
    now_utc = to_ist(now).astimezone(timezone.utc)
    age_seconds = max(0.0, (now_utc - synced_dt.astimezone(timezone.utc)).total_seconds())
    age_days = int(age_seconds // 86400)
    if age_seconds < 4 * 86400:
        return "active", age_days
    if age_seconds <= 14 * 86400:
        return "stale_nudge", age_days
    return "silent", age_days
