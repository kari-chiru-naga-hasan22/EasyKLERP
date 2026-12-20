from __future__ import annotations

import html
from typing import Any

from .engine import SlotVerdict, TomorrowTriagePlan


def esc(text: Any) -> str:
    return html.escape(str(text or ""), quote=False)


def _verdict_badge(verdict: str) -> str:
    if verdict == "must_attend":
        return "🚨 <b>MUST ATTEND</b>"
    if verdict == "condoned":
        return "⚠️ <b>₹500 Condonation</b>"
    if verdict == "safe":
        return "✅ Safe"
    return "ℹ️ Unmatched"


def _format_slot_line(slot: SlotVerdict) -> str:
    name = esc(slot.course_name)
    code = esc(slot.course_code)
    room_part = f" · {esc(slot.room)}" if slot.room else ""
    p_label = f"{slot.periods}×{esc(slot.ltps)}" if slot.periods > 1 else esc(slot.ltps)
    if not slot.matched:
        return (
            f"• <b>{esc(slot.start_time)}</b> — {name} ({code}, {p_label}){room_part}\n"
            f"  <i>No attendance record matched</i>"
        )
    return (
        f"• <b>{esc(slot.start_time)}</b> — {name} ({p_label}){room_part}\n"
        f"  {slot.current_pct}% → <b>{slot.if_skipped_pct}%</b> if skipped · {_verdict_badge(slot.verdict)}"
    )


def nightly_alert_keyboard(app_base_url: str) -> dict[str, Any]:
    rows: list[list[dict[str, str]]] = []
    if app_base_url:
        rows.append([{"text": "🔄 Refresh Snapshot", "url": app_base_url}])
    rows.append(
        [
            {"text": "🔕 Mute 3d", "callback_data": "mute:3"},
            {"text": "🔕 Mute 7d", "callback_data": "mute:7"},
        ]
    )
    return {"inline_keyboard": rows}


def mute_options_keyboard() -> dict[str, Any]:
    return {
        "inline_keyboard": [
            [
                {"text": "3 Days", "callback_data": "mute:3"},
                {"text": "7 Days", "callback_data": "mute:7"},
            ],
            [{"text": "Until I Unmute", "callback_data": "mute:forever"}],
        ]
    }


def refresh_keyboard(app_base_url: str) -> dict[str, Any] | None:
    if not app_base_url:
        return None
    return {"inline_keyboard": [[{"text": "🔄 Open EasyKLERP", "url": app_base_url}]]}


def format_nightly_alert(plan: TomorrowTriagePlan, age_days: int = 0) -> str:
    header = (
        f"<b>EasyKLERP Alert — {esc(plan.tomorrow_day_label)} ({esc(plan.tomorrow_ymd)})</b>\n"
        f"🚨 {plan.must_attend_count} must-attend · "
        f"⚠️ {plan.condoned_count} condonation · "
        f"✅ {plan.safe_count} safe"
    )
    lines = [header, ""]

    risky = [s for s in plan.slots if s.verdict in ("must_attend", "condoned")]
    for slot in risky:
        lines.append(_format_slot_line(slot))

    compounds = [c for c in plan.compounded if c.compounds_worse]
    if compounds:
        lines.append("")
        lines.append("<b>Multi-period compounding:</b>")
        for c in compounds:
            lines.append(
                f"• {esc(c.course_name)} ({esc(c.components_label)}): skipping all drops "
                f"{c.current_pct}% → <b>{c.after_all_skipped_pct}%</b> ({_verdict_badge(c.after_verdict)})"
            )

    if age_days >= 1:
        lines.append("")
        lines.append(f"<i>Snapshot synced {age_days}d ago (official TCBR mode).</i>")
    return "\n".join(lines)


