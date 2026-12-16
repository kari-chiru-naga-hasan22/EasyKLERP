import { describe, expect, it } from "vitest";
import { predictExternalMarks } from "../examPredictor";
import {
  KLU_GRADE_CUTOFFS_PCT,
  getGradeFromTotalPct,
  getMinInternalForGrade,
} from "../gradeScale";
import { solveGradesForTargetSgpa } from "../sgpaSolver";

describe("KL University official grading scale (gradeScale.ts)", () => {
  it("maps all official KLU boundaries accurately", () => {
    expect(getGradeFromTotalPct(100)).toBe("O");
    expect(getGradeFromTotalPct(90)).toBe("O");
    expect(getGradeFromTotalPct(81)).toBe("A+");
    expect(getGradeFromTotalPct(80)).toBe("A+");
    expect(getGradeFromTotalPct(71)).toBe("A");
    expect(getGradeFromTotalPct(70)).toBe("A");
    expect(getGradeFromTotalPct(67)).toBe("B+");
    expect(getGradeFromTotalPct(60)).toBe("B+");
    expect(getGradeFromTotalPct(56)).toBe("B");
    expect(getGradeFromTotalPct(50)).toBe("B");
    expect(getGradeFromTotalPct(46)).toBe("C");
    expect(getGradeFromTotalPct(40)).toBe("P");
    expect(getGradeFromTotalPct(39)).toBe("F");
  });

  it("computes exact 60/40 finalized min internal floors", () => {
    expect(getMinInternalForGrade("O", 60, 40)).toBe(50);
    expect(getMinInternalForGrade("A+", 60, 40)).toBe(40);
    expect(getMinInternalForGrade("A", 60, 40)).toBe(30);
    expect(getMinInternalForGrade("B+", 60, 40)).toBe(20);
    expect(getMinInternalForGrade("B", 60, 40)).toBe(10);
    expect(getMinInternalForGrade("C", 60, 40)).toBe(6);
    expect(getMinInternalForGrade("P", 60, 40)).toBe(0);
  });

  it("matches exact reference case: 24CS03EF (34.6 internal, 60/40 preset)", () => {
    const res = predictExternalMarks({
      internalScored: 34.6,
      internalMax: 60,
      externalMax: 40,
      minExternalPassPct: 40,
    });
    const byGrade = new Map(res.rows.map((r) => [r.grade, r]));

    expect(byGrade.get("Pass")?.requiredExternal).toBe(16);
    expect(byGrade.get("C")?.requiredExternal).toBe(16);
    expect(byGrade.get("B")?.requiredExternal).toBe(16);
    expect(byGrade.get("B+")?.requiredExternal).toBe(25.4);
    expect(byGrade.get("B+")?.status).toBe("reachable");
    expect(byGrade.get("A")?.requiredExternal).toBe(35.4);
    expect(byGrade.get("A")?.status).toBe("reachable");
    expect(byGrade.get("A+")?.status).toBe("unreachable");
    expect(byGrade.get("O")?.status).toBe("unreachable");
  });

  it("caps finalized subjects in Grade Planner using official KLU cutoffs", () => {
    expect(KLU_GRADE_CUTOFFS_PCT["A+"]).toBe(80);
    const solved = solveGradesForTargetSgpa(
      [
        { course_code: "C1", course_name: "C1", credits: 4, internalScored: 48.6, filledInternalWeight: 60, internalMax: 60, externalMax: 40 },
        { course_code: "C2", course_name: "C2", credits: 4, internalScored: 40.6, filledInternalWeight: 60, internalMax: 60, externalMax: 40 },
        { course_code: "C3", course_name: "C3", credits: 4, internalScored: 35.0, filledInternalWeight: 60, internalMax: 60, externalMax: 40 },
      ],
      10.0,
      { internalMax: 60, externalMax: 40 }
    );
    const byCode = new Map(solved.courses.map((c) => [c.course_code, c]));
    expect(byCode.get("C1")?.grade).toBe("A+");
    expect(byCode.get("C2")?.grade).toBe("A+");
    expect(byCode.get("C3")?.grade).toBe("A");
  });
});
