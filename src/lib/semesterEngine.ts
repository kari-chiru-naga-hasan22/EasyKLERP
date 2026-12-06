import { LTPS_WEIGHTS } from "./attendanceMath";
import type { HolidayItem, AcademicCalendarConfig } from "./academicCalendar";
import type { AttendanceSubject, TcbrMode, TimetableSlot } from "./types";

export interface DerivedSemesterBoundaries {
  academicYear: string;
  semesterLabel: string;
  semesterStartDate: string; // YYYY-MM-DD
  lastWorkingDay: string;    // YYYY-MM-DD
  endSemExamDate: string;    // YYYY-MM-DD
  teachingWeeks: number;
  phase: "pre_term" | "classes" | "exam_week" | "post_term";
  source: "calendar" | "handout" | "inferred";
}

export interface ComponentRemainingEstimate {
  ltps: string;
  weight: number;
  remainingPeriods: number;
}

export interface SubjectForecast {
  course_code: string;
  course_name: string;
  currentAttendedWeighted: number;
  currentConductedWeighted: number;
  currentPct: number;
  estimatedRemainingPeriods: Record<string, number>;
  estimatedRemainingWeightedDenom: number;
  maxPossibleFinalPct: number;
  maxSafeBunks85: number;
  maxSafeBunks75: number;
}

export interface SemesterForecastResult {
  estimatedRemainingWorkingDays: number;
  estimatedHolidaysLeft: number;
  empiricalWorkingFactor: number;
  subjects: SubjectForecast[];
}

const WEEKDAY_KEYS = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"] as const;

export function getIstTodayIso(now: Date = new Date()): string {
  const ist = new Date(now.getTime() + 5.5 * 3600 * 1000);
  return ist.toISOString().slice(0, 10);
}

