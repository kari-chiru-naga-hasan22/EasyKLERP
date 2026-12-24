import type { HolidayItem, AcademicCalendarConfig } from "./academicCalendar";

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
