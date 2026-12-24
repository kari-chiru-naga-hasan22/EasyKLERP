"""The words of the bot. Telegram shows <b> as bold; everything from the ERP is escaped."""
from __future__ import annotations

import html
from datetime import date
from typing import Any, Optional

from api.scrapers.attendance import LTPS_WEIGHTS, calculate_bunk_and_recovery, percent_rounded_up

from .engine import CONDONATION, MUST_ATTEND, SAFE, DayPlan, NoClasses, PlannedClass
from .snapshot import Snapshot, Subject

# From this age on, a reply says how old its numbers are
OLD_AFTER_DAYS = 4

_HOUR_NAMES = {"L": "lecture hour", "T": "tutorial hour", "P": "practical hour", "S": "skill hour"}

_COMMANDS = (
    "/tomorrow shows tomorrow's classes\n"
    "/status shows your attendance in every subject\n"
    "/mute pauses the evening message\n"
    "/unmute turns it on again\n"
    "/stop disconnects this chat and deletes your data"
)


def esc(text: Any) -> str:
    return html.escape(str(text or ""), quote=False)


def format_day(day: date) -> str:
    return f"{day:%A} {day.day} {day:%B}"


def _hours(count: int, ltps: str) -> str:
    return f"{count} {_HOUR_NAMES[ltps]}{'' if count == 1 else 's'}"


def _days_ago(age_days: int) -> str:
    return "yesterday" if age_days == 1 else f"{age_days} days ago"


def _button(text: str, **action: str) -> dict[str, str]:
    return {"text": text, **action}


def open_app_keyboard(app_url: str) -> Optional[dict[str, Any]]:
    return {"inline_keyboard": [[_button("Open EasyKLERP", url=app_url)]]} if app_url else None


def evening_keyboard(app_url: str) -> dict[str, Any]:
    pause = [_button("Pause 3 days", callback_data="mute:3"), _button("Pause 7 days", callback_data="mute:7")]
    opening = [[_button("Open EasyKLERP", url=app_url)]] if app_url else []
    return {"inline_keyboard": [*opening, pause]}


def pause_keyboard() -> dict[str, Any]:
    return {
        "inline_keyboard": [
            [_button("3 days", callback_data="mute:3"), _button("7 days", callback_data="mute:7")],
            [_button("Until I turn it on again", callback_data="mute:forever")],
        ]
    }


def _class_title(planned: PlannedClass) -> str:
    room = f", {esc(planned.room)}" if planned.room else ""
    length = f" ({_hours(planned.periods, planned.ltps)})" if planned.periods > 1 else ""
    return f"<b>{esc(planned.time)}</b> {esc(planned.course_name)}{length}{room}"


def _change(planned: PlannedClass) -> str:
    if planned.skip_pct == planned.now_pct:
        return f"Still {planned.now_pct}% if you skip"
    return f"{planned.now_pct}% now, {planned.skip_pct}% if you skip"


def _adds_up_lines(plan: DayPlan) -> list[str]:
    if not plan.adds_up:
        return []
    lines = ["", "<b>Skipping every class of a subject costs more:</b>"]
    for subject in plan.adds_up:
        limit = "85% (₹500 condonation)" if subject.verdict == CONDONATION else "75%"
        lines.append(
            f"{esc(subject.course_name)}, {subject.classes} classes: "
            f"{subject.now_pct}% now, {subject.skip_pct}% after, below {limit}"
        )
    return lines


def format_no_classes(closed: NoClasses, day: date) -> str:
    if closed.kind == "sunday":
        return "Tomorrow is Sunday. There are no classes."
    if closed.kind == "before" and closed.day:
        return f"Classes start on {format_day(closed.day)}."
    if closed.kind == "after" and closed.day:
        return f"Classes of this term ended on {format_day(closed.day)}."
    if closed.kind == "exam":
        return f"No classes on {format_day(day)}: {esc(closed.name)}."
    return f"Tomorrow is {esc(closed.name)}. There are no classes."


def format_evening_alert(plan: DayPlan, age_days: int = 0) -> str:
    lines = [f"<b>Tomorrow, {format_day(plan.day)}</b>"]
    groups = (
        (MUST_ATTEND, "Attend these. Skipping one leaves you below 75%:"),
        (CONDONATION, "Skipping one of these leaves you below 85% (₹500 condonation):"),
    )
    for verdict, heading in groups:
        risky = plan.with_verdict(verdict)
        if risky:
            lines += ["", f"<b>{heading}</b>"]
            for planned in risky:
                lines += [_class_title(planned), _change(planned)]
    lines += _adds_up_lines(plan)

    safe = len(plan.with_verdict(SAFE))
    if safe:
        lines += ["", "1 other class is safe to skip." if safe == 1 else f"{safe} other classes are safe to skip."]
    if age_days >= 1:
        lines += ["", f"These numbers are from {_days_ago(age_days)}."]
    return "\n".join(lines)


