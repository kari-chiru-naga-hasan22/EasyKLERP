import { describe, expect, it } from "vitest";
import { calculateSubjectModeMetrics } from "../attendanceMath";
import { buildMorningTriagePlan, simulateSelectedSlotsImpact } from "../morningTriage";
import type { AttendanceSubject, TimetableSlot } from "../types";

function makeSubject(
  code: string,
  components: Array<{ ltps: string; conducted: number; attended: number }>
): AttendanceSubject {
  const fullComps = components.map((c) => ({
    course_code: code,
    course_name: `Course ${code}`,
    ltps: c.ltps,
    weight: c.ltps === "P" ? 50 : 100,
    section: "S1",
    academic_year: "2026-2027",
    semester: "Odd Sem",
    fr_date: "N",
    conducted: c.conducted,
    attended: c.attended,
    absent: c.conducted - c.attended,
    tcbr: 0,
    portal_component_pct: Math.ceil((c.attended / c.conducted) * 100),
  }));
  return {
    course_code: code,
    course_name: `Course ${code}`,
    academic_year: "2026-2027",
    semester: "Odd Sem",
    components: fullComps,
    modes: {
      official: calculateSubjectModeMetrics(fullComps, "official"),
      all_tcbr: calculateSubjectModeMetrics(fullComps, "all_tcbr"),
      raw: calculateSubjectModeMetrics(fullComps, "raw"),
    },
  };
}

describe("morningTriage", () => {
  it("computes exact 100/100/50/25 ceiling drop for single slot and multi-component L+P full-day skip", () => {
    const subj = makeSubject("24SC2006", [
      { ltps: "L", conducted: 20, attended: 18 }, // 1800 / 2000
      { ltps: "P", conducted: 10, attended: 8 },  // 400 / 500 -> total 2200 / 2500 = 88%
    ]);

    const weekly: Record<string, TimetableSlot[]> = {
      TUE: [
        {
          period_start: 3,
          period_end: 3,
          periods: 1,
          start_time: "09:20",
          end_time: "10:10",
          course_code: "24SC2006",
          label: "24SC2006 (L)",
          room: "C-408",
          ltps: "L",
        },
        {
          period_start: 7,
          period_end: 8,
          periods: 2,
          start_time: "13:45",
          end_time: "15:25",
          course_code: "24SC2006",
          label: "24SC2006 (P)",
          room: "LAB-2",
          ltps: "P",
        },
      ],
    };

    // Tuesday 07:30 IST (02:00 UTC)
    const tuesdayMorning = new Date("2026-12-01T02:00:00.000Z");
    const plan = buildMorningTriagePlan(weekly, [subj], "official", { now: tuesdayMorning });
    expect(plan.targetDayKey).toBe("TUE");
    expect(plan.slots).toHaveLength(2);

    // Skipping 1 L period: 2200 / (2500 + 100) = 84.615% -> ceil = 85% -> Safe to Skip
    expect(plan.slots[0].currentPct).toBe(88);
    expect(plan.slots[0].ifSkippedPct).toBe(85);
    expect(plan.slots[0].verdict).toBe("safe_to_skip");

    // Skipping 2 P periods: 2200 / (2500 + 2*50) = 84.615% -> ceil = 85% -> Safe to Skip
    expect(plan.slots[1].ifSkippedPct).toBe(85);
    expect(plan.slots[1].verdict).toBe("safe_to_skip");

    // Full-day combined skip (1 L + 2 P = +200 weighted conducted): 2200 / 2700 = 81.48% -> ceil = 82%
    const combined = simulateSelectedSlotsImpact(
      plan.slots,
      new Set(plan.slots.map((s) => s.id)),
      [subj],
      "official"
    );
    expect(combined).toHaveLength(1);
    expect(combined[0].afterPct).toBe(82);
    expect(combined[0].status).toBe("warn");
  });
});
