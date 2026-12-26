import type { AcademicCalendarConfig } from "./academicCalendar";
import { getSlotTimeRange, MAX_PERIOD } from "./periodTimings";
import type { TimetableResponse } from "./types";

const DAY_TO_INDEX: Record<string, number> = {
  SUN: 0,
  MON: 1,
  TUE: 2,
  WED: 3,
  THU: 4,
  FRI: 5,
  SAT: 6,
};

function toIcsDate(isoDate: string): string {
  return isoDate.replace(/-/g, "");
}

function toIcsTime(hhmm: string): string {
  const [hours, minutes] = hhmm.split(":");
  return `${hours.padStart(2, "0")}${minutes}00`;
}

function escapeIcsText(val: string): string {
  return (val || "")
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\n/g, "\\n");
}

function findFirstDateForWeekday(startIso: string, targetWeekday: number): string {
  const d = new Date(startIso + "T00:00:00");
  if (isNaN(d.getTime())) return startIso;
  while (d.getDay() !== targetWeekday) {
    d.setDate(d.getDate() + 1);
  }
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function collectExcludedDatesForWeekday(
  config: AcademicCalendarConfig,
  targetWeekday: number,
  ltps: string
): string[] {
  const excluded = new Set<string>();

  for (const h of config.holidays || []) {
    if (!h.enabled) continue;
    const d = new Date(h.date + "T00:00:00");
    if (!isNaN(d.getTime()) && d.getDay() === targetWeekday) {
      excluded.add(h.date);
    }
  }

  for (const ex of config.exclusions || []) {
    if (!ex.enabled) continue;
    if (ex.appliesTo === "p_only" && ltps !== "P") continue;
    const curr = new Date(ex.startDate + "T00:00:00");
    const end = new Date(ex.endDate + "T00:00:00");
    if (isNaN(curr.getTime()) || isNaN(end.getTime())) continue;
    while (curr <= end) {
      if (curr.getDay() === targetWeekday) {
        const y = curr.getFullYear();
        const m = String(curr.getMonth() + 1).padStart(2, "0");
        const day = String(curr.getDate()).padStart(2, "0");
        excluded.add(`${y}-${m}-${day}`);
      }
      curr.setDate(curr.getDate() + 1);
    }
  }

  return Array.from(excluded).sort();
}

export function generateTimetableIcs(
  timetable: TimetableResponse,
  calendarConfig: AcademicCalendarConfig
): string {
  const startWindow = calendarConfig.classworkStart || "2026-12-22";
  const endWindow = calendarConfig.lastInstructionDay || "2027-04-14";
  const untilIcs = `${toIcsDate(endWindow)}T235959Z`;

  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//EasyKLERP//KL University Timetable//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "X-WR-CALNAME:EasyKLERP Timetable",
    "X-WR-TIMEZONE:Asia/Kolkata",
  ];

  const weekly = timetable.weekly || {};
  let uidCounter = 1;

  for (const [dayKeyRaw, slots] of Object.entries(weekly)) {
    const dayKey = dayKeyRaw.toUpperCase().slice(0, 3);
    const weekdayIdx = DAY_TO_INDEX[dayKey];
    if (weekdayIdx === undefined || !Array.isArray(slots)) continue;

    const firstDateIso = findFirstDateForWeekday(startWindow, weekdayIdx);

    for (const slot of slots) {
      if (slot.period_start < 1 || slot.period_start > MAX_PERIOD) continue;
      const { startTime, endTime } = getSlotTimeRange(slot);
      if (!startTime || !endTime) continue;
      const startIcsTime = toIcsTime(startTime);
      const endIcsTime = toIcsTime(endTime);
      const firstDateCompact = toIcsDate(firstDateIso);
      const ltps = (slot.ltps || "L").toUpperCase();

      const summary = `${slot.course_code} (${ltps}) - ${slot.course_name || slot.label}`;
      const description = `${slot.label}, period ${slot.period_start}${
        slot.period_end > slot.period_start ? ` to ${slot.period_end}` : ""
      }`;
      const exdates = collectExcludedDatesForWeekday(calendarConfig, weekdayIdx, ltps);

      lines.push("BEGIN:VEVENT");
      lines.push(`UID:easyklerp-${dayKey}-${slot.course_code}-${uidCounter++}@easyklerp.local`);
      lines.push(`DTSTAMP:${firstDateCompact}T000000Z`);
      lines.push(`DTSTART;TZID=Asia/Kolkata:${firstDateCompact}T${startIcsTime}`);
      lines.push(`DTEND;TZID=Asia/Kolkata:${firstDateCompact}T${endIcsTime}`);
      lines.push(`RRULE:FREQ=WEEKLY;UNTIL=${untilIcs}`);

      if (exdates.length > 0) {
        const exValues = exdates.map((d) => `${toIcsDate(d)}T${startIcsTime}`).join(",");
        lines.push(`EXDATE;TZID=Asia/Kolkata:${exValues}`);
      }

      lines.push(`SUMMARY:${escapeIcsText(summary)}`);
      if (slot.room) {
        lines.push(`LOCATION:${escapeIcsText(`Room ${slot.room}`)}`);
      }
      lines.push(`DESCRIPTION:${escapeIcsText(description)}`);
      lines.push("BEGIN:VALARM");
      lines.push("ACTION:DISPLAY");
      lines.push(`DESCRIPTION:${escapeIcsText(`${slot.course_code} (${ltps}) starts in 10 mins`)}`);
      lines.push("TRIGGER:-PT10M");
      lines.push("END:VALARM");
      lines.push("END:VEVENT");
    }
  }

  lines.push("END:VCALENDAR");
  return lines.join("\r\n");
}

export function downloadTimetableIcs(
  timetable: TimetableResponse,
  calendarConfig: AcademicCalendarConfig,
  yearLabel = "2026-2027",
  semLabel = "Even_Sem"
): void {
  const icsContent = generateTimetableIcs(timetable, calendarConfig);
  const blob = new Blob([icsContent], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const safeYear = yearLabel.replace(/[^a-zA-Z0-9_-]+/g, "_");
  const safeSem = semLabel.replace(/[^a-zA-Z0-9_-]+/g, "_");

  const a = document.createElement("a");
  a.href = url;
  a.download = `EasyKLERP_Timetable_${safeYear}_${safeSem}.ics`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