export function addDaysIso(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function diffDaysIso(startIso: string, endIso: string): number {
  const a = new Date(`${startIso}T00:00:00Z`).getTime();
  const b = new Date(`${endIso}T00:00:00Z`).getTime();
  return Math.round((b - a) / 86400000);
}

export function parseAcademicYearSpan(yearLabel: string, refDate: Date = new Date()): [number, number] {
  const m = (yearLabel || "").match(/(\d{4})\s*[-/]\s*(\d{2,4})/);
  if (m) {
    const y1 = Number(m[1]);
    const y2Raw = Number(m[2]);
    const y2 = y2Raw >= 100 ? y2Raw : Math.floor(y1 / 100) * 100 + y2Raw;
    return [y1, y2];
  }
  const yr = refDate.getFullYear();
  return refDate.getMonth() + 1 >= 6 ? [yr, yr + 1] : [yr - 1, yr];
}

/**
 * Layer 2: Dynamically instantiate recurring fixed Indian national/public holidays
 * for any academic year (e.g. 2027-2028, 2028-2029) without manual updates.
 */
export function generateRecurringHolidays(startYear: number, endYear: number): HolidayItem[] {
  const defs = [
    { slug: "indep", month: 8, day: 15, name: "Independence Day" },
    { slug: "gandhi", month: 10, day: 2, name: "Mahatma Gandhi Jayanti" },
    { slug: "xmas", month: 12, day: 25, name: "Christmas" },
    { slug: "ny", month: 1, day: 1, name: "New Year Day" },
    { slug: "rep", month: 1, day: 26, name: "Republic Day" },
  ];
  const out: HolidayItem[] = [];
  const seen = new Set<string>();
  for (let yr = startYear; yr <= endYear; yr += 1) {
    for (const def of defs) {
      if (yr === startYear && def.month < 6) continue;
      if (yr === endYear && def.month > 6) continue;
      const iso = `${String(yr).padStart(4, "0")}-${String(def.month).padStart(2, "0")}-${String(def.day).padStart(2, "0")}`;
      if (!seen.has(iso)) {
        seen.add(iso);
        out.push({
          id: `h_${def.slug}_${yr}`,
          name: def.name,
          date: iso,
          enabled: true,
        });
      }
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

export function deriveDynamicSemesterBoundaries(params: {
  yearLabel: string;
  semLabel: string;
  endSemExamDate?: string | null;
  earliestAttendanceDate?: string | null;
  calendarConfig?: AcademicCalendarConfig | null;
  todayIso?: string;
}): DerivedSemesterBoundaries {
  const today = params.todayIso || getIstTodayIso();
  const [y1, y2] = parseAcademicYearSpan(params.yearLabel);
  const ayLabel = `${y1}-${y2}`;
  const semL = (params.semLabel || "").toLowerCase();
  const isSummer = semL.includes("summer");
  const isEven = semL.includes("even");
  const teachingWeeks = isSummer ? 6 : 16;

  // Priority 1: Authoritative calendarConfig matching the active academic year
  const cfg = params.calendarConfig;
  const cfgMatchesYear =
    cfg &&
    (cfg.academicYear === ayLabel ||
      (cfg.termKey && cfg.termKey.includes(ayLabel)));

  let semesterStartDate = "";
  let lastWorkingDay = "";
  let endSemExamDate = "";
  let source: DerivedSemesterBoundaries["source"] = "inferred";

  if (cfgMatchesYear && cfg?.classworkStart && cfg?.lastInstructionDay) {
    semesterStartDate = cfg.classworkStart;
    lastWorkingDay = cfg.lastInstructionDay;
    endSemExamDate = cfg.endExamsStart || addDaysIso(lastWorkingDay, 4);
    source = "calendar";
  } else {
    semesterStartDate =
      params.earliestAttendanceDate ||
      (isSummer
        ? `${y2}-05-15`
        : isEven
          ? `${y1}-12-20`
          : `${y1}-07-15`);

    if (params.endSemExamDate && params.endSemExamDate > semesterStartDate) {
      endSemExamDate = params.endSemExamDate;
      lastWorkingDay = addDaysIso(endSemExamDate, -3);
      source = "handout";
    } else {
      lastWorkingDay = addDaysIso(semesterStartDate, teachingWeeks * 7);
      endSemExamDate = addDaysIso(lastWorkingDay, 4);
      source = "inferred";
    }
  }

  let phase: DerivedSemesterBoundaries["phase"] = "classes";
  if (today < semesterStartDate) {
    phase = "pre_term";
  } else if (today > addDaysIso(endSemExamDate, 14)) {
    phase = "post_term";
  } else if (today > lastWorkingDay) {
    phase = "exam_week";
  }

  return {
    academicYear: ayLabel,
    semesterLabel: params.semLabel || (isSummer ? "Summer Term" : isEven ? "Even Sem" : "Odd Sem"),
    semesterStartDate,
    lastWorkingDay,
    endSemExamDate,
    teachingWeeks,
    phase,
    source,
  };
}

/**
 * Layer 3: Compare actual Total Conducted periods elapsed since semesterStartDate
 * against theoretical timetable_periods_per_week * elapsed_weeks.
 * Clamped cleanly between [0.78, 0.98], defaulting to 0.88 early in the semester.
 */
export function computeEmpiricalWorkingFactor(params: {
  subjects: AttendanceSubject[];
  weeklyTimetable?: Record<string, TimetableSlot[]>;
  semesterStartDate: string;
  todayIso?: string;
}): number {
  const today = params.todayIso || getIstTodayIso();
  const elapsedDays = diffDaysIso(params.semesterStartDate, today);
  const elapsedWeeks = elapsedDays / 7;
  if (elapsedWeeks < 2 || !params.weeklyTimetable) {
    return 0.88;
  }

  let weeklySlotsTotal = 0;
  for (const day of ["MON", "TUE", "WED", "THU", "FRI", "SAT"]) {
    const slots = params.weeklyTimetable[day] || [];
    weeklySlotsTotal += slots.filter((s) => s.course_code).length;
  }
  const actualConductedTotal = params.subjects.reduce(
    (sum, s) =>
      sum + s.components.reduce((cs, c) => cs + Math.max(0, c.conducted || 0), 0),
    0
  );

  if (weeklySlotsTotal <= 0 || actualConductedTotal <= 0) {
    return 0.88;
  }

  const theoreticalTotal = weeklySlotsTotal * elapsedWeeks;
  if (theoreticalTotal <= 0) return 0.88;
  const ratio = actualConductedTotal / theoreticalTotal;
  return Math.round(Math.min(0.98, Math.max(0.78, ratio)) * 100) / 100;
}

/**
 * Walk day-by-day from tomorrow (IST) to lastWorkingDay, skipping Sundays,
 * known holidays, and 0-slot weekdays, and scale by empiricalWorkingFactor.
 */
export function forecastSemesterAttendance(params: {
  subjects: AttendanceSubject[];
  weeklyTimetable?: Record<string, TimetableSlot[]>;
  boundaries: DerivedSemesterBoundaries;
  holidays: HolidayItem[];
  tcbrMode?: TcbrMode;
  todayIso?: string;
  customLastWorkingDay?: string;
  extraHolidaysCount?: number;
}): SemesterForecastResult {
  const today = params.todayIso || getIstTodayIso();
  const tomorrow = addDaysIso(today, 1);
  const endDay = params.customLastWorkingDay || params.boundaries.lastWorkingDay;
  const tcbrMode = params.tcbrMode || "official";

  const holidaySet = new Set(
    (params.holidays || []).filter((h) => h.enabled).map((h) => h.date)
  );

  // Count weekday occurrences and per-course-ltps periods per weekday
  const activeWeekdays = new Set<string>();
  const periodsByDayCourseLtps: Record<string, Record<string, number>> = {};
  for (const day of ["MON", "TUE", "WED", "THU", "FRI", "SAT"]) {
    const slots = params.weeklyTimetable?.[day] || [];
    const map: Record<string, number> = {};
    for (const sl of slots) {
      const code = (sl.course_code || "").trim().toUpperCase();
      const ltps = (sl.ltps || "L").trim().toUpperCase();
      if (!code) continue;
      activeWeekdays.add(day);
      const k = `${code}|${ltps}`;
      map[k] = (map[k] || 0) + 1;
    }
    periodsByDayCourseLtps[day] = map;
  }
  const hasTimetable = activeWeekdays.size > 0;

  let rawWorkingDays = 0;
  let explicitHolidaysLeft = 0;
  const rawPeriodsByCourseLtps: Record<string, number> = {};

  if (tomorrow <= endDay) {
    let cursor = tomorrow;
    let guard = 0;
    while (cursor <= endDay && guard < 240) {
      guard += 1;
      const dow = new Date(`${cursor}T00:00:00Z`).getUTCDay();
      const dayKey = WEEKDAY_KEYS[dow];
      if (dow !== 0) {
        if (holidaySet.has(cursor)) {
          explicitHolidaysLeft += 1;
        } else if (!hasTimetable || activeWeekdays.has(dayKey)) {
          rawWorkingDays += 1;
          const dayMap = periodsByDayCourseLtps[dayKey] || {};
          for (const [k, cnt] of Object.entries(dayMap)) {
            rawPeriodsByCourseLtps[k] = (rawPeriodsByCourseLtps[k] || 0) + cnt;
          }
        }
      }
      cursor = addDaysIso(cursor, 1);
    }
  }

  const empiricalFactor = computeEmpiricalWorkingFactor({
    subjects: params.subjects,
    weeklyTimetable: params.weeklyTimetable,
    semesterStartDate: params.boundaries.semesterStartDate,
    todayIso: today,
  });

  const extraHol = Math.max(0, params.extraHolidaysCount || 0);
  const scaledDays = Math.max(
    0,
    Math.round(rawWorkingDays * empiricalFactor) - extraHol
  );
  const effectiveScale = rawWorkingDays > 0 ? scaledDays / rawWorkingDays : 0;
  const estimatedHolidaysLeft =
    explicitHolidaysLeft + Math.max(0, rawWorkingDays - scaledDays);

  const subjects: SubjectForecast[] = params.subjects.map((subj) => {
    const code = subj.course_code.trim().toUpperCase();
    let curAttW = 0;
    let curConW = 0;
    let remDenomW = 0;
    const remPeriods: Record<string, number> = {};

    for (const comp of subj.components) {
      const ltps = comp.ltps.trim().toUpperCase();
      const wt = LTPS_WEIGHTS[ltps] ?? 100;
      const effCon =
        tcbrMode === "raw"
          ? comp.conducted
          : tcbrMode === "all_tcbr"
            ? Math.max(0, comp.conducted - comp.tcbr)
            : Math.max(0, comp.conducted - (comp.fr_date === "Y" ? comp.tcbr : 0));
      curAttW += comp.attended * wt;
      curConW += effCon * wt;

      const rawRem = rawPeriodsByCourseLtps[`${code}|${ltps}`] || 0;
      const estRem = Math.max(0, Math.round(rawRem * effectiveScale));
      remPeriods[ltps] = estRem;
      remDenomW += estRem * wt;
    }

    const currentPct = curConW > 0 ? Math.ceil(Number(((curAttW / curConW) * 100).toFixed(6))) : 0;
    const finalTotalDenom = curConW + remDenomW;
    const maxPossibleFinalPct =
      finalTotalDenom > 0
        ? Math.ceil(Number((((curAttW + remDenomW) / finalTotalDenom) * 100).toFixed(6)))
        : currentPct;

    // Max weighted points skippable while staying >= 85% or >= 75% at end of semester
    const maxSkippable85W = Math.max(0, curAttW + remDenomW - 0.85 * finalTotalDenom);
    const maxSkippable75W = Math.max(0, curAttW + remDenomW - 0.75 * finalTotalDenom);
    const maxSafeBunks85 = Math.floor(maxSkippable85W / 100);
    const maxSafeBunks75 = Math.floor(maxSkippable75W / 100);

    return {
      course_code: subj.course_code,
      course_name: subj.course_name,
      currentAttendedWeighted: curAttW,
      currentConductedWeighted: curConW,
      currentPct,
      estimatedRemainingPeriods: remPeriods,
      estimatedRemainingWeightedDenom: remDenomW,
      maxPossibleFinalPct,
      maxSafeBunks85,
      maxSafeBunks75,
    };
  });

  return {
    estimatedRemainingWorkingDays: scaledDays,
    estimatedHolidaysLeft,
    empiricalWorkingFactor: empiricalFactor,
    subjects,
  };
}
