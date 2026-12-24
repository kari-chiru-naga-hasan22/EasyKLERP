/**
 * End-of-semester attendance forecast.
 *
 * The number of classes left comes from the timetable and the academic calendar (Sundays,
 * holidays and exam weeks removed), then is scaled by how many scheduled classes have really
 * been held so far. The per-subject planner starts from these same numbers.
 */
import { calculateInstructionalWeekdays, type AcademicCalendarConfig } from "./academicCalendar";
import {
  ceilPercent,
  effectiveConductedForMode,
  getComponentWeight,
  maxSkippable,
} from "./attendanceMath";
import { addDaysIso, getIstTodayIso, type DerivedSemesterBoundaries } from "./semesterEngine";
import {
  countWeeklyPeriodsByComponent,
  normalizeCourseCode,
  normalizeLtps,
  type LtpsType,
} from "./semesterProjection";
import type { AttendanceSubject, TcbrMode, TimetableResponse, TimetableSlot } from "./types";

type CalendarRules = Pick<AcademicCalendarConfig, "holidays" | "exclusions">;

export interface SubjectForecast {
  course_code: string;
  course_name: string;
  currentPct: number;
  /** Classes still expected, per component type. */
  estimatedRemainingPeriods: Partial<Record<LtpsType, number>>;
  estimatedRemainingWeightedDenom: number;
  maxPossibleFinalPct: number;
  /** Classes of `skipUnit` that can be missed while still finishing at 85% / 75%. */
  maxSafeBunks85: number;
  maxSafeBunks75: number;
  skipUnit: LtpsType;
}

export interface SemesterForecastResult {
  /** Working days left on the calendar. */
  calendarWorkingDays: number;
  /** The same, allowing for classes that usually get cancelled. */
  estimatedRemainingWorkingDays: number;
  estimatedHolidaysLeft: number;
  empiricalWorkingFactor: number;
  subjects: SubjectForecast[];
}

const LTPS: LtpsType[] = ["L", "T", "P", "S"];
const WEEKDAYS = ["MON", "TUE", "WED", "THU", "FRI", "SAT"] as const;
const DEFAULT_FACTOR = 0.88;

function asTimetable(weekly?: Record<string, TimetableSlot[]>): TimetableResponse | null {
  return weekly ? { synced_at: "", weekly, today_day: "", today: [] } : null;
}

function countScheduledPeriods(
  timetable: TimetableResponse | null,
  courseCode: string,
  rules: CalendarRules,
  fromIso: string,
  toIso: string
): Record<LtpsType, number> {
  const weekly = countWeeklyPeriodsByComponent(timetable, courseCode);
  const out: Record<LtpsType, number> = { L: 0, T: 0, P: 0, S: 0 };
  for (const type of LTPS) {
    const days = calculateInstructionalWeekdays(rules as AcademicCalendarConfig, fromIso, toIso, type);
    out[type] = WEEKDAYS.reduce((sum, d) => sum + (weekly[type][d] || 0) * days[d], 0);
  }
  return out;
}

/**
 * Share of scheduled classes that have really been held since the semester started,
 * kept within [0.78, 0.98]. Early in the semester there is too little data, so 0.88 is used.
 */
export function computeEmpiricalWorkingFactor(params: {
  subjects: AttendanceSubject[];
  weeklyTimetable?: Record<string, TimetableSlot[]>;
  semesterStartDate: string;
  todayIso?: string;
  rules?: CalendarRules;
}): number {
  const yesterday = addDaysIso(params.todayIso || getIstTodayIso(), -1);
  if (!params.weeklyTimetable || addDaysIso(params.semesterStartDate, 14) > yesterday) {
    return DEFAULT_FACTOR;
  }
  const rules = params.rules || { holidays: [], exclusions: [] };
  const timetable = asTimetable(params.weeklyTimetable);

  let scheduled = 0;
  let conducted = 0;
  for (const subj of params.subjects) {
    const periods = countScheduledPeriods(
      timetable,
      subj.course_code,
      rules,
      params.semesterStartDate,
      yesterday
    );
    const subjectScheduled = LTPS.reduce((sum, t) => sum + periods[t], 0);
    if (subjectScheduled === 0) continue; // Not in the timetable, so nothing to compare with
    scheduled += subjectScheduled;
    conducted += subj.components.reduce((sum, c) => sum + Math.max(0, c.conducted || 0), 0);
  }
  if (scheduled <= 0 || conducted <= 0) return DEFAULT_FACTOR;
  return Math.round(Math.min(0.98, Math.max(0.78, conducted / scheduled)) * 100) / 100;
}

