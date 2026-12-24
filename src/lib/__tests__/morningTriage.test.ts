import { describe, expect, it } from "vitest";
import { calculateSubjectModeMetrics } from "../attendanceMath";
import {
  buildMorningTriagePlan,
  resolveSlotPostingState,
  classifyTriageVerdict,
  simulateSelectedSlotsImpact,
} from "../morningTriage";
import type { AttendanceSubject, TimetableSlot, TodayHourStatus } from "../types";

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
  it("classifies 3-tier Safe / Condoned / Must Attend thresholds strictly by afterSkipPct", () => {
    expect(classifyTriageVerdict(91, 89)).toBe("safe");
    expect(classifyTriageVerdict(85, 83)).toBe("condoned");
    expect(classifyTriageVerdict(87, 84)).toBe("condoned");
    expect(classifyTriageVerdict(77, 75)).toBe("condoned");
    expect(classifyTriageVerdict(76, 74)).toBe("must_attend");
  });

  it("computes exact 100/100/50/25 ceiling drop, summary counts, and multi-component L+P skip", () => {
    const subj = makeSubject("24SC2006", [
      { ltps: "L", conducted: 20, attended: 18 }, // 1800 / 2000
      { ltps: "P", conducted: 10, attended: 8 },  // 400 / 500 -> total 2200 / 2500 = 88%
    ]);

    const subjDropCondoned = makeSubject("24EC3112", [
      { ltps: "L", conducted: 30, attended: 26 }, // 26/30 = 86.67% -> 87%; skip 1 -> 26/31 = 83.87% -> 84% (Condoned)
    ]);

    const subjMustAttend = makeSubject("24CC3026", [
      { ltps: "L", conducted: 25, attended: 19 }, // 19/25 = 76%; skip 1 -> 19/26 = 73.07% -> 74% (Must Attend)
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
          period_start: 4,
          period_end: 4,
          periods: 1,
          start_time: "10:10",
          end_time: "11:00",
          course_code: "24EC3112",
          label: "24EC3112 (L)",
          room: "C-201",
          ltps: "L",
        },
        {
          period_start: 5,
          period_end: 5,
          periods: 1,
          start_time: "11:10",
          end_time: "12:00",
          course_code: "24CC3026",
          label: "24CC3026 (L)",
          room: "L-108",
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

    const tuesdayMorning = new Date("2026-12-01T02:00:00.000Z"); // 07:30 IST
    const plan = buildMorningTriagePlan(
      weekly,
      [subj, subjDropCondoned, subjMustAttend],
      "official",
      { now: tuesdayMorning }
    );

    expect(plan.targetDayKey).toBe("TUE");
    expect(plan.slots).toHaveLength(4);
    expect(plan.safeCount).toBe(2);
    expect(plan.condonedCount).toBe(1);
    expect(plan.mustAttendCount).toBe(1);

    expect(plan.slots[0].ifSkippedPct).toBe(85);
    expect(plan.slots[0].verdict).toBe("safe");

    expect(plan.slots[1].currentPct).toBe(87);
    expect(plan.slots[1].ifSkippedPct).toBe(84);
    expect(plan.slots[1].verdict).toBe("condoned");

    expect(plan.slots[2].currentPct).toBe(76);
    expect(plan.slots[2].ifSkippedPct).toBe(74);
    expect(plan.slots[2].verdict).toBe("must_attend");

    // Full-day combined skip for 24SC2006 (1 L + 2 P = +200 weighted conducted): 2200 / 2700 = 81.48% -> 82% (warn / condoned)
    const scSlots = plan.slots.filter((s) => s.courseCode === "24SC2006");
    const combined = simulateSelectedSlotsImpact(
      plan.slots,
      new Set(scSlots.map((s) => s.id)),
      [subj, subjDropCondoned, subjMustAttend],
      "official"
    );
    expect(combined).toHaveLength(1);
    expect(combined[0].afterPct).toBe(82);
    expect(combined[0].status).toBe("warn");
  });
});

describe("what is posted for today", () => {
  const slot = { course_code: "24AB1", period_start: 3, period_end: 4, label: "" } as unknown as TimetableSlot;
  const state = (statuses: Record<string, TodayHourStatus[] | null>) =>
    resolveSlotPostingState(slot, "24AB1", "L", statuses, true).postingState;

  it("tells an unreadable register apart from one without an entry", () => {
    expect(state({ "24AB1:L": null })).toBe("unknown");
    expect(state({})).toBe("unknown");
    expect(state({ "24AB1:L": [] })).toBe("not_posted");
    expect(state({ "24AB1:L": [{ hour: 3, status: "P" }] })).toBe("present");
    expect(state({ "24AB1:L": [{ hour: 3, status: "P" }, { hour: 4, status: "A" }] })).toBe("absent");
  });
});
