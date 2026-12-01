import { beforeEach, describe, expect, it } from "vitest";
import { calculateSubjectModeMetrics } from "../attendanceMath";
import { computeStudentMetrics, FLAT_CONDONATION_FEE_INR } from "../studentMetrics";
import type { AttendanceSubject } from "../types";

const store = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
  setItem: (k: string, v: string) => {
    store.set(k, String(v));
  },
  removeItem: (k: string) => {
    store.delete(k);
  },
  clear: () => store.clear(),
};

function makeSubject(code: string, conducted: number, attended: number): AttendanceSubject {
  const comps = [
    {
      course_code: code,
      course_name: `Subject ${code}`,
      ltps: "L",
      weight: 100,
      section: "S1",
      academic_year: "2026-2027",
      semester: "Odd Sem",
      fr_date: "N",
      conducted,
      attended,
      absent: conducted - attended,
      tcbr: 0,
      portal_component_pct: Math.ceil((attended / conducted) * 100),
    },
  ];
  return {
    course_code: code,
    course_name: `Subject ${code}`,
    academic_year: "2026-2027",
    semester: "Odd Sem",
    components: comps,
    modes: {
      official: calculateSubjectModeMetrics(comps, "official"),
      all_tcbr: calculateSubjectModeMetrics(comps, "all_tcbr"),
      raw: calculateSubjectModeMetrics(comps, "raw"),
    },
  };
}

describe("studentMetrics flat ₹500 condonation fee", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("returns flat ₹500 Saved (NOT ₹3,500) when all 7 subjects are ≥85%", () => {
    const subjects = Array.from({ length: 7 }, (_, i) =>
      makeSubject(`24CS10${i}`, 20, i < 2 ? 17 : 19) // 2 at 85% borderline, 5 at 95%
    );
    const m = computeStudentMetrics(subjects, "official");
    expect(m.safeCount).toBe(7);
    expect(m.condonationStatus).toBe("saved");
    expect(m.condonationAmountInr).toBe(FLAT_CONDONATION_FEE_INR);
    expect(m.condonationSavedInr).toBe(500);
    expect(m.condonationHeadline).toBe("₹500 Saved");
    expect(m.condonationSubtext).toContain("2 borderline (85–88%)");
  });

  it("returns flat ₹500 At Risk when 1 subject is in 75–84%", () => {
    const subjects = [
      makeSubject("24CS101", 20, 16), // 80%
      makeSubject("24CS102", 20, 18), // 90%
    ];
    const m = computeStudentMetrics(subjects, "official");
    expect(m.condonationRiskCount).toBe(1);
    expect(m.condonationStatus).toBe("at_risk");
    expect(m.condonationAmountInr).toBe(500);
    expect(m.condonationHeadline).toBe("₹500 At Risk");
    expect(m.condonationSubtext).toContain("covers all 1 subject in 75–84%");
  });

  it("returns flat ₹500 At Risk (NOT ₹2,000) when 4 subjects are in 75–84%", () => {
    const subjects = [
      makeSubject("24CS101", 20, 16), // 80%
      makeSubject("24CS102", 20, 15), // 75%
      makeSubject("24CS103", 20, 16), // 80%
      makeSubject("24CS104", 20, 16), // 80%
      makeSubject("24CS105", 20, 18), // 90%
    ];
    const m = computeStudentMetrics(subjects, "official");
    expect(m.condonationRiskCount).toBe(4);
    expect(m.condonationStatus).toBe("at_risk");
    expect(m.condonationAmountInr).toBe(500);
    expect(m.condonationAtRiskInr).toBe(500);
    expect(m.condonationHeadline).toBe("₹500 At Risk");
    expect(m.condonationSubtext).toContain("covers all 4 subjects in 75–84%");
  });

  it("returns neutral ₹0 state when there are 0 subjects", () => {
    const m = computeStudentMetrics([], "official");
    expect(m.condonationStatus).toBe("none");
    expect(m.condonationAmountInr).toBe(0);
    expect(m.condonationHeadline).toBe("—");
  });
});