def format_tomorrow(plan: DayPlan, age_days: int = 0) -> str:
    if plan.closed:
        return format_no_classes(plan.closed, plan.day)
    if not plan.classes:
        return f"Your timetable has no classes on {format_day(plan.day)}."

    advice = {MUST_ATTEND: "Attend this one.", CONDONATION: "₹500 condonation if you skip.", SAFE: "Safe to skip."}
    lines = [f"<b>Tomorrow, {format_day(plan.day)}</b>"]
    for planned in plan.classes:
        lines += ["", _class_title(planned)]
        if planned.verdict in advice:
            lines.append(f"{_change(planned)}. {advice[planned.verdict]}")
        else:
            lines.append("No attendance counted yet.")
    lines += _adds_up_lines(plan)
    if age_days >= OLD_AFTER_DAYS:
        lines += ["", f"These numbers are from {_days_ago(age_days)}. Open EasyKLERP to update them."]
    return "\n".join(lines)


def _main_part(subject: Subject) -> str:
    """The class type used to say how many hours to attend or skip."""
    parts = {part.ltps.upper()[:1] for part in subject.components}
    return next((ltps for ltps in LTPS_WEIGHTS if ltps in parts), "L")


def _subject_advice(subject: Subject, percentage: int) -> str:
    ltps = _main_part(subject)

    def room_for(target: int) -> dict[str, int]:
        return calculate_bunk_and_recovery(subject.attended, subject.conducted, LTPS_WEIGHTS[ltps], target)

    if percentage < 75:
        return f"Attend {_hours(room_for(75)['recover'], ltps)} in a row to reach 75%."
    if percentage < 85:
        reach = f"Attend {_hours(room_for(85)['recover'], ltps)} in a row to reach 85%."
        spare = room_for(75)["skippable"]
        return f"{reach} You can skip {spare} and stay at 75%." if spare else reach
    spare = room_for(85)["skippable"]
    if not spare:
        return "Skipping one more class takes you below 85%."
    return f"You can skip {_hours(spare, ltps)} and stay at 85%."


def format_status(snapshot: Snapshot, age_days: int = 0) -> str:
    if not snapshot.attendance:
        return "There is no attendance saved for you yet. Open EasyKLERP once to send it."
    lines = ["<b>Your attendance</b>"]
    counted = [s for s in snapshot.attendance if s.conducted]
    for subject in sorted(counted, key=lambda s: percent_rounded_up(s.attended, s.conducted)):
        percentage = percent_rounded_up(subject.attended, subject.conducted)
        lines += ["", f"<b>{percentage}%</b> {esc(subject.name)}", _subject_advice(subject, percentage)]
    waiting = [esc(s.name) for s in snapshot.attendance if not s.conducted]
    if waiting:
        lines += ["", f"No classes counted yet: {', '.join(waiting)}."]
    if age_days >= OLD_AFTER_DAYS:
        lines += ["", f"These numbers are from {_days_ago(age_days)}. Open EasyKLERP to update them."]
    return "\n".join(lines)


def format_old_data(age_days: int) -> str:
    return (
        f"Your attendance here is {age_days} days old, so I can't check tomorrow's classes.\n"
        "Open EasyKLERP once to update it."
    )


def format_connected(roll_masked: str) -> str:
    return (
        f"<b>Connected to EasyKLERP ({esc(roll_masked)})</b>\n"
        "Around 8:30 PM I check your classes for tomorrow. I write only when skipping one would "
        "leave you below 85% or 75%.\n\n"
        f"{_COMMANDS}\n\n"
        "Only your attendance and timetable are saved for this, never your password. "
        "They are updated when you open EasyKLERP."
    )


def format_help() -> str:
    return f"I can answer these:\n\n{_COMMANDS}"


def format_not_connected() -> str:
    return (
        "<b>This chat is not connected yet</b>\n"
        "Sign in to EasyKLERP, choose Telegram alerts and open the link you get there."
    )


def format_link_expired() -> str:
    return (
        "<b>This link has expired or was already used</b>\n"
        "Choose Telegram alerts in EasyKLERP again to get a new one."
    )
