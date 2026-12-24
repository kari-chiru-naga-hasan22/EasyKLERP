/**
 * Universal Multi-Year & Multi-Track Academic Calendar Engine for EasyKLERP.
 * Covers:
 * - ug_sem_y3_y4: III & IV Year Regular (Y23/Y24)
 * - ug_sem_y2:    II Year Regular (Y25 Regular)
 * - ug_trim_y2:   II Year Trimester (Y25 Trimester: T4, T5, T6 + Summer)
 * - ug_trim_y1:   I Year Trimester (Y26 Trimester: T1, T2, T3 + Summer)
 * Plus Summer Term for all tracks.
 */

import {
  deriveDynamicSemesterBoundaries,
  generateRecurringHolidays,
  parseAcademicYearSpan,
} from "./semesterEngine";
import type { TermDefaults } from "./types";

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
  alongWithClasswork?: boolean; // If true, exams occur concurrently with classwork
}

export interface AcademicCalendarConfig {
  termKey: string;
  trackId: string;
  trackLabel: string;
  shortLabel: string;
  academicYear?: string;
  semesterLabel?: string;
  classworkStart: string; // YYYY-MM-DD
  lastInstructionDay: string; // YYYY-MM-DD
  detentionDate?: string;
  endExamsStart?: string;
  endExamsEnd?: string;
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

export const TRACK_OPTIONS = [
  {
    id: "ug_sem_y3_y4",
    label: "III & IV Year Regular (Y23/Y24)",
    shortLabel: "Y23/Y24 Regular",
  },
  {
    id: "ug_sem_y2",
    label: "II Year Regular (Y25 Regular)",
    shortLabel: "Y25 Regular",
  },
  {
    id: "ug_trim_y2",
    label: "II Year Trimester (Y25 Trimester)",
    shortLabel: "Y25 Trimester",
  },
  {
    id: "ug_trim_y1",
    label: "I Year Trimester (Y26 Trimester)",
    shortLabel: "Y26 Trimester",
  },
] as const;

export const PUBLIC_HOLIDAYS_2026_27: HolidayItem[] = [
  { id: "h_indep", name: "Independence Day", date: "2026-08-15", enabled: true },
  { id: "h_ganesh", name: "Vinayaka Chavithi (Ganesh Chaturthi)", date: "2026-09-14", enabled: true },
  { id: "h_gandhi", name: "Mahatma Gandhi Jayanti", date: "2026-10-02", enabled: true },
  { id: "h_dussehra", name: "Vijaya Dasami (Dussehra)", date: "2026-10-20", enabled: true },
  { id: "h_diwali", name: "Deepavali (Diwali)", date: "2026-11-08", enabled: true },
  { id: "h_xmas", name: "Christmas", date: "2026-12-25", enabled: true },
  { id: "h_ny", name: "New Year Day", date: "2027-01-01", enabled: true },
  { id: "h_bhogi", name: "Bhogi", date: "2027-01-14", enabled: true },
  { id: "h_sankranti", name: "Makara Sankranti", date: "2027-01-15", enabled: true },
  { id: "h_kanuma", name: "Kanuma", date: "2027-01-16", enabled: true },
  { id: "h_rep", name: "Republic Day", date: "2027-01-26", enabled: true },
  { id: "h_shivaratri", name: "Maha Shivaratri", date: "2027-03-06", enabled: true },
  { id: "h_holi", name: "Holi", date: "2027-03-22", enabled: true },
  { id: "h_goodfriday", name: "Good Friday", date: "2027-03-26", enabled: true },
  { id: "h_ugadi", name: "Ugadi", date: "2027-04-08", enabled: true },
  { id: "h_ambedkar", name: "Dr. B.R. Ambedkar Jayanti", date: "2027-04-14", enabled: true },
];

export const TRACK_REGISTRY: Record<
  string,
  {
    trackId: string;
    trackLabel: string;
    shortLabel: string;
    studyYears: number[];
    regulation: string;
    terms: Record<
      string,
      {
        termKey: string;
        semesterLabel: string;
        termStart: string;
        termEnd: string;
        classworkStart: string;
        lastInstructionDay: string;
        detentionDate?: string;
        endExamsStart?: string;
        endExamsEnd?: string;
        exclusions: ExamEventExclusion[];
      }
    >;
  }
> = {
  ug_sem_y3_y4: {
    trackId: "ug_sem_y3_y4",
    trackLabel: "III & IV Year Regular (Y23/Y24)",
    shortLabel: "Y23/Y24 Regular",
    studyYears: [3, 4],
    regulation: "R23/R24",
    terms: {
      "Odd Sem": {
        termKey: "2026-2027|ug_sem_y3_y4|Odd Sem",
        semesterLabel: "Odd Sem",
        termStart: "2026-06-29",
        termEnd: "2026-11-29",
        classworkStart: "2026-07-17",
        lastInstructionDay: "2026-11-12",
        detentionDate: "2026-11-13",
        endExamsStart: "2026-11-16",
        endExamsEnd: "2026-11-29",
        exclusions: [
          {
            id: "semin1",
            name: "SEM IN-1 Exams",
            startDate: "2026-09-07",
            endDate: "2026-09-12",
            enabled: true,
            appliesTo: "all",
            alongWithClasswork: false,
          },
          {
            id: "lab_insem",
            name: "Lab In-Sem Exams",
            startDate: "2026-10-12",
            endDate: "2026-10-17",
            enabled: true,
            appliesTo: "p_only",
            alongWithClasswork: false,
          },
          {
            id: "techno_immersion",
            name: "Techno-Management Immersion Week",
            startDate: "2026-10-30",
            endDate: "2026-10-31",
            enabled: true,
            appliesTo: "all",
            alongWithClasswork: false,
          },
          {
            id: "semin2",
            name: "SEM IN-2 Exams",
            startDate: "2026-11-09",
            endDate: "2026-11-14",
            enabled: true,
            appliesTo: "all",
            alongWithClasswork: false,
          },
        ],
      },
      "Even Sem": {
        termKey: "2026-2027|ug_sem_y3_y4|Even Sem",
        semesterLabel: "Even Sem",
        termStart: "2026-11-30",
        termEnd: "2027-05-27",
        classworkStart: "2026-12-22",
        lastInstructionDay: "2027-04-14",
        detentionDate: "2027-04-15",
        endExamsStart: "2027-04-19",
        endExamsEnd: "2027-05-02",
        exclusions: [
          {
            id: "semin1",
            name: "SEM IN-1 Exams",
            startDate: "2027-02-08",
            endDate: "2027-02-13",
            enabled: true,
            appliesTo: "all",
            alongWithClasswork: false,
          },
          {
            id: "cultural_week",
            name: "Cultural Immersion Week",
            startDate: "2027-03-12",
            endDate: "2027-03-13",
            enabled: true,
            appliesTo: "all",
            alongWithClasswork: false,
          },
          {
            id: "lab_insem",
            name: "Lab In-Sem Exams",
            startDate: "2027-03-15",
            endDate: "2027-03-20",
            enabled: true,
            appliesTo: "p_only",
            alongWithClasswork: false,
          },
          {
            id: "semin2",
            name: "SEM IN-2 Exams",
            startDate: "2027-04-12",
            endDate: "2027-04-17",
            enabled: true,
            appliesTo: "all",
            alongWithClasswork: false,
          },
        ],
      },
      "Summer Term": {
        termKey: "2026-2027|ug_sem_y3_y4|Summer Term",
        semesterLabel: "Summer Term",
        termStart: "2027-05-28",
        termEnd: "2027-07-12",
        classworkStart: "2027-05-31",
        lastInstructionDay: "2027-07-07",
        detentionDate: "2027-07-08",
        endExamsStart: "2027-07-08",
        endExamsEnd: "2027-07-11",
        exclusions: [
          {
            id: "midterm_sum",
            name: "Mid Term Exams",
            startDate: "2027-06-18",
            endDate: "2027-06-19",
            enabled: true,
            appliesTo: "all",
            alongWithClasswork: false,
          },
          {
            id: "lab_sum",
            name: "Lab In-Sem Exams",
            startDate: "2027-06-29",
            endDate: "2027-06-30",
            enabled: true,
            appliesTo: "p_only",
            alongWithClasswork: false,
          },
        ],
      },
    },
  },
  ug_sem_y2: {
    trackId: "ug_sem_y2",
    trackLabel: "II Year Regular (Y25 Regular)",
    shortLabel: "Y25 Regular",
    studyYears: [2],
    regulation: "R25",
    terms: {
      "Odd Sem": {
        termKey: "2026-2027|ug_sem_y2|Odd Sem",
        semesterLabel: "Odd Sem",
        termStart: "2026-06-29",
        termEnd: "2026-11-29",
        classworkStart: "2026-07-17",
        lastInstructionDay: "2026-11-12",
        detentionDate: "2026-11-13",
        endExamsStart: "2026-11-16",
        endExamsEnd: "2026-11-29",
        exclusions: [
          {
            id: "semin1",
            name: "SEM IN-1 Exams",
            startDate: "2026-09-07",
            endDate: "2026-09-12",
            enabled: true,
            appliesTo: "all",
            alongWithClasswork: false,
          },
          {
            id: "lab_insem",
            name: "Lab In-Sem Exams",
            startDate: "2026-10-12",
            endDate: "2026-10-17",
            enabled: true,
            appliesTo: "p_only",
            alongWithClasswork: false,
          },
          {
            id: "techno_immersion",
            name: "Techno-Management Immersion Week",
            startDate: "2026-10-30",
            endDate: "2026-10-31",
            enabled: true,
            appliesTo: "all",
            alongWithClasswork: false,
          },
          {
            id: "semin2",
            name: "SEM IN-2 Exams",
            startDate: "2026-11-09",
            endDate: "2026-11-14",
            enabled: true,
            appliesTo: "all",
            alongWithClasswork: false,
          },
        ],
      },
      "Even Sem": {
        termKey: "2026-2027|ug_sem_y2|Even Sem",
        semesterLabel: "Even Sem",
        termStart: "2026-11-30",
        termEnd: "2027-05-27",
        classworkStart: "2026-12-22",
        lastInstructionDay: "2027-04-08",
        detentionDate: "2027-04-09",
        endExamsStart: "2027-04-12",
        endExamsEnd: "2027-04-25",
        exclusions: [
          {
            id: "semin1",
            name: "SEM IN-1 Exams",
            startDate: "2027-02-08",
            endDate: "2027-02-13",
            enabled: true,
            appliesTo: "all",
            alongWithClasswork: false,
          },
          {
            id: "cultural_week",
            name: "Cultural Immersion Week",
            startDate: "2027-03-12",
            endDate: "2027-03-13",
            enabled: true,
            appliesTo: "all",
            alongWithClasswork: false,
          },
          {
            id: "lab_insem",
            name: "Lab In-Sem Exams",
            startDate: "2027-03-15",
            endDate: "2027-03-20",
            enabled: true,
            appliesTo: "p_only",
            alongWithClasswork: false,
          },
          {
            id: "semin2",
            name: "SEM IN-2 Exams",
            startDate: "2027-04-05",
            endDate: "2027-04-09",
            enabled: true,
            appliesTo: "all",
            alongWithClasswork: false,
          },
        ],
      },
      "Summer Term": {
        termKey: "2026-2027|ug_sem_y2|Summer Term",
        semesterLabel: "Summer Term",
        termStart: "2027-05-28",
        termEnd: "2027-07-12",
        classworkStart: "2027-05-31",
        lastInstructionDay: "2027-07-07",
        detentionDate: "2027-07-08",
        endExamsStart: "2027-07-08",
        endExamsEnd: "2027-07-11",
        exclusions: [
          {
            id: "midterm_sum",
            name: "Mid Term Exams",
            startDate: "2027-06-18",
            endDate: "2027-06-19",
            enabled: true,
            appliesTo: "all",
            alongWithClasswork: false,
          },
          {
            id: "lab_sum",
            name: "Lab In-Sem Exams",
            startDate: "2027-06-29",
            endDate: "2027-06-30",
            enabled: true,
            appliesTo: "p_only",
            alongWithClasswork: false,
          },
        ],
      },
    },
  },
  ug_trim_y2: {
    trackId: "ug_trim_y2",
    trackLabel: "II Year Trimester (Y25 Trimester)",
    shortLabel: "Y25 Trimester",
    studyYears: [2],
    regulation: "R25-TRI",
    terms: {
      "Trimester-4": {
        termKey: "2026-2027|ug_trim_y2|Trimester-4",
        semesterLabel: "Trimester-4",
        termStart: "2026-06-29",
        termEnd: "2026-11-01",
        classworkStart: "2026-07-27",
        lastInstructionDay: "2026-10-20",
        detentionDate: "2026-10-21",
        endExamsStart: "2026-10-22",
        endExamsEnd: "2026-11-01",
        exclusions: [
          {
            id: "mid_t4",
            name: "MID TERM Exams",
            startDate: "2026-09-07",
            endDate: "2026-09-12",
            enabled: false,
            appliesTo: "all",
            alongWithClasswork: true,
          },
          {
            id: "lab_t4",
            name: "Term END Lab Exams",
            startDate: "2026-10-12",
            endDate: "2026-10-17",
            enabled: false,
            appliesTo: "p_only",
            alongWithClasswork: true,
          },
        ],
      },
      "Trimester-5": {
        termKey: "2026-2027|ug_trim_y2|Trimester-5",
        semesterLabel: "Trimester-5",
        termStart: "2026-11-02",
        termEnd: "2027-02-07",
        classworkStart: "2026-11-04",
        lastInstructionDay: "2027-01-23",
        detentionDate: "2027-01-24",
        endExamsStart: "2027-01-27",
        endExamsEnd: "2027-02-07",
        exclusions: [
          {
            id: "mid_t5",
            name: "MID TERM Exams",
            startDate: "2026-12-14",
            endDate: "2026-12-19",
            enabled: false,
            appliesTo: "all",
            alongWithClasswork: true,
          },
          {
            id: "lab_t5",
            name: "Term END Lab Exams",
            startDate: "2027-01-18",
            endDate: "2027-01-23",
            enabled: false,
            appliesTo: "p_only",
            alongWithClasswork: true,
          },
        ],
      },
      "Trimester-6": {
        termKey: "2026-2027|ug_trim_y2|Trimester-6",
        semesterLabel: "Trimester-6",
        termStart: "2027-02-08",
        termEnd: "2027-05-27",
        classworkStart: "2027-02-10",
        lastInstructionDay: "2027-04-28",
        detentionDate: "2027-04-29",
        endExamsStart: "2027-05-03",
        endExamsEnd: "2027-05-16",
        exclusions: [
          {
            id: "mid_t6",
            name: "MID TERM Exams",
            startDate: "2027-03-22",
            endDate: "2027-03-27",
            enabled: false,
            appliesTo: "all",
            alongWithClasswork: true,
          },
          {
            id: "lab_t6",
            name: "Term END Lab Exams",
            startDate: "2027-04-19",
            endDate: "2027-04-24",
            enabled: false,
            appliesTo: "p_only",
            alongWithClasswork: true,
          },
        ],
      },
      "Summer Term": {
        termKey: "2026-2027|ug_trim_y2|Summer Term",
        semesterLabel: "Summer Term",
        termStart: "2027-05-28",
        termEnd: "2027-07-12",
        classworkStart: "2027-05-31",
        lastInstructionDay: "2027-07-07",
        detentionDate: "2027-07-08",
        endExamsStart: "2027-07-08",
        endExamsEnd: "2027-07-11",
        exclusions: [
          {
            id: "midterm_sum",
            name: "MID TERM Exams",
            startDate: "2027-06-18",
            endDate: "2027-06-19",
            enabled: false,
            appliesTo: "all",
            alongWithClasswork: true,
          },
          {
            id: "lab_sum",
            name: "Lab In-Sem Exams",
            startDate: "2027-06-29",
            endDate: "2027-06-30",
            enabled: false,
            appliesTo: "p_only",
            alongWithClasswork: true,
          },
        ],
      },
    },
  },
  ug_trim_y1: {
    trackId: "ug_trim_y1",
    trackLabel: "I Year Trimester (Y26 Trimester)",
    shortLabel: "Y26 Trimester",
    studyYears: [1],
    regulation: "R26-TRI",
    terms: {
      "Trimester-1": {
        termKey: "2026-2027|ug_trim_y1|Trimester-1",
        semesterLabel: "Trimester-1",
        termStart: "2026-06-29",
        termEnd: "2026-11-01",
        classworkStart: "2026-08-03",
        lastInstructionDay: "2026-10-20",
        detentionDate: "2026-10-21",
        endExamsStart: "2026-10-22",
        endExamsEnd: "2026-11-01",
        exclusions: [
          {
            id: "mid_t1",
            name: "MID TERM Exams",
            startDate: "2026-09-07",
            endDate: "2026-09-12",
            enabled: false,
            appliesTo: "all",
            alongWithClasswork: true,
          },
          {
            id: "lab_t1",
            name: "Term END Lab Exams",
            startDate: "2026-10-12",
            endDate: "2026-10-17",
            enabled: false,
            appliesTo: "p_only",
            alongWithClasswork: true,
          },
        ],
      },
      "Trimester-2": {
        termKey: "2026-2027|ug_trim_y1|Trimester-2",
        semesterLabel: "Trimester-2",
        termStart: "2026-11-02",
        termEnd: "2027-02-07",
        classworkStart: "2026-11-04",
        lastInstructionDay: "2027-01-23",
        detentionDate: "2027-01-24",
        endExamsStart: "2027-01-27",
        endExamsEnd: "2027-02-07",
        exclusions: [
          {
            id: "mid_t2",
            name: "MID TERM Exams",
            startDate: "2026-12-14",
            endDate: "2026-12-19",
            enabled: false,
            appliesTo: "all",
            alongWithClasswork: true,
          },
          {
            id: "lab_t2",
            name: "Term END Lab Exams",
            startDate: "2027-01-18",
            endDate: "2027-01-23",
            enabled: false,
            appliesTo: "p_only",
            alongWithClasswork: true,
          },
        ],
      },
      "Trimester-3": {
        termKey: "2026-2027|ug_trim_y1|Trimester-3",
        semesterLabel: "Trimester-3",
        termStart: "2027-02-08",
        termEnd: "2027-05-27",
        classworkStart: "2027-02-10",
        lastInstructionDay: "2027-04-28",
        detentionDate: "2027-04-29",
        endExamsStart: "2027-05-03",
        endExamsEnd: "2027-05-16",
        exclusions: [
          {
            id: "mid_t3",
            name: "MID TERM Exams",
            startDate: "2027-03-22",
            endDate: "2027-03-27",
            enabled: false,
            appliesTo: "all",
            alongWithClasswork: true,
          },
          {
            id: "lab_t3",
            name: "Term END Lab Exams",
            startDate: "2027-04-19",
            endDate: "2027-04-24",
            enabled: false,
            appliesTo: "p_only",
            alongWithClasswork: true,
          },
        ],
      },
      "Summer Term": {
        termKey: "2026-2027|ug_trim_y1|Summer Term",
        semesterLabel: "Summer Term",
        termStart: "2027-05-28",
        termEnd: "2027-07-12",
        classworkStart: "2027-05-31",
        lastInstructionDay: "2027-07-07",
        detentionDate: "2027-07-08",
        endExamsStart: "2027-07-08",
        endExamsEnd: "2027-07-11",
        exclusions: [
          {
            id: "midterm_sum",
            name: "MID TERM Exams",
            startDate: "2027-06-18",
            endDate: "2027-06-19",
            enabled: false,
            appliesTo: "all",
            alongWithClasswork: true,
          },
          {
            id: "lab_sum",
            name: "Lab In-Sem Exams",
            startDate: "2027-06-29",
            endDate: "2027-06-30",
            enabled: false,
            appliesTo: "p_only",
            alongWithClasswork: true,
          },
        ],
      },
    },
  },
};

export const DEFAULT_EVEN_SEM_2026_27: AcademicCalendarConfig = {
  termKey: "2026-2027|ug_sem_y3_y4|Even Sem",
  trackId: "ug_sem_y3_y4",
  trackLabel: "III & IV Year Regular (Y23/Y24)",
  shortLabel: "Y23/Y24 Regular",
  academicYear: "2026-2027",
  semesterLabel: "Even Sem",
  classworkStart: "2026-12-22",
  lastInstructionDay: "2027-04-14",
  detentionDate: "2027-04-15",
  endExamsStart: "2027-04-19",
  endExamsEnd: "2027-05-02",
  exclusions: [
    {
      id: "semin1",
      name: "SEM IN-1 Exams",
      startDate: "2027-02-08",
      endDate: "2027-02-13",
      enabled: true,
      appliesTo: "all",
      alongWithClasswork: false,
    },
    {
      id: "cultural_week",
      name: "Cultural Immersion Week",
      startDate: "2027-03-12",
      endDate: "2027-03-13",
      enabled: true,
      appliesTo: "all",
      alongWithClasswork: false,
    },
    {
      id: "lab_insem",
      name: "Lab In-Sem Exams",
      startDate: "2027-03-15",
      endDate: "2027-03-20",
      enabled: true,
      appliesTo: "p_only",
      alongWithClasswork: false,
    },
    {
      id: "semin2",
      name: "SEM IN-2 Exams",
      startDate: "2027-04-12",
      endDate: "2027-04-17",
      enabled: true,
      appliesTo: "all",
      alongWithClasswork: false,
    },
  ],
  holidays: PUBLIC_HOLIDAYS_2026_27,
};

const STORAGE_PREFIX = "easyklerp_academic_calendar_v2:";

/** One storage key per track + academic year + term, whichever form the term key comes in. */
function calendarStorageKey(termKey: string, trackId: string): string {
  const [y1, y2] = parseAcademicYearSpan(termKey);
  const term = termKey.includes("|") ? termKey.split("|").slice(-1)[0].trim() : "Even Sem";
  return `${STORAGE_PREFIX}${trackId}:${y1}-${y2}|${term.toLowerCase()}`;
}

/** The calendar the student edited for this term, if there is one. */
export function getSavedAcademicCalendarConfig(
  termKey: string,
  trackId = "ug_sem_y3_y4"
): AcademicCalendarConfig | null {
  try {
    const parsed = JSON.parse(localStorage.getItem(calendarStorageKey(termKey, trackId)) || "null");
    if (
      parsed?.classworkStart &&
      parsed?.lastInstructionDay &&
      Array.isArray(parsed.holidays) &&
      Array.isArray(parsed.exclusions)
    ) {
      return parsed;
    }
  } catch {
    // Fall back to the built-in calendar
  }
  return null;
}

export function getAcademicCalendarConfig(
  termKey = "",
  trackId = "ug_sem_y3_y4"
): AcademicCalendarConfig {
  const [y1, y2] = parseAcademicYearSpan(termKey);
  const ayLabel = `${y1}-${y2}`;
  const semPart = termKey.includes("|") ? termKey.split("|").slice(-1)[0].trim() : "";
  const effectiveKey = termKey || `${ayLabel}|Even Sem`;

  const saved = getSavedAcademicCalendarConfig(effectiveKey, trackId);
  if (saved) return saved;

  const track = TRACK_REGISTRY[trackId] || TRACK_REGISTRY.ug_sem_y3_y4;
  const terms = track.terms;

  // Find matching term in registry ONLY when the requested academic year matches
  let matchedTerm = null;
  if (ayLabel === "2026-2027") {
    const targetClean = effectiveKey.toLowerCase();
    for (const [tName, tVal] of Object.entries(terms)) {
      if (
        targetClean.includes(tName.toLowerCase()) ||
        tVal.termKey.toLowerCase() === targetClean ||
        (targetClean.includes("even") && tName === "Even Sem") ||
        (targetClean.includes("odd") && tName === "Odd Sem") ||
        (targetClean.includes("summer") && tName === "Summer Term") ||
        (targetClean.includes("t5") && tName === "Trimester-5") ||
        (targetClean.includes("t2") && tName === "Trimester-2")
      ) {
        matchedTerm = tVal;
        break;
      }
    }
  }

  if (matchedTerm) {
    return {
      termKey: matchedTerm.termKey,
      trackId: track.trackId,
      trackLabel: track.trackLabel,
      shortLabel: track.shortLabel,
      academicYear: ayLabel,
      semesterLabel: matchedTerm.semesterLabel,
      classworkStart: matchedTerm.classworkStart,
      lastInstructionDay: matchedTerm.lastInstructionDay,
      detentionDate: matchedTerm.detentionDate,
      endExamsStart: matchedTerm.endExamsStart,
      endExamsEnd: matchedTerm.endExamsEnd,
      exclusions: JSON.parse(JSON.stringify(matchedTerm.exclusions)),
      holidays: JSON.parse(JSON.stringify(PUBLIC_HOLIDAYS_2026_27)),
    };
  }

  // Zero-maintenance dynamic fallback for any future or past academic year (2027-2028, 2028-2029, etc.)
  const derived = deriveDynamicSemesterBoundaries({
    yearLabel: ayLabel,
    semLabel: semPart || (effectiveKey.toLowerCase().includes("odd") ? "Odd Sem" : effectiveKey.toLowerCase().includes("summer") ? "Summer Term" : "Even Sem"),
  });
  return {
    termKey: `${ayLabel}|${track.trackId}|${derived.semesterLabel}`,
    trackId: track.trackId,
    trackLabel: track.trackLabel,
    shortLabel: track.shortLabel,
    academicYear: ayLabel,
    semesterLabel: derived.semesterLabel,
    classworkStart: derived.semesterStartDate,
    lastInstructionDay: derived.lastWorkingDay,
    endExamsStart: derived.endSemExamDate,
    exclusions: [],
    holidays: generateRecurringHolidays(y1, y2),
  };
}

export function saveAcademicCalendarConfig(config: AcademicCalendarConfig): void {
  try {
    localStorage.setItem(
      calendarStorageKey(config.termKey, config.trackId || "ug_sem_y3_y4"),
      JSON.stringify(config)
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function resetAcademicCalendarConfig(
  termKey = "2026-2027|Even Sem",
  trackId = "ug_sem_y3_y4"
): AcademicCalendarConfig {
  try {
    localStorage.removeItem(calendarStorageKey(termKey, trackId));
  } catch {
    // Ignore
  }
  return getAcademicCalendarConfig(termKey, trackId);
}

export const getDefaultCalendarConfig = (termKey?: string, trackId?: string) =>
  resetAcademicCalendarConfig(termKey, trackId);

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
  // Note: If alongWithClasswork is true and enabled is false, it does NOT exclude instruction!
  const activeExclusions = config.exclusions.filter((ex) => {
    if (!ex.enabled) return false;
    if (ex.appliesTo === "all") return true;
    if (ex.appliesTo === "p_only" && componentType === "P") return true;
    return false;
  });

  // A term never runs longer than a year; this keeps a mistyped year from freezing the page
  const lastDay = new Date(start);
  lastDay.setDate(lastDay.getDate() + 400);
  if (end > lastDay) end.setTime(lastDay.getTime());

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

/** The student's own edits first, then the server's calendar for this exact term, then the built-in one. */
export function resolveCalendarConfig(
  termDefaults?: TermDefaults | null,
  selectedYearLabel?: string,
  selectedSemLabel?: string
): AcademicCalendarConfig {
  const trackId = termDefaults?.track_id || "ug_sem_y3_y4";
  const yearLbl = selectedYearLabel || termDefaults?.academic_year_label || "2026-2027";
  const semLbl = selectedSemLabel || termDefaults?.semester_label || "Even Sem";
  const termKey = `${yearLbl}|${semLbl}`;
  const saved = getSavedAcademicCalendarConfig(termKey, trackId);
  if (saved) return saved;
  const active = termDefaults?.active_calendar as AcademicCalendarConfig | undefined;
  if (
    active?.classworkStart &&
    active.semesterLabel?.toLowerCase() === semLbl.toLowerCase() &&
    (!active.academicYear || active.academicYear === yearLbl)
  ) {
    return { ...active, holidays: active.holidays || [], exclusions: active.exclusions || [] };
  }
  return getAcademicCalendarConfig(termKey, trackId);
}
