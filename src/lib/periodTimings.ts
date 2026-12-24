import type { TimetableSlot } from "./types";

export const KL_PERIOD_TIMES: Record<number, { start: string; end: string }> = {
  1: { start: "07:10", end: "08:00" },
  2: { start: "08:00", end: "08:50" },
  3: { start: "09:20", end: "10:10" },
  4: { start: "10:10", end: "11:00" },
  5: { start: "11:10", end: "12:00" },
  6: { start: "12:00", end: "12:50" },
  7: { start: "13:00", end: "13:50" },
  8: { start: "13:50", end: "14:40" },
  9: { start: "14:40", end: "15:30" },
  10: { start: "15:50", end: "16:40" },
  11: { start: "16:40", end: "17:30" },
};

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
