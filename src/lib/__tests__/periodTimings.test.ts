import { describe, expect, it } from "vitest";
import {
  KL_PERIOD_TIMES,
  LUNCH_WINDOWS,
  PERIOD_SLOTS,
  canMergePeriods,
  compareSlots,
  detectLunchPeriod,
  filterCanonicalSlots,
  formatCompactRange,
  formatPeriodTag,
  formatSlotTime,
  getBreaksBetween,
  resolveLiveOrNextClass,
} from "../periodTimings";
import type { TimetableSlot } from "../types";

describe("KL University canonical period timings (P1-P11)", () => {
  it("matches exact P1-P11 schedule", () => {
    expect(KL_PERIOD_TIMES[1]).toEqual({ start: "07:10", end: "08:00" });
    expect(KL_PERIOD_TIMES[2]).toEqual({ start: "08:00", end: "08:50" });
    expect(KL_PERIOD_TIMES[3]).toEqual({ start: "09:20", end: "10:10" });
    expect(KL_PERIOD_TIMES[4]).toEqual({ start: "10:10", end: "11:00" });
    expect(KL_PERIOD_TIMES[5]).toEqual({ start: "11:10", end: "12:00" });
    expect(KL_PERIOD_TIMES[6]).toEqual({ start: "12:00", end: "12:50" });
    expect(KL_PERIOD_TIMES[7]).toEqual({ start: "13:00", end: "13:50" });
    expect(KL_PERIOD_TIMES[8]).toEqual({ start: "13:50", end: "14:40" });
    expect(KL_PERIOD_TIMES[9]).toEqual({ start: "14:40", end: "15:30" });
    expect(KL_PERIOD_TIMES[10]).toEqual({ start: "15:50", end: "16:40" });
    expect(KL_PERIOD_TIMES[11]).toEqual({ start: "16:40", end: "17:30" });
  });

  it("shows the time of a class, or its period when the time is not known", () => {
    const slot = (period_start: number, period_end: number) =>
      ({ period_start, period_end, course_code: "C", label: "C" }) as TimetableSlot;
    expect(formatSlotTime(slot(3, 4))).toBe("9:20 to 11:00");
    expect(formatSlotTime(slot(10, 11))).toBe("15:50 to 17:30");
    expect(formatSlotTime(slot(15, 16))).toBe("Period 15 to 16");
    expect([slot(15, 16), slot(3, 4)].sort(compareSlots)[0].period_start).toBe(3);
    // Never shown as the class that is on right now
    const now = new Date("2026-12-07T09:30:00+05:30");
    expect(resolveLiveOrNextClass({ MON: [slot(15, 16)] }, now).state).toBe("wrapped");
  });

  it("resolves live class, break, and wrapped states at IST boundaries", () => {
    const monSlots: TimetableSlot[] = [
      { period_start: 1, period_end: 1, periods: 1, start_time: "07:10", end_time: "08:00", course_code: "C1", course_name: "C1", label: "C1 (L)", room: "R-101" },
      { period_start: 3, period_end: 4, periods: 2, start_time: "09:20", end_time: "11:00", course_code: "C3", course_name: "C3", label: "C3 (P)", room: "R-102" },
      { period_start: 7, period_end: 7, periods: 1, start_time: "13:00", end_time: "13:50", course_code: "C7", course_name: "C7", label: "C7 (L)", room: "R-103" },
      { period_start: 10, period_end: 11, periods: 2, start_time: "15:50", end_time: "17:30", course_code: "C10", course_name: "C10", label: "C10 (S)", room: "R-104" },
    ];
    const weekly = { MON: monSlots };
    const ist = (hhmm: string) => new Date(`2026-12-07T${hhmm}:00+05:30`); // Monday

    expect(resolveLiveOrNextClass(weekly, ist("07:15")).slot?.course_code).toBe("C1");
    expect(resolveLiveOrNextClass(weekly, ist("09:05")).state).toBe("upcoming");
    expect(resolveLiveOrNextClass(weekly, ist("09:05")).slot?.course_code).toBe("C3");
    expect(resolveLiveOrNextClass(weekly, ist("13:05")).slot?.course_code).toBe("C7");
    expect(resolveLiveOrNextClass(weekly, ist("15:40")).state).toBe("upcoming");
    expect(resolveLiveOrNextClass(weekly, ist("15:40")).slot?.course_code).toBe("C10");
    expect(resolveLiveOrNextClass(weekly, ist("17:15")).slot?.course_code).toBe("C10");
    expect(resolveLiveOrNextClass(weekly, ist("17:35")).state).toBe("wrapped");
  });

  it("defines 50-minute slots and never merges across breaks", () => {
    expect(PERIOD_SLOTS).toHaveLength(11);
    for (const p of PERIOD_SLOTS) {
      expect(p.endMin - p.startMin).toBe(50);
    }

    // Allowed intra-session merges
    expect(canMergePeriods(1, 2)).toBe(true);
    expect(canMergePeriods(3, 4)).toBe(true);
    expect(canMergePeriods(5, 6)).toBe(true);
    expect(canMergePeriods(7, 8)).toBe(true);
    expect(canMergePeriods(8, 9)).toBe(true);
    expect(canMergePeriods(10, 11)).toBe(true);

    // Forbidden cross-break merges
    expect(canMergePeriods(2, 3)).toBe(false);
    expect(canMergePeriods(4, 5)).toBe(false);
    expect(canMergePeriods(6, 7)).toBe(false);
    expect(canMergePeriods(9, 10)).toBe(false);

    // Forbidden cross-lunch merges when lunch is detected
    expect(canMergePeriods(6, 7, 7)).toBe(false);
    expect(canMergePeriods(7, 8, 7)).toBe(false);
    expect(canMergePeriods(5, 6, 6)).toBe(false);

    // Absorbed 10m break never duplicated touching lunch
    expect(getBreaksBetween(2, 3)[0]?.label).toBe("30m break");
    expect(getBreaksBetween(4, 5, 5)).toHaveLength(0);
    expect(getBreaksBetween(6, 7, 6)).toHaveLength(0);
    expect(getBreaksBetween(6, 7, 7)).toHaveLength(0);
    expect(getBreaksBetween(9, 10)[0]?.label).toBe("20m break");

    const slot = (period_start: number, period_end: number) =>
      ({ period_start, period_end, course_code: "C", label: "C" }) as TimetableSlot;
    expect(formatPeriodTag(slot(1, 1))).toBe("P1");
    expect(formatPeriodTag(slot(8, 9))).toBe("P8–P9");
    expect(formatCompactRange(slot(1, 2))).toBe("07:10–08:50");
    expect(formatCompactRange(slot(10, 11))).toBe("15:50–17:30");

    // Filters out ERP periods > 11
    expect(filterCanonicalSlots([slot(1, 2), slot(11, 11), slot(12, 12), slot(18, 19)])).toHaveLength(2);
  });

  it("detects dynamic per-student lunch period across P5, P6, and P7", () => {
    const slot = (period_start: number, period_end = period_start) =>
      ({ period_start, period_end, course_code: "C", label: "C" }) as TimetableSlot;

    // Empty P6 (classes in P5 and P7) -> P6 (12:00–13:00)
    expect(detectLunchPeriod({ MON: [slot(5), slot(7)] })).toBe(6);
    expect(LUNCH_WINDOWS[6].label).toBe("Lunch break · 12:00–13:00");

    // Empty P7 (classes in P6 and P8) -> P7 (12:50–13:50)
    expect(detectLunchPeriod({ MON: [slot(6), slot(8)] })).toBe(7);
    expect(LUNCH_WINDOWS[7].label).toBe("Lunch break · 12:50–13:50");

    // Empty P5 (classes in P4 and P6) -> P5 (11:00–12:00)
    expect(detectLunchPeriod({ MON: [slot(4), slot(6)] })).toBe(5);
    expect(LUNCH_WINDOWS[5].label).toBe("Lunch break · 11:00–12:00");

    // Classes in P5, P6, and P7 -> null
    expect(detectLunchPeriod({ MON: [slot(5), slot(6), slot(7)] })).toBeNull();

    // Both P6 and P7 empty (classes in P3 and P8) -> tie-breaker picks P6
    expect(detectLunchPeriod({ MON: [slot(3), slot(8)] })).toBe(6);

    // Afternoon empty (no class after P5) -> null
    expect(detectLunchPeriod({ MON: [slot(1, 4)] })).toBeNull();
  });
});
