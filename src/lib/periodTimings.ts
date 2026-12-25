import type { TimetableSlot } from "./types";

export interface PeriodSlot {
  period: number;
  start: string;
  end: string;
  startMin: number;
  endMin: number;
  sessionGroup: number;
}

export interface PeriodBreak {
  afterPeriod: number;
  start: string;
  end: string;
  startMin: number;
  endMin: number;
  minutes: number;
  label: string;
}

export const PERIOD_SLOTS: readonly PeriodSlot[] = [
  { period: 1, start: "07:10", end: "08:00", startMin: 7 * 60 + 10, endMin: 8 * 60 + 0, sessionGroup: 1 },
  { period: 2, start: "08:00", end: "08:50", startMin: 8 * 60 + 0, endMin: 8 * 60 + 50, sessionGroup: 1 },
  { period: 3, start: "09:20", end: "10:10", startMin: 9 * 60 + 20, endMin: 10 * 60 + 10, sessionGroup: 2 },
  { period: 4, start: "10:10", end: "11:00", startMin: 10 * 60 + 10, endMin: 11 * 60 + 0, sessionGroup: 2 },
  { period: 5, start: "11:10", end: "12:00", startMin: 11 * 60 + 10, endMin: 12 * 60 + 0, sessionGroup: 3 },
  { period: 6, start: "12:00", end: "12:50", startMin: 12 * 60 + 0, endMin: 12 * 60 + 50, sessionGroup: 3 },
  { period: 7, start: "13:00", end: "13:50", startMin: 13 * 60 + 0, endMin: 13 * 60 + 50, sessionGroup: 4 },
  { period: 8, start: "13:50", end: "14:40", startMin: 13 * 60 + 50, endMin: 14 * 60 + 40, sessionGroup: 5 },
  { period: 9, start: "14:40", end: "15:30", startMin: 14 * 60 + 40, endMin: 15 * 60 + 30, sessionGroup: 5 },
  { period: 10, start: "15:50", end: "16:40", startMin: 15 * 60 + 50, endMin: 16 * 60 + 40, sessionGroup: 6 },
  { period: 11, start: "16:40", end: "17:30", startMin: 16 * 60 + 40, endMin: 17 * 60 + 30, sessionGroup: 6 },
];

export const PERIOD_BREAKS: readonly PeriodBreak[] = [
  { afterPeriod: 2, start: "08:50", end: "09:20", startMin: 8 * 60 + 50, endMin: 9 * 60 + 20, minutes: 30, label: "30m break" },
  { afterPeriod: 4, start: "11:00", end: "11:10", startMin: 11 * 60 + 0, endMin: 11 * 60 + 10, minutes: 10, label: "10m break" },
  { afterPeriod: 6, start: "12:50", end: "13:50", startMin: 12 * 60 + 50, endMin: 13 * 60 + 50, minutes: 60, label: "60m lunch" },
  { afterPeriod: 9, start: "15:30", end: "15:50", startMin: 15 * 60 + 30, endMin: 15 * 60 + 50, minutes: 20, label: "20m break" },
];

export const KL_PERIOD_TIMES: Record<number, { start: string; end: string }> = Object.fromEntries(
  PERIOD_SLOTS.map((p) => [p.period, { start: p.start, end: p.end }])
);

/** True only when two consecutive periods belong to the same continuous session (no break between). */
export function canMergePeriods(periodEndA: number, periodStartB: number): boolean {
  if (periodEndA + 1 !== periodStartB) return false;
  const a = PERIOD_SLOTS.find((p) => p.period === periodEndA);
  const b = PERIOD_SLOTS.find((p) => p.period === periodStartB);
  if (!a || !b) return false;
  return a.sessionGroup === b.sessionGroup;
}

/** Returns any scheduled break occurring between periodEndA and periodStartB. */
export function getBreaksBetween(periodEndA: number, periodStartB: number): PeriodBreak[] {
  return PERIOD_BREAKS.filter((b) => b.afterPeriod >= periodEndA && b.afterPeriod < periodStartB);
}

/** Compact period range tag like "P1", "P1–P2", "P8–P9", "P10–P11". */
export function formatPeriodTag(slot: Pick<TimetableSlot, "period_start" | "period_end">): string {
  if (!slot.period_start) return "";
  return slot.period_end > slot.period_start
    ? `P${slot.period_start}–P${slot.period_end}`
    : `P${slot.period_start}`;
}

/** Compact 24h range like "07:10–08:50" or "15:50–17:30". */
export function formatCompactRange(slot: TimetableSlot): string {
  const { startTime, endTime } = getSlotTimeRange(slot);
  if (startTime && endTime) return `${startTime}–${endTime}`;
  return formatPeriodTag(slot);
}

const DAY_KEYS = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"] as const;

export function parseTimeToMinutes(hhmm: string): number {
  const m = (hhmm || "").trim().match(/^(\d{1,2}):(\d{2})/);
  if (!m) return -1;
  return parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
}