export function forecastSemesterAttendance(params: {
  subjects: AttendanceSubject[];
  weeklyTimetable?: Record<string, TimetableSlot[]>;
  boundaries: DerivedSemesterBoundaries;
  rules?: CalendarRules;
  tcbrMode?: TcbrMode;
  todayIso?: string;
  customLastWorkingDay?: string;
  extraHolidaysCount?: number;
}): SemesterForecastResult {
  const today = params.todayIso || getIstTodayIso();
  const tomorrow = addDaysIso(today, 1);
  const start =
    tomorrow > params.boundaries.semesterStartDate ? tomorrow : params.boundaries.semesterStartDate;
  const end = params.customLastWorkingDay || params.boundaries.lastWorkingDay;
  const mode = params.tcbrMode || "official";
  const rules = params.rules || { holidays: [], exclusions: [] };
  const timetable = asTimetable(params.weeklyTimetable);

  const calendarDays = calculateInstructionalWeekdays(rules as AcademicCalendarConfig, start, end, "L");
  const calendarWorkingDays = calendarDays.totalDays;
  const holidaysLeft = rules.holidays.filter(
    (h) =>
      h.enabled && h.date >= start && h.date <= end && new Date(`${h.date}T00:00:00Z`).getUTCDay() !== 0
  ).length;

  const factor = computeEmpiricalWorkingFactor({
    subjects: params.subjects,
    weeklyTimetable: params.weeklyTimetable,
    semesterStartDate: params.boundaries.semesterStartDate,
    todayIso: today,
    rules,
  });

  const extraHolidays = Math.max(0, params.extraHolidaysCount || 0);
  const estimatedDays = Math.max(0, Math.round(calendarWorkingDays * factor) - extraHolidays);
  const scale = calendarWorkingDays > 0 ? estimatedDays / calendarWorkingDays : 0;

  const subjects = params.subjects.map((subj): SubjectForecast => {
    const scheduled = countScheduledPeriods(
      timetable,
      normalizeCourseCode(subj.course_code),
      rules,
      start,
      end
    );
    let attended = 0;
    let conducted = 0;
    const types = new Set<LtpsType>();
    for (const comp of subj.components) {
      const weight = getComponentWeight(comp.ltps);
      attended += comp.attended * weight;
      conducted += effectiveConductedForMode(comp.conducted, comp.tcbr, comp.fr_date, mode) * weight;
      types.add(normalizeLtps(comp.ltps));
    }
    // Before the first attendance entry, use the component types in the timetable
    if (types.size === 0) LTPS.filter((t) => scheduled[t] > 0).forEach((t) => types.add(t));

    const remaining: Partial<Record<LtpsType, number>> = {};
    let remainingWeighted = 0;
    for (const type of LTPS) {
      if (!types.has(type)) continue;
      remaining[type] = Math.round(scheduled[type] * scale);
      remainingWeighted += (remaining[type] || 0) * getComponentWeight(type);
    }

    const skipUnit = LTPS.find((t) => (remaining[t] || 0) > 0) || "L";
    const finalNum = attended + remainingWeighted;
    const finalDen = conducted + remainingWeighted;
    const skippable = (target: number) =>
      maxSkippable(finalNum, finalDen, getComponentWeight(skipUnit), target, remaining[skipUnit] || 0);

    return {
      course_code: subj.course_code,
      course_name: subj.course_name,
      currentPct: ceilPercent(attended, conducted),
      estimatedRemainingPeriods: remaining,
      estimatedRemainingWeightedDenom: remainingWeighted,
      maxPossibleFinalPct: ceilPercent(finalNum, finalDen),
      maxSafeBunks85: skippable(85),
      maxSafeBunks75: skippable(75),
      skipUnit,
    };
  });

  return {
    calendarWorkingDays,
    estimatedRemainingWorkingDays: estimatedDays,
    estimatedHolidaysLeft: holidaysLeft + Math.max(0, calendarWorkingDays - estimatedDays),
    empiricalWorkingFactor: factor,
    subjects,
  };
}
