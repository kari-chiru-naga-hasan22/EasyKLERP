/**
 * Academic Calendar & Instructional Weekday Engine for EasyKLERP.
 * Manages instructional days, semester windows, holiday overrides,
 * and exam/event exclusions with component awareness (e.g. Lab In-Sem).
 */

export interface HolidayItem {
  id: string;
  date: string; // YYYY-MM-DD
  name: string;
  enabled: boolean;
  isCustom?: boolean;
}

export interface ExamEventExclusion {
  id: string;
  name: string;
  startDate: string; // YYYY-MM-DD
  endDate: string;   // YYYY-MM-DD
  enabled: boolean;
  appliesTo: "all" | "p_only"; // "all" for all components, "p_only" for Labs/Practicals
}

export interface AcademicCalendarConfig {
  termKey: string;
  classworkStart: string; // YYYY-MM-DD
  lastInstructionDay: string; // YYYY-MM-DD (Detention is next day, Sem End later)
  exclusions: ExamEventExclusion[];
  holidays: HolidayItem[];
}

export interface WeekdayCounts {
  MON: number;
  TUE: number;
  WED: number;
  THU: number;
  FRI: number;
  SAT: number;
  totalDays: number;
}

export const DEFAULT_EVEN_SEM_2026_27: AcademicCalendarConfig = {
  termKey: "2026-2027|Even Sem",
  classworkStart: "2026-12-22",
  lastInstructionDay: "2027-04-14",
  exclusions: [
    {
      id: "semin1",
      name: "SEM IN-1 Exams",
      startDate: "2027-02-08",
      endDate: "2027-02-13",
      enabled: true,
      appliesTo: "all",
    },
    {
      id: "cultural",
      name: "Cultural Immersion Week",
      startDate: "2027-03-12",
      endDate: "2027-03-13",
      enabled: true,
      appliesTo: "all",
    },
    {
      id: "lab_insem",
      name: "Lab In-Sem Exams",
      startDate: "2027-03-15",
      endDate: "2027-03-20",
      enabled: true,
      appliesTo: "p_only",
    },
    {
      id: "semin2",
      name: "SEM IN-2 Exams",
      startDate: "2027-04-12",
      endDate: "2027-04-17",
      enabled: true,
      appliesTo: "all",
    },
  ],
  holidays: [
    { id: "h1", date: "2026-12-25", name: "Christmas", enabled: true },
    { id: "h2", date: "2027-01-01", name: "New Year's Day", enabled: true },
    { id: "h3", date: "2027-01-14", name: "Bhogi / Sankranti", enabled: true },
    { id: "h4", date: "2027-01-15", name: "Makara Sankranti", enabled: true },
    { id: "h5", date: "2027-01-16", name: "Kanuma", enabled: true },
    { id: "h6", date: "2027-01-26", name: "Republic Day", enabled: true },
    { id: "h7", date: "2027-03-06", name: "Maha Shivaratri", enabled: true },
    { id: "h8", date: "2027-03-22", name: "Holi", enabled: true },
    { id: "h9", date: "2027-03-26", name: "Good Friday", enabled: true },
    { id: "h10", date: "2027-04-08", name: "Ugadi", enabled: true },
    { id: "h11", date: "2027-04-14", name: "Ambedkar Jayanti", enabled: true },
  ],
};

const STORAGE_PREFIX = "easyklerp_academic_calendar_v2:";

export function getAcademicCalendarConfig(termKey = "2026-2027|Even Sem"): AcademicCalendarConfig {
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${termKey}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.classworkStart && parsed.lastInstructionDay) {
        return parsed;
      }
    }
  } catch {
    // Fall back to default preset
  }

  if (termKey === "2026-2027|Even Sem" || termKey.includes("Even")) {
    return JSON.parse(JSON.stringify(DEFAULT_EVEN_SEM_2026_27));
  }

  // Generic fallback for any other term
  return {
    termKey,
    classworkStart: "2026-07-15",
    lastInstructionDay: "2026-11-20",
    exclusions: [],
    holidays: [],
  };
}

export function saveAcademicCalendarConfig(config: AcademicCalendarConfig): void {
  try {
    localStorage.setItem(`${STORAGE_PREFIX}${config.termKey}`, JSON.stringify(config));
  } catch {
    // Ignore storage quota errors
  }
}

export function resetAcademicCalendarConfig(termKey = "2026-2027|Even Sem"): AcademicCalendarConfig {
  try {
    localStorage.removeItem(`${STORAGE_PREFIX}${termKey}`);
  } catch {
    // Ignore
  }
  return getAcademicCalendarConfig(termKey);
}

export const getDefaultCalendarConfig = resetAcademicCalendarConfig;

const DAY_MAP: Record<number, keyof Omit<WeekdayCounts, "totalDays">> = {
  1: "MON",
  2: "TUE",
  3: "WED",
  4: "THU",
  5: "FRI",
  6: "SAT",
};

/**
 * Compute instructional weekdays in range [startDateStr, endDateStr].
 * Skips Sundays, active exam/event exclusions (taking component type into account),
 * and enabled holidays.
 *
 * @param config Active Academic Calendar config
 * @param startDateStr Inclusive start date in YYYY-MM-DD
 * @param endDateStr Inclusive end date in YYYY-MM-DD (typically lastInstructionDay)
 * @param componentType "L" | "T" | "P" | "S"
 */
export function calculateInstructionalWeekdays(
  config: AcademicCalendarConfig,
  startDateStr: string,
  endDateStr: string,
  componentType: "L" | "T" | "P" | "S" = "L"
): WeekdayCounts {
  const counts: WeekdayCounts = {
    MON: 0,
    TUE: 0,
    WED: 0,
    THU: 0,
    FRI: 0,
    SAT: 0,
    totalDays: 0,
  };

  const start = new Date(startDateStr + "T00:00:00");
  const end = new Date(endDateStr + "T00:00:00");

  if (isNaN(start.getTime()) || isNaN(end.getTime()) || start > end) {
    return counts;
  }

  // Set of enabled holiday dates
  const holidaySet = new Set<string>();
  for (const h of config.holidays) {
    if (h.enabled) {
      holidaySet.add(h.date);
    }
  }

  // Active exclusions applicable to this component
  const activeExclusions = config.exclusions.filter((ex) => {
    if (!ex.enabled) return false;
    if (ex.appliesTo === "all") return true;
    if (ex.appliesTo === "p_only" && componentType === "P") return true;
    return false;
  });

  const curr = new Date(start);
  while (curr <= end) {
    const dayOfWeek = curr.getDay(); // 0 = Sun, 1 = Mon, ..., 6 = Sat
    if (dayOfWeek === 0) {
      curr.setDate(curr.getDate() + 1);
      continue;
    }

    const y = curr.getFullYear();
    const m = String(curr.getMonth() + 1).padStart(2, "0");
    const d = String(curr.getDate()).padStart(2, "0");
    const dateStr = `${y}-${m}-${d}`;

    // Check holiday
    if (holidaySet.has(dateStr)) {
      curr.setDate(curr.getDate() + 1);
      continue;
    }

    // Check exclusions
    const isExcluded = activeExclusions.some(
      (ex) => dateStr >= ex.startDate && dateStr <= ex.endDate
    );
    if (isExcluded) {
      curr.setDate(curr.getDate() + 1);
      continue;
    }

    const dayKey = DAY_MAP[dayOfWeek];
    if (dayKey) {
      counts[dayKey] += 1;
      counts.totalDays += 1;
    }

    curr.setDate(curr.getDate() + 1);
  }

  return counts;
}