def format_tomorrow_reply(plan: TomorrowTriagePlan, age_days: int = 0) -> str:
    if plan.is_sunday:
        return f"<b>{esc(plan.tomorrow_day_label)} ({esc(plan.tomorrow_ymd)})</b>\nNo classes scheduled — enjoy Sunday!"
    if not plan.slots:
        return f"<b>{esc(plan.tomorrow_day_label)} ({esc(plan.tomorrow_ymd)})</b>\nNo timetable slots found for tomorrow."

    lines = [
        f"<b>Tomorrow — {esc(plan.tomorrow_day_label)} ({esc(plan.tomorrow_ymd)})</b>",
        f"🚨 {plan.must_attend_count} must-attend · ⚠️ {plan.condoned_count} condonation · ✅ {plan.safe_count} safe",
        "",
    ]
    for slot in plan.slots:
        lines.append(_format_slot_line(slot))

    compounds = [c for c in plan.compounded if c.compounds_worse]
    if compounds:
        lines.append("")
        lines.append("<b>Multi-period compounding:</b>")
        for c in compounds:
            lines.append(
                f"• {esc(c.course_name)} ({esc(c.components_label)}): skipping all drops "
                f"{c.current_pct}% → <b>{c.after_all_skipped_pct}%</b> ({_verdict_badge(c.after_verdict)})"
            )

    if age_days >= 4:
        lines.append("")
        lines.append(f"⚠️ <i>Heads up: snapshot is {age_days} days old. Open EasyKLERP to refresh.</i>")
    return "\n".join(lines)


def format_status_reply(subjects: list[dict[str, Any]], age_days: int = 0) -> str:
    if not subjects:
        return "No attendance snapshot saved yet. Open EasyKLERP to sync."
    lines = ["<b>Official Attendance Status</b>", ""]
    for subj in sorted(
        subjects,
        key=lambda s: int(((s.get("modes") or {}).get("official") or {}).get("percentage") or 0),
    ):
        official = (subj.get("modes") or {}).get("official") or {}
        pct = int(official.get("percentage") or 0)
        name = esc(subj.get("course_name") or subj.get("course_code"))
        bunk85 = (official.get("bunk_85") or {}).get("L") or {}
        bunk75 = (official.get("bunk_75") or {}).get("L") or {}

        if pct >= 85:
            icon = "✅"
            note = f"can skip {bunk85.get('skippable', 0)}L (≥85%)"
        elif pct >= 75:
            icon = "⚠️"
            note = f"need {bunk85.get('recover', 0)}L for 85% · skip {bunk75.get('skippable', 0)}L (≥75%)"
        else:
            icon = "🚨"
            note = f"need {bunk75.get('recover', 0)}L for 75%"
        lines.append(f"{icon} <b>{pct}%</b> — {name}\n  <i>{esc(note)}</i>")

    if age_days >= 4:
        lines.append("")
        lines.append(f"⚠️ <i>Snapshot is {age_days} days old. Open EasyKLERP to refresh.</i>")
    return "\n".join(lines)


def format_stale_nudge(age_days: int) -> str:
    return (
        f"<b>Snapshot needs a refresh</b>\n"
        f"Your EasyKLERP attendance snapshot is <b>{age_days} days old</b>, so nightly bunk math is paused.\n"
        f"Open EasyKLERP once to silently sync your latest ERP data."
    )


def format_linked_welcome(roll_masked: str) -> str:
    return (
        f"<b>Connected to EasyKLERP ({esc(roll_masked)})</b>\n"
        f"Zero passwords stored — only your attendance &amp; timetable snapshot.\n"
        f"I'll ping you at <b>8:30 PM IST</b> only when skipping tomorrow puts a subject below 85%.\n\n"
        f"<b>Commands</b>\n"
        f"/tomorrow — Tomorrow's skip triage\n"
        f"/status — Subject-wise attendance\n"
        f"/mute — Pause nightly alerts\n"
        f"/unmute — Resume nightly alerts\n"
        f"/stop — Disconnect &amp; delete data"
    )


def format_start_unlinked() -> str:
    return (
        "<b>Welcome to EasyKLERP Alerts</b>\n"
        "To connect in 2 taps (no second login), open EasyKLERP and tap <b>Telegram Alerts</b> in the header."
    )


def format_token_expired() -> str:
    return (
        "<b>Link expired or already used</b>\n"
        "Please reopen EasyKLERP and tap <b>Telegram Alerts</b> again to generate a fresh link."
    )
