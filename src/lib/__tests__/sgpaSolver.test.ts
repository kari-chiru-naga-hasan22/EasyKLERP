import { describe, expect, it } from "vitest";
import { KL_GRADE_POINTS } from "../cgpaMath";
import {
  GRADE_CUTOFFS_PCT,
  computeCourseMarkRequirements,
  computeFilledInternalStats,
  detectCompletedTerm,
  solveGradesForTargetSgpa,
} from "../sgpaSolver";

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

  it("reallocates grade bumps when finalized internals make O unreachable on one course", () => {
    const courses = [
      // Finalized 60/60 with 45 internal -> O (90) needs 45/40 external (unreachable!), max reachable is A+ (85 -> 40/40)
      { course_code: "C1", course_name: "Hard", credits: 4, internalScored: 45, filledInternalWeight: 60 },
      // Finalized 60/60 with 54 internal -> O (90) needs 36/40 external (reachable!)
      { course_code: "C2", course_name: "Strong", credits: 4, internalScored: 54, filledInternalWeight: 60 },
    ];
    const res = solveGradesForTargetSgpa(courses, 9.5, { internalMax: 60, externalMax: 40 });
    const byCode = Object.fromEntries(res.courses.map((c) => [c.course_code, c]));
    expect(byCode.C1.grade).toBe("A+");
    expect(byCode.C1.unreachable).toBe(false);
    expect(byCode.C2.grade).toBe("O");
    expect(byCode.C2.minExternalTarget).toBe(36);
    expect(res.achievedSgpa).toBe(9.5);
  });

  it("keeps Min Internal constant and switches Min External & Unreachable strictly at 60/60 filled", () => {
    // Phase 1: Incomplete internals (46/60 filled, 39.1 gained)
    const partial = computeCourseMarkRequirements(
      { course_code: "24EC3112", course_name: "DTSP", credits: 4, internalScored: 39.1, filledInternalWeight: 46 },
      "A+",
      { internalMax: 60, externalMax: 40 }
    );
    expect(partial.isInternalComplete).toBe(false);
    expect(partial.minInternalTarget).toBe(48);
    expect(partial.minExternalTarget).toBe(32);
    expect(partial.unreachable).toBe(false);

    // Phase 2: Complete internals (60/60 filled, 35.6 gained -> A+ unreachable since 80 - 35.6 = 44.4 > 40)
    const finalizedAPlus = computeCourseMarkRequirements(
      { course_code: "24SC2006", course_name: "OOP", credits: 4.5, internalScored: 35.6, filledInternalWeight: 60 },
      "A+",
      { internalMax: 60, externalMax: 40 }
    );
    expect(finalizedAPlus.isInternalComplete).toBe(true);
    expect(finalizedAPlus.minInternalTarget).toBe(48); // NEVER overwritten by 35.6
    expect(finalizedAPlus.unreachable).toBe(true); // 80 - 35.6 = 44.4 > 40

    const finalizedA = computeCourseMarkRequirements(
      { course_code: "24SC2006", course_name: "OOP", credits: 4.5, internalScored: 35.6, filledInternalWeight: 60 },
      "A",
      { internalMax: 60, externalMax: 40 }
    );
    expect(finalizedA.minInternalTarget).toBe(42);
    expect(finalizedA.minExternalTarget).toBe(34.5); // ceilHalf(70 - 35.6) = 34.5
    expect(finalizedA.unreachable).toBe(false);

    // Solver caps OOP at A and shifts upgrades to other courses, and achievedSgpa matches exact sum(C_i*G_i)/sum(C_i)
    const res = solveGradesForTargetSgpa(
      [
        { course_code: "24SC2006", course_name: "OOP", credits: 4.5, internalScored: 35.6, filledInternalWeight: 60 },
        { course_code: "24EC3112", course_name: "DTSP", credits: 4, internalScored: 39.1, filledInternalWeight: 46 },
      ],
      8.5,
      { internalMax: 60, externalMax: 40 }
    );
    const byCode = Object.fromEntries(res.courses.map((c) => [c.course_code, c]));
    expect(byCode["24SC2006"].grade).toBe("A");
    // 4.5*8 + 4*9 = 72 < 72.25 (8.5*8.5), so solver upgrades 24EC3112 to O (10) -> 76/8.5 = 8.94
    expect(byCode["24EC3112"].grade).toBe("O");
    expect(res.achievedSgpa).toBe(8.94);

    const manualSum = res.courses.reduce(
      (acc, c) => acc + (c.credits ?? 0) * KL_GRADE_POINTS[c.grade],
      0
    );
    expect(res.achievedSgpa).toBe(Math.round((manualSum / res.gpaCredits) * 100) / 100);
    for (const c of res.courses) {
      expect(c.totalTargetMarks).toBe(GRADE_CUTOFFS_PCT[c.grade]);
    }
  });

  it("counts a posted zero and ignores marks that are not uploaded yet", () => {
    const stats = computeFilledInternalStats([
      { posted: true, weight: 20, weighted_marks: 15.5 },
      { posted: true, weight: 20, weighted_marks: 0 },
      { posted: false, weight: 20, weighted_marks: 0 },
    ]);
    expect(stats).toEqual({ internalGained: 15.5, filledInternalWeight: 40 });
    expect(computeFilledInternalStats([{ posted: false, weight: 60, weighted_marks: 0 }])).toEqual({
      internalGained: null,
      filledInternalWeight: 0,
    });
  });
});
