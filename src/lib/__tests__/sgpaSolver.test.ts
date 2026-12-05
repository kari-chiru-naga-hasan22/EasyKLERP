import { describe, expect, it } from "vitest";
import { detectCompletedTerm, solveGradesForTargetSgpa } from "../sgpaSolver";

describe("sgpaSolver & completed term detection", () => {
  it("detects completed terms from published courses or trend", () => {
    const courses = [
      { course_code: "24CS101", credits: 4, grade: "A+", term: "2025-2026 Odd Sem" },
      { course_code: "24CS102", credits: 3.5, grade: "A", term: "2025-2026 Odd Sem" },
    ];
    const done = detectCompletedTerm("2025-2026", "Odd Sem", courses, []);
    expect(done.isCompleted).toBe(true);
    expect(done.earnedCredits).toBe(7.5);
    expect(done.earnedSgpa).toBe(8.53);

    const active = detectCompletedTerm("2026-2027", "Even Sem", courses, []);
    expect(active.isCompleted).toBe(false);
  });

  it("solves credit-weighted grades for Target SGPA with fractional & 0-credit courses", () => {
    const courses = [
      { course_code: "24SC2006", course_name: "OOP", credits: 4.5 },
      { course_code: "24EC3112", course_name: "DTSP", credits: 1.5 },
      { course_code: "24CS03EF", course_name: "VP", credits: 3 },
      { course_code: "24UC001", course_name: "Seminar", credits: 0 },
    ];
    const res = solveGradesForTargetSgpa(courses, 8.5, { internalMax: 60, externalMax: 40 });
    expect(res.gpaCredits).toBe(9);
    expect(res.achievedSgpa).toBeGreaterThanOrEqual(8.5);
    expect(res.reachable).toBe(true);
    // Every GPA course respects >= 16/40 min external pass
    for (const c of res.courses) {
      if ((c.credits ?? 0) > 0) {
        expect(c.minExternalTarget).toBeGreaterThanOrEqual(16);
      }
    }
  });

  it("reallocates grade bumps when live internals make O unreachable on one course", () => {
    const courses = [
      // 45 internal -> O (90) needs 45/40 external (unreachable!), max reachable is A+ (85 -> 40/40)
      { course_code: "C1", course_name: "Hard", credits: 4, internalScored: 45 },
      // 54 internal -> O (90) needs 36/40 external (reachable!)
      { course_code: "C2", course_name: "Strong", credits: 4, internalScored: 54 },
    ];
    const res = solveGradesForTargetSgpa(courses, 9.5, { internalMax: 60, externalMax: 40 });
    const byCode = Object.fromEntries(res.courses.map((c) => [c.course_code, c]));
    expect(byCode.C1.grade).toBe("A+");
    expect(byCode.C1.unreachable).toBe(false);
    expect(byCode.C2.grade).toBe("O");
    expect(byCode.C2.minExternalTarget).toBe(36);
    expect(res.achievedSgpa).toBe(9.5);
  });
});
