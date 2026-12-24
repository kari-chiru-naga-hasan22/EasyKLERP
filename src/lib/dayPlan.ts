import type { AcademicCalendarConfig } from "./academicCalendar";
import { addDaysIso } from "./semesterEngine";
import type { TimetableSlot } from "./types";

export type DayKind = "class" | "sunday" | "holiday" | "exam" | "before" | "after";

export interface DayInfo {
  iso: string;
  /** SUN, MON... as used in the timetable. */
  dayKey: string;
  kind: DayKind;
  /** The holiday or the exams, when the calendar names one. */
  name: string;
}

const DAY_KEYS = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];

const dayKeyOf = (iso: string): string => DAY_KEYS[new Date(`${iso}T00:00:00Z`).getUTCDay()];

/**
 * What kind of day this is on the academic calendar.
 * `classesCounted` says the register already has classes: the term has started then, whatever the
 * calendar says.
 */
export function describeDay(
  calendar: AcademicCalendarConfig | null | undefined,
  iso: string,
  { classesCounted = false } = {}
): DayInfo {
  const day = (kind: DayKind, name = ""): DayInfo => ({ iso, dayKey: dayKeyOf(iso), kind, name });
  if (day("class").dayKey === "SUN") return day("sunday");
  if (!calendar) return day("class");

  const holiday = calendar.holidays.find((h) => h.enabled && h.date === iso);
  if (holiday) return day("holiday", holiday.name);

  if (calendar.endExamsStart && iso >= calendar.endExamsStart) {
    const lastExam = calendar.endExamsEnd || calendar.endExamsStart;
    if (iso <= lastExam) return day("exam", "End-semester exams");
  }
  if (calendar.lastInstructionDay && iso > calendar.lastInstructionDay) return day("after");
  if (calendar.classworkStart && iso < calendar.classworkStart && !classesCounted) return day("before");

  const exams = calendar.exclusions.find(
    (ex) =>
      ex.enabled &&
      ex.appliesTo === "all" &&
      !ex.alongWithClasswork &&
      iso >= ex.startDate &&
      iso <= ex.endDate
  );
  return exams ? day("exam", exams.name) : day("class");
}

/** The first day after `fromIso` with classes, and the days in between that have none. */
export function findNextClassDay(
  calendar: AcademicCalendarConfig | null | undefined,
  weekly: Record<string, TimetableSlot[]> | null | undefined,
  fromIso: string,
  options: { classesCounted?: boolean } = {}
): { day: DayInfo; daysAway: number; skipped: DayInfo[] } | null {
  if (!weekly) return null;
  const skipped: DayInfo[] = [];
  for (let daysAway = 1; daysAway <= 45; daysAway += 1) {
    const day = describeDay(calendar, addDaysIso(fromIso, daysAway), options);
    if (day.kind === "after") return null;
    if (day.kind === "class" && weekly[day.dayKey]?.length) return { day, daysAway, skipped };
    skipped.push(day);
  }
  return null;
}
