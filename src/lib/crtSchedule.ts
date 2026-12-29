import type { TimetableSlot } from "./types";

export type CrtCluster = 1 | 2;
export type CrtDayLabel = "Mon" | "Tue" | "Wed" | "Thu";

export interface CrtScheduleInfo {
  cluster: CrtCluster | null;
  days: CrtDayLabel[];
  hoursRange: "H3–H11";
  source: "timetable" | "manual" | "none";
}

export interface CrtGuidance {
  targetPct: number;
  canSkipDays: number;
  attendDaysNeeded: number;
  weeksNeeded: number;
  meetsTarget: boolean;
}

const CRT_START_HOUR = 3;
const CRT_END_HOUR = 11;
const CRT_CLUSTER_PREFIX = "easyklerp_crt_cluster:";
const CRT_DAY_HOURS = 8;
const CRT_DAYS_PER_WEEK = 2;

const DAY_ALIASES: Record<string, string> = {
  MON: "MON",
  MONDAY: "MON",
  TUE: "TUE",
  TUESDAY: "TUE",
  WED: "WED",
  WEDNESDAY: "WED",
  THU: "THU",
  THURSDAY: "THU",
  FRI: "FRI",
  FRIDAY: "FRI",
  SAT: "SAT",
  SATURDAY: "SAT",
  SUN: "SUN",
  SUNDAY: "SUN",
};

const WEEKDAY_TO_LABEL: Record<number, string> = {
  0: "Sun",
  1: "Mon",
  2: "Tue",
  3: "Wed",
  4: "Thu",
  5: "Fri",
  6: "Sat",
};

function normalizeWeekly(weekly?: Record<string, TimetableSlot[]> | null): Record<string, TimetableSlot[]> {
  const out: Record<string, TimetableSlot[]> = {
    MON: [],
    TUE: [],
    WED: [],
    THU: [],
    FRI: [],
    SAT: [],
  };
  if (!weekly) return out;
  for (const [rawKey, slots] of Object.entries(weekly)) {
    const norm = DAY_ALIASES[rawKey.trim().toUpperCase()];
    if (!norm || !out[norm] || !Array.isArray(slots)) continue;
    out[norm] = out[norm].concat(slots);
  }
  return out;
}

function hasClassInCrtWindow(slots: TimetableSlot[]): boolean {
  return slots.some((slot) => {
    const start = Number(slot.period_start);
    const end = Number(slot.period_end ?? slot.period_start);
    if (!Number.isFinite(start) || !Number.isFinite(end)) return false;
    return start <= CRT_END_HOUR && end >= CRT_START_HOUR;
  });
}

function hasAnyClass(slots: TimetableSlot[]): boolean {
  return slots.length > 0;
}

export function clusterDays(cluster: CrtCluster): CrtDayLabel[] {
  return cluster === 1 ? ["Mon", "Tue"] : ["Wed", "Thu"];
}

export function readManualCrtCluster(uid: string): CrtCluster | null {
  const key = uid.trim();
  if (!key) return null;
  try {
    const raw = localStorage.getItem(`${CRT_CLUSTER_PREFIX}${key}`);
    if (raw === "1") return 1;
    if (raw === "2") return 2;
  } catch {
    // Storage unavailable
  }
  return null;
}

export function saveManualCrtCluster(uid: string, cluster: CrtCluster | null): void {
  const key = uid.trim();
  if (!key) return;
  try {
    if (cluster === null) localStorage.removeItem(`${CRT_CLUSTER_PREFIX}${key}`);
    else localStorage.setItem(`${CRT_CLUSTER_PREFIX}${key}`, String(cluster));
  } catch {
    // Storage unavailable
  }
}

/**
 * Derive CRT cluster & days purely from the already-loaded regular college timetable
 * by checking whether Mon+Tue or Wed+Thu have 0 regular classes in H3–H11.
 */
export function detectCrtSchedule(
  weekly?: Record<string, TimetableSlot[]> | null,
  manualCluster?: CrtCluster | null
): CrtScheduleInfo {
  const norm = normalizeWeekly(weekly);
  const monBusy = hasClassInCrtWindow(norm.MON);
  const tueBusy = hasClassInCrtWindow(norm.TUE);
  const wedBusy = hasClassInCrtWindow(norm.WED);
  const thuBusy = hasClassInCrtWindow(norm.THU);

  const monTueFree = !monBusy && !tueBusy;
  const wedThuFree = !wedBusy && !thuBusy;

  const hasOtherWeekdayClasses = (exclude: string[]) =>
    Object.entries(norm).some(([day, slots]) => !exclude.includes(day) && hasAnyClass(slots));

  if (monTueFree && !wedThuFree && hasOtherWeekdayClasses(["MON", "TUE"])) {
    return {
      cluster: 1,
      days: ["Mon", "Tue"],
      hoursRange: "H3–H11",
      source: "timetable",
    };
  }

  if (wedThuFree && !monTueFree && hasOtherWeekdayClasses(["WED", "THU"])) {
    return {
      cluster: 2,
      days: ["Wed", "Thu"],
      hoursRange: "H3–H11",
      source: "timetable",
    };
  }

  if (manualCluster === 1 || manualCluster === 2) {
    return {
      cluster: manualCluster,
      days: clusterDays(manualCluster),
      hoursRange: "H3–H11",
      source: "manual",
    };
  }

  return {
    cluster: null,
    days: [],
    hoursRange: "H3–H11",
    source: "none",
  };
}

/**
 * Return true when `todayIso` (IST YYYY-MM-DD) falls on one of the detected CRT days.
 */
export function isCrtDay(schedule: CrtScheduleInfo, todayIso: string): boolean {
  if (!schedule.cluster || schedule.days.length === 0) return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(todayIso.trim());
  if (!m) return false;
  const date = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0));
  const label = WEEKDAY_TO_LABEL[date.getUTCDay()];
  return schedule.days.includes(label as CrtDayLabel);
}

/**
 * Compute CRT skip / recovery strictly in full CRT days (8 hrs) against `targetPct`.
 * Never recommends skipping partial hours mid-day.
 */
export function calculateCrtFullDayGuidance(
  presentHours: number,
  totalHours: number,
  targetPct: number
): CrtGuidance {
  const p = Math.max(0, Math.floor(presentHours));
  const t = Math.max(0, Math.floor(totalHours));
  const target = Math.min(100, Math.max(1, Math.round(targetPct)));

  if (t === 0) {
    return { targetPct: target, canSkipDays: 0, attendDaysNeeded: 0, weeksNeeded: 0, meetsTarget: true };
  }

  const meets = 100 * p >= target * t;
  if (meets) {
    let skipDays = 0;
    while (skipDays < 100) {
      const nextTotal = t + (skipDays + 1) * CRT_DAY_HOURS;
      if (100 * p >= target * nextTotal) {
        skipDays += 1;
      } else {
        break;
      }
    }
    return {
      targetPct: target,
      canSkipDays: skipDays,
      attendDaysNeeded: 0,
      weeksNeeded: 0,
      meetsTarget: true,
    };
  }

  let attendDays = 0;
  while (attendDays < 200) {
    attendDays += 1;
    const nextPresent = p + attendDays * CRT_DAY_HOURS;
    const nextTotal = t + attendDays * CRT_DAY_HOURS;
    if (100 * nextPresent >= target * nextTotal) {
      break;
    }
  }
  return {
    targetPct: target,
    canSkipDays: 0,
    attendDaysNeeded: attendDays,
    weeksNeeded: Math.ceil(attendDays / CRT_DAYS_PER_WEEK),
    meetsTarget: false,
  };
}
