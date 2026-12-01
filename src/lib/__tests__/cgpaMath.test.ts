import { describe, expect, it } from "vitest";
import {
  computeCreditWeightedGpa,
  computeWhatIfProjection,
  deduplicateCourses,
  getDegreeClassification,
  getEquivalentPercentage,
  solveTargetCgpa,
} from "../cgpaMath";

describe("KL University CGPA & What-If Math", () => {
  it("computes exact credit-weighted SGPA/CGPA (211 / 27.5 = 7.67)", () => {
    const courses = [
      { course_code: "C1", credits: 4, grade: "A" },   // 32
      { course_code: "C2", credits: 4, grade: "A+" },  // 36
      { course_code: "C3", credits: 4, grade: "B+" },  // 28
      { course_code: "C4", credits: 4, grade: "B+" },  // 28
      { course_code: "C5", credits: 4, grade: "A" },   // 32
      { course_code: "C6", credits: 3, grade: "B+" },  // 21
      { course_code: "C7", credits: 4.5, grade: "B+" }, // 31.5 -> 208.5? Wait: let's make exact 211 / 27.5:
    ];
    // 4*8 + 4*9 + 4*7 + 4*7 + 4*8 + 3*7 + 4.5*8? 32+36+28+28+32+21+36 = 213.
    // Let's use exact: 211 / 27.5:
    const exactCourses = [
      { course_code: "C1", credits: 4, grade: "A" },   // 32
      { course_code: "C2", credits: 4, grade: "A+" },  // 36
      { course_code: "C3", credits: 4, grade: "B+" },  // 28
      { course_code: "C4", credits: 4, grade: "B+" },  // 28
      { course_code: "C5", credits: 4, grade: "A" },   // 32
      { course_code: "C6", credits: 3, grade: "A" },   // 24
      { course_code: "C7", credits: 4.5, grade: "B+" }, // 31.5? Wait: 32+36+28+28+32+24+31.5 = 211.5.
    ];
    const exact211 = [
      { course_code: "C1", credits: 4, grade: "A" },    // 32
      { course_code: "C2", credits: 4, grade: "A+" },   // 36
      { course_code: "C3", credits: 4, grade: "B+" },   // 28
      { course_code: "C4", credits: 4, grade: "B+" },   // 28
      { course_code: "C5", credits: 4, grade: "B+" },   // 28
      { course_code: "C6", credits: 3, grade: "A" },    // 24
      { course_code: "C7", credits: 2.5, grade: "O" },  // 25
      { course_code: "C8", credits: 2, grade: "C" },    // 10 -> total = 211, credits = 27.5
    ];
    const res = computeCreditWeightedGpa(exact211);
    expect(res.totalCredits).toBe(27.5);
    expect(res.totalPoints).toBe(211);
    expect(res.gpa).toBe(7.67);
  });

  it("excludes 0-credit courses and deduplicates cleared backlogs", () => {
    const courses = [
      { course_code: "23UC0013", credits: 0, grade: "P" },
      { course_code: "24CS101", credits: 4, grade: "F" },
      { course_code: "24CS101", credits: 4, grade: "A+" }, // Cleared backlog
      { course_code: "24CS102", credits: 3, grade: "O" },
    ];
    const deduped = deduplicateCourses(courses);
    expect(deduped.length).toBe(2);
    expect(deduped.find((c) => c.course_code === "23UC0013")).toBeUndefined();
    const res = computeCreditWeightedGpa(courses);
    expect(res.totalCredits).toBe(7);
    expect(res.totalPoints).toBe(36 + 30);
    expect(res.gpa).toBe(9.43);
  });

  it("computes official equivalent percentage and degree classification", () => {
    expect(getEquivalentPercentage(8.5)).toBe(77.5);
    expect(getDegreeClassification(7.5)).toBe("First Class with Distinction");
    expect(getDegreeClassification(7.0)).toBe("First Class");
    expect(getDegreeClassification(6.0)).toBe("Second Class");
    expect(getDegreeClassification(5.4)).toBe("Pass Class");
  });

  it("solves Target CGPA and flags >10.0 as unreachable", () => {
    const reachable = solveTargetCgpa(8.0, 80, 8.5, 40);
    expect(reachable.reachable).toBe(true);
    expect(reachable.requiredSgpa).toBe(9.5);

    const unreachable = solveTargetCgpa(7.0, 100, 9.0, 20);
    expect(unreachable.reachable).toBe(false);
    expect(unreachable.requiredSgpa).toBeGreaterThan(10);
  });

  it("computes What-If projection for current semester courses", () => {
    const base = [{ course_code: "C1", credits: 20, grade: "A" }]; // 8.0
    const whatIf = [
      { course_code: "N1", course_name: "DSP", credits: 4, grade: "O" as const }, // 40
      { course_code: "N2", course_name: "OOP", credits: 4, grade: "A+" as const }, // 36
    ];
    const proj = computeWhatIfProjection(base, whatIf);
    expect(proj.semSgpa).toBe(9.5);
    expect(proj.newCgpa).toBe(8.43);
    expect(proj.delta).toBe(0.43);
  });
});
