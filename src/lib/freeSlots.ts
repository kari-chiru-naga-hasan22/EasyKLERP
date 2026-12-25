import { KL_PERIOD_TIMES } from "./periodTimings";
import type { TimetableSlot } from "./types";

export const FREE_SLOT_DAYS = ["MON", "TUE", "WED", "THU", "FRI", "SAT"] as const;
export const PERIODS_PER_DAY = 11; // Canonical KL University periods P1..P11
const TOTAL_BITS = FREE_SLOT_DAYS.length * PERIODS_PER_DAY; // 66 bits = 11 * 6
const B64URL = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const CODE_PREFIX = "EK1-";

export interface SavedFriendCode {
  id: string;
  label: string;
  code: string;
  enabled: boolean;
}

export interface CommonFreeWindow {
  day: (typeof FREE_SLOT_DAYS)[number];
  periodStart: number;
  periodEnd: number;
  periodsCount: number;
  startTime: string;
  endTime: string;
}

const FRIENDS_STORAGE_KEY = "easyklerp_free_slot_friends_v1";

export function buildOccupiedMatrix(
  weekly: Record<string, TimetableSlot[]> | undefined | null
): boolean[][] {
  const occupied: boolean[][] = Array.from({ length: FREE_SLOT_DAYS.length }, () =>
    Array(PERIODS_PER_DAY).fill(false)
  );
  if (!weekly) return occupied;

  FREE_SLOT_DAYS.forEach((day, dIdx) => {
    const slots = weekly[day] || [];
    for (const s of slots) {
      const start = Math.max(1, s.period_start || 1);
      const end = Math.min(PERIODS_PER_DAY, Math.max(start, s.period_end || start));
      for (let p = start; p <= end; p += 1) {
        occupied[dIdx][p - 1] = true;
      }
    }
  });

  return occupied;
}

export function encodeFreeSlotCode(
  weekly: Record<string, TimetableSlot[]> | undefined | null
): string {
  const occupied = buildOccupiedMatrix(weekly);
  const bits: number[] = [];
  for (let d = 0; d < FREE_SLOT_DAYS.length; d += 1) {
    for (let p = 0; p < PERIODS_PER_DAY; p += 1) {
      bits.push(occupied[d][p] ? 1 : 0);
    }
  }

  let out = CODE_PREFIX;
  for (let i = 0; i < TOTAL_BITS; i += 6) {
    let val = 0;
    for (let b = 0; b < 6; b += 1) {
      val = (val << 1) | (bits[i + b] ?? 0);
    }
    out += B64URL[val];
  }
  return out;
}

/**
 * Decodes an EK1- code into a 6x11 matrix of `true = FREE`, `false = OCCUPIED`.
 */
export function decodeFreeSlotCode(code: string): boolean[][] | null {
  const trimmed = (code || "").trim();
  if (!trimmed.startsWith(CODE_PREFIX)) return null;
  const payload = trimmed.slice(CODE_PREFIX.length);
  if (payload.length !== Math.ceil(TOTAL_BITS / 6)) return null;

  const bits: number[] = [];
  for (let i = 0; i < payload.length; i += 1) {
    const idx = B64URL.indexOf(payload[i]);
    if (idx === -1) return null;
    for (let b = 5; b >= 0; b -= 1) {
      bits.push((idx >> b) & 1);
    }
  }

  const freeMatrix: boolean[][] = Array.from({ length: FREE_SLOT_DAYS.length }, () =>
    Array(PERIODS_PER_DAY).fill(true)
  );
  for (let d = 0; d < FREE_SLOT_DAYS.length; d += 1) {
    for (let p = 0; p < PERIODS_PER_DAY; p += 1) {
      const bitIdx = d * PERIODS_PER_DAY + p;
      freeMatrix[d][p] = bits[bitIdx] === 0;
    }
  }
  return freeMatrix;
}

export function intersectFreeSlots(
  freeMatrices: boolean[][][],
  maxPeriod = 10
): {
  commonMatrix: boolean[][];
  windows: CommonFreeWindow[];
} {
  const limit = Math.min(PERIODS_PER_DAY, Math.max(1, maxPeriod));
  const commonMatrix: boolean[][] = Array.from({ length: FREE_SLOT_DAYS.length }, () =>
    Array(limit).fill(false)
  );

  if (freeMatrices.length === 0) {
    return { commonMatrix, windows: [] };
  }

  const windows: CommonFreeWindow[] = [];

  for (let d = 0; d < FREE_SLOT_DAYS.length; d += 1) {
    let runStart = -1;
    for (let p = 0; p < limit; p += 1) {
      const allFree = freeMatrices.every((mat) => Boolean(mat[d]?.[p]));
      commonMatrix[d][p] = allFree;
      if (allFree && runStart === -1) {
        runStart = p + 1;
      } else if (!allFree && runStart !== -1) {
        const runEnd = p;
        windows.push({
          day: FREE_SLOT_DAYS[d],
          periodStart: runStart,
          periodEnd: runEnd,
          periodsCount: runEnd - runStart + 1,
          startTime: KL_PERIOD_TIMES[runStart]?.start || "",
          endTime: KL_PERIOD_TIMES[runEnd]?.end || "",
        });
        runStart = -1;
      }
    }
    if (runStart !== -1) {
      const runEnd = limit;
      windows.push({
        day: FREE_SLOT_DAYS[d],
        periodStart: runStart,
        periodEnd: runEnd,
        periodsCount: runEnd - runStart + 1,
        startTime: KL_PERIOD_TIMES[runStart]?.start || "",
        endTime: KL_PERIOD_TIMES[runEnd]?.end || "",
      });
    }
  }

  // Sort longest contiguous common gaps first
  windows.sort((a, b) => b.periodsCount - a.periodsCount);
  return { commonMatrix, windows };
}

export function loadSavedFriends(): SavedFriendCode[] {
  try {
    const raw = localStorage.getItem(FRIENDS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveFriends(list: SavedFriendCode[]): void {
  try {
    localStorage.setItem(FRIENDS_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // Ignore
  }
}

export function getDemoSampleFriends(): SavedFriendCode[] {
  // Build two realistic sample schedules (periods 3..9 mostly busy, with nice common gaps)
  const makeCode = (busyPairs: Array<[number, number[]]>): string => {
    const weekly: Record<string, TimetableSlot[]> = {};
    for (const [dayIdx, periods] of busyPairs) {
      const day = FREE_SLOT_DAYS[dayIdx];
      weekly[day] = periods.map((p) => ({
        period_start: p,
        period_end: p,
        start_time: KL_PERIOD_TIMES[p]?.start || "09:20",
        end_time: KL_PERIOD_TIMES[p]?.end || "10:10",
        course_code: "SAMPLE",
        label: "SAMPLE",
        room: "C-101",
      }));
    }
    return encodeFreeSlotCode(weekly);
  };

  return [
    {
      id: "demo-friend-a",
      label: "Demo Friend A",
      code: makeCode([
        [0, [3, 4, 7, 8]],
        [1, [3, 4, 7, 8]],
        [2, [4, 5, 6]],
        [3, [3, 4, 5, 6]],
        [4, [3, 4, 7, 8]],
        [5, [3, 4]],
      ]),
      enabled: true,
    },
    {
      id: "demo-friend-b",
      label: "Demo Friend B",
      code: makeCode([
        [0, [3, 4, 5, 6]],
        [1, [3, 4, 9, 10]],
        [2, [3, 4, 7, 8]],
        [3, [3, 4, 5]],
        [4, [3, 4, 7, 8]],
        [5, [5, 6]],
      ]),
      enabled: true,
    },
  ];
}