/** Clock times of a class. Periods after the known ones have no time: "" and -1. */
export function getSlotTimeRange(slot: TimetableSlot): {
  startTime: string;
  endTime: string;
  startMin: number;
  endMin: number;
} {
  const fallbackStart = KL_PERIOD_TIMES[slot.period_start]?.start || "";
  const fallbackEnd = KL_PERIOD_TIMES[slot.period_end]?.end || "";
  const startTime =
    slot.start_time && /^\d{1,2}:\d{2}/.test(slot.start_time) ? slot.start_time : fallbackStart;
  const endTime =
    slot.end_time && /^\d{1,2}:\d{2}/.test(slot.end_time) ? slot.end_time : fallbackEnd;
  return {
    startTime,
    endTime,
    startMin: parseTimeToMinutes(startTime),
    endMin: parseTimeToMinutes(endTime),
  };
}

/** Earliest class first; classes without a known time come last. */
export function compareSlots(a: TimetableSlot, b: TimetableSlot): number {
  const order = (slot: TimetableSlot) => {
    const { startMin } = getSlotTimeRange(slot);
    return startMin >= 0 ? startMin : 24 * 60 + slot.period_start;
  };
  return order(a) - order(b);
}

/** "9:20 to 10:10", or "Period 15 to 16" when the time is not known. */
export function formatSlotTime(slot: TimetableSlot): string {
  const { startTime, endTime } = getSlotTimeRange(slot);
  if (startTime && endTime) return `${startTime.replace(/^0/, "")} to ${endTime.replace(/^0/, "")}`;
  return slot.period_end > slot.period_start
    ? `Period ${slot.period_start} to ${slot.period_end}`
    : `Period ${slot.period_start}`;
}

export function getIstDateParts(now = new Date()): {
  dayKey: (typeof DAY_KEYS)[number];
  dayIndex: number;
  minutesOfDay: number;
} {
  // Convert to Asia/Kolkata (UTC+5:30) cleanly regardless of browser timezone
  const utcMs = now.getTime() + now.getTimezoneOffset() * 60000;
  const istDate = new Date(utcMs + 5.5 * 3600000);
  const dayIndex = istDate.getDay();
  return {
    dayKey: DAY_KEYS[dayIndex],
    dayIndex,
    minutesOfDay: istDate.getHours() * 60 + istDate.getMinutes(),
  };
}

/** Today's weekday (IST) and its classes. Sundays have none. */
export function getTodaySchedule(
  weekly: Record<string, TimetableSlot[]> | undefined | null,
  now = new Date()
): { dayKey: (typeof DAY_KEYS)[number]; slots: TimetableSlot[] } {
  const { dayKey } = getIstDateParts(now);
  const slots = [...(weekly?.[dayKey] || [])].sort(compareSlots);
  return { dayKey, slots };
}

export interface LiveClassStatus {
  state: "live" | "upcoming" | "wrapped";
  slot?: TimetableSlot;
  startTime?: string;
  endTime?: string;
  minutesRemaining?: number;
  minutesUntilStart?: number;
  nextDayLabel?: string;
  nextDayFirstSlot?: TimetableSlot;
  nextDayStartTime?: string;
}

export function resolveLiveOrNextClass(
  weekly: Record<string, TimetableSlot[]> | undefined | null,
  now = new Date()
): LiveClassStatus {
  const { dayKey, dayIndex, minutesOfDay } = getIstDateParts(now);

  const todaySlots =
    dayKey !== "SUN" && weekly?.[dayKey]
      ? [...weekly[dayKey]].sort(compareSlots)
      : [];

  for (const slot of todaySlots) {
    const { startTime, endTime, startMin, endMin } = getSlotTimeRange(slot);
    if (startMin < 0 || endMin < 0) continue;

    if (minutesOfDay >= startMin && minutesOfDay < endMin) {
      return {
        state: "live",
        slot,
        startTime,
        endTime,
        minutesRemaining: Math.max(1, endMin - minutesOfDay),
      };
    }

    if (minutesOfDay < startMin) {
      return {
        state: "upcoming",
        slot,
        startTime,
        endTime,
        minutesUntilStart: Math.max(1, startMin - minutesOfDay),
      };
    }
  }

  // Wrapped for today (or Sunday): find next instructional day's first class
  for (let offset = 1; offset <= 6; offset++) {
    const nextIdx = (dayIndex + offset) % 7;
    if (nextIdx === 0) continue; // Skip Sunday
    const nextKey = DAY_KEYS[nextIdx];
    const nextSlots = weekly?.[nextKey];
    if (Array.isArray(nextSlots) && nextSlots.length > 0) {
      const sorted = [...nextSlots].sort(compareSlots);
      const first = sorted[0];
      const { startTime } = getSlotTimeRange(first);
      return {
        state: "wrapped",
        nextDayLabel: offset === 1 ? "Tomorrow" : nextKey,
        nextDayFirstSlot: first,
        nextDayStartTime: startTime,
      };
    }
  }

  return { state: "wrapped" };
}
