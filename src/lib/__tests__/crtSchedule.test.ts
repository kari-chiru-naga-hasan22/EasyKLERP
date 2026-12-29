import { describe, expect, it } from "vitest";
import { getCrtCacheTtlMs } from "../cache";
import { calculateCrtFullDayGuidance, detectCrtSchedule, isCrtDay } from "../crtSchedule";
import type { TimetableSlot } from "../types";

const slot = (period_start: number, period_end = period_start): TimetableSlot => ({
  period_start,
  period_end,
  start_time: "09:20",
  end_time: "10:10",
  course_code: "24EC3112",
  label: "24EC3112-L",
  room: "R201",
  ltps: "L",
});

describe("detectCrtSchedule", () => {
  it("detects Cluster 1 when Mon & Tue are free in H3–H11 and Wed/Thu have classes", () => {
    const info = detectCrtSchedule({
      MON: [slot(1, 2)],
      TUE: [],
      WED: [slot(3, 4)],
      THU: [slot(5, 6)],
      FRI: [slot(3, 5)],
      SAT: [],
    });
    expect(info).toEqual({
      cluster: 1,
      days: ["Mon", "Tue"],
      hoursRange: "H3–H11",
      source: "timetable",
    });
  });

  it("detects Cluster 2 when Wed & Thu are free in H3–H11 and Mon/Tue have classes", () => {
    const info = detectCrtSchedule({
      MON: [slot(3, 4)],
      TUE: [slot(7, 9)],
      WED: [],
      THU: [],
      FRI: [slot(4, 5)],
      SAT: [],
    });
    expect(info).toEqual({
      cluster: 2,
      days: ["Wed", "Thu"],
      hoursRange: "H3–H11",
      source: "timetable",
    });
  });

  it("returns null cluster when student has classes across Mon–Thu in H3–H11", () => {
    const info = detectCrtSchedule({
      MON: [slot(3, 4)],
      TUE: [slot(3, 4)],
      WED: [slot(3, 4)],
      THU: [slot(3, 4)],
      FRI: [slot(3, 4)],
      SAT: [],
    });
    expect(info.cluster).toBeNull();
    expect(info.source).toBe("none");
  });

  it("never false-matches an empty/unloaded timetable", () => {
    const info = detectCrtSchedule({ MON: [], TUE: [], WED: [], THU: [], FRI: [], SAT: [] });
    expect(info.cluster).toBeNull();
    expect(info.source).toBe("none");
  });
});

describe("isCrtDay", () => {
  it("matches IST weekday for Cluster 1 and Cluster 2", () => {
    const c1 = detectCrtSchedule({
      MON: [],
      TUE: [],
      WED: [slot(3)],
      THU: [slot(3)],
    });
    // 2026-12-28 is Monday, 2026-12-29 is Tuesday, 2026-12-30 is Wednesday
    expect(isCrtDay(c1, "2026-12-28")).toBe(true);
    expect(isCrtDay(c1, "2026-12-29")).toBe(true);
    expect(isCrtDay(c1, "2026-12-30")).toBe(false);
  });
});

describe("calculateCrtFullDayGuidance", () => {
  it("computes full-day recovery math for P=0, T=16", () => {
    const g75 = calculateCrtFullDayGuidance(0, 16, 75);
    expect(g75.meetsTarget).toBe(false);
    expect(g75.attendDaysNeeded).toBe(6);
    expect(g75.weeksNeeded).toBe(3);

    const g85 = calculateCrtFullDayGuidance(0, 16, 85);
    expect(g85.meetsTarget).toBe(false);
    expect(g85.attendDaysNeeded).toBe(12);
    expect(g85.weeksNeeded).toBe(6);
  });

  it("computes full-day safe skips when above target", () => {
    const g = calculateCrtFullDayGuidance(32, 32, 75);
    expect(g.meetsTarget).toBe(true);
    expect(g.canSkipDays).toBe(1); // 32 / 40 = 80% >= 75%, 32 / 48 = 66.7% < 75%
  });
});

describe("getCrtCacheTtlMs", () => {
  it("returns 30m on CRT day, 24h on off-day, and 7d when unregistered", () => {
    expect(getCrtCacheTtlMs(true, true)).toBe(30 * 60 * 1000);
    expect(getCrtCacheTtlMs(true, false)).toBe(24 * 60 * 60 * 1000);
    expect(getCrtCacheTtlMs(false, true)).toBe(7 * 24 * 60 * 60 * 1000);
    expect(getCrtCacheTtlMs(false, false)).toBe(7 * 24 * 60 * 60 * 1000);
  });
});
