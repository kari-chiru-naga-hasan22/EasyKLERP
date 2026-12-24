import {
  KL_GRADE_POINTS,
  computeCreditWeightedGpa,
  type GradeCourseInput,
  type KlGrade,
} from "./cgpaMath";
import { KLU_GRADE_CUTOFFS_PCT } from "./gradeScale";

export const GRADE_CUTOFFS_PCT: Record<KlGrade, number> = KLU_GRADE_CUTOFFS_PCT;

const ASC_PASS_GRADES: KlGrade[] = ["P", "C", "B", "B+", "A", "A+", "O"];

export interface SgpaCourseInput {
  course_code: string;
  course_name: string;
  credits: number | null;
  internalScored?: number | null;
  filledInternalWeight?: number | null;
  internalMax?: number | null;
  externalMax?: number | null;
}

export interface SolvedCourseTarget {
  course_code: string;
  course_name: string;
  credits: number | null;
  grade: KlGrade;
  gradePoints: number;
  internalMax: number;
  externalMax: number;
  internalGained: number | null;
  filledInternalWeight: number;
  isInternalComplete: boolean;
  isMinPassExternal: boolean;
  minInternalTarget: number;
  minExternalTarget: number;
  minExternalPass: number;
  hardMinInternalIfFullExt: number;
  totalTargetMarks: number;
  unreachable: boolean;
}

export interface SgpaSolverResult {
  targetSgpa: number;
  achievedSgpa: number;
  gpaCredits: number;
  courses: SolvedCourseTarget[];
  reachable: boolean;
}

function roundHalf(val: number): number {
  return Math.round(val * 2) / 2;
}

function ceilHalf(val: number): number {
  return Math.ceil(val * 2) / 2;
}

export function computeCourseMarkRequirements(
  course: SgpaCourseInput,
  grade: KlGrade,
  defaultSplit: { internalMax: number; externalMax: number } = {
    internalMax: 60,
    externalMax: 40,
  }
): SolvedCourseTarget {
  const internalMax =
    course.internalMax && course.internalMax > 0
      ? course.internalMax
      : defaultSplit.internalMax;
  const externalMax =
    course.externalMax && course.externalMax > 0
      ? course.externalMax
      : defaultSplit.externalMax;
  const totalMax = internalMax + externalMax;
  const minExternalPass = Math.ceil(0.4 * externalMax);
  const cutoffPct = GRADE_CUTOFFS_PCT[grade] ?? 40;
  const totalTargetMarks = Math.ceil(Number(((cutoffPct * totalMax) / 100).toFixed(6)));
  const hardMinInternalIfFullExt = Math.max(0, totalTargetMarks - externalMax);

  // MIN INTERNAL is ALWAYS the constant benchmark from Target Grade cutoff T and internalMax
  const minInternalTarget = roundHalf((cutoffPct * internalMax) / 100);

  const internalGained =
    typeof course.internalScored === "number" && !Number.isNaN(course.internalScored)
      ? course.internalScored
      : null;
  const filledInternalWeight =
    typeof course.filledInternalWeight === "number" && !Number.isNaN(course.filledInternalWeight)
      ? course.filledInternalWeight
      : 0;
  const isInternalComplete =
    internalGained !== null && filledInternalWeight >= internalMax - 0.01;

  if (isInternalComplete) {
    const scored = internalGained as number;
    const rawNeeded = totalTargetMarks - scored;
    const neededExt = Math.max(minExternalPass, ceilHalf(rawNeeded));
    const unreachable = rawNeeded > externalMax || neededExt > externalMax;
    const isMinPassExternal = !unreachable && rawNeeded <= minExternalPass;
    return {
      course_code: course.course_code,
      course_name: course.course_name,
      credits: course.credits,
      grade,
      gradePoints: KL_GRADE_POINTS[grade] ?? 0,
      internalMax,
      externalMax,
      internalGained: scored,
      filledInternalWeight,
      isInternalComplete: true,
      isMinPassExternal,
      minInternalTarget,
      minExternalTarget: neededExt,
      minExternalPass,
      hardMinInternalIfFullExt,
      totalTargetMarks,
      unreachable,
    };
  }

  // Phase 1: Internals incomplete -> compute Min External strictly from Min Internal.
  // Even full marks in everything still open may not be enough for this grade.
  const bestPossible =
    (internalGained ?? 0) + Math.max(0, internalMax - filledInternalWeight) + externalMax;
  const phase1Ext = Math.max(
    minExternalPass,
    roundHalf(totalTargetMarks - minInternalTarget)
  );
  return {
    course_code: course.course_code,
    course_name: course.course_name,
    credits: course.credits,
    grade,
    gradePoints: KL_GRADE_POINTS[grade] ?? 0,
    internalMax,
    externalMax,
    internalGained,
    filledInternalWeight,
    isInternalComplete: false,
    isMinPassExternal: false,
    minInternalTarget,
    minExternalTarget: phase1Ext,
    minExternalPass,
    hardMinInternalIfFullExt,
    totalTargetMarks,
    unreachable: internalGained !== null && bestPossible < totalTargetMarks - 0.001,
  };
}

export function computeFilledInternalStats(
  components: Array<{
    weight: number;
    total_marks: number;
    weighted_marks: number;
    co_breakdown?: Array<{ co: string; marks: number }>;
  }> = []
): { internalGained: number | null; filledInternalWeight: number } {
  let gained = 0;
  let filledWt = 0;
  let hasAny = false;
  for (const c of components) {
    const isGraded =
      (typeof c.weighted_marks === "number" && c.weighted_marks > 0) ||
      (typeof c.total_marks === "number" && c.total_marks > 0) ||
      (Array.isArray(c.co_breakdown) && c.co_breakdown.length > 0);
    if (isGraded) {
      hasAny = true;
      gained += Math.max(0, c.weighted_marks || 0);
      filledWt += Math.max(0, c.weight || 0);
    }
  }
  return {
    internalGained: hasAny ? Math.round(gained * 100) / 100 : null,
    filledInternalWeight: Math.round(filledWt * 100) / 100,
  };
}

export function isGradeReachableForCourse(
  course: SgpaCourseInput,
  grade: KlGrade,
  defaultSplit: { internalMax: number; externalMax: number }
): boolean {
  const req = computeCourseMarkRequirements(course, grade, defaultSplit);
  return !req.unreachable;
}

export function solveGradesForTargetSgpa(
  courses: SgpaCourseInput[],
  targetSgpa: number,
  defaultSplit: { internalMax: number; externalMax: number } = {
    internalMax: 60,
    externalMax: 40,
  },
  manualOverrides?: Record<string, KlGrade>
): SgpaSolverResult {
  const clampedTarget = Math.min(10, Math.max(4, targetSgpa));
  const gpaBearing = courses.filter((c) => (c.credits ?? 0) > 0);
  const gpaCredits = gpaBearing.reduce((acc, c) => acc + (c.credits ?? 0), 0);

  if (gpaCredits <= 0) {
    return {
      targetSgpa: clampedTarget,
      achievedSgpa: 0,
      gpaCredits: 0,
      courses: courses.map((c) => computeCourseMarkRequirements(c, "A+", defaultSplit)),
      reachable: true,
    };
  }

  const floorPt = Math.min(10, Math.max(4, Math.floor(clampedTarget)));
  const floorGrade =
    ASC_PASS_GRADES.find((g) => KL_GRADE_POINTS[g] >= floorPt) || "P";

  const assigned: Record<string, KlGrade> = {};
  for (const c of courses) {
    const code = c.course_code.trim().toUpperCase();
    if (manualOverrides && manualOverrides[code]) {
      assigned[code] = manualOverrides[code];
      continue;
    }
    if ((c.credits ?? 0) <= 0) {
      assigned[code] = "P";
      continue;
    }
    // Start at floorGrade, but cap down if live internals make floorGrade unreachable
    let g: KlGrade = floorGrade;
    if (!isGradeReachableForCourse(c, g, defaultSplit)) {
      const idx = ASC_PASS_GRADES.indexOf(g);
      for (let i = idx - 1; i >= 0; i -= 1) {
        if (isGradeReachableForCourse(c, ASC_PASS_GRADES[i], defaultSplit)) {
          g = ASC_PASS_GRADES[i];
          break;
        }
      }
    }
    assigned[code] = g;
  }

  const calcPoints = () =>
    gpaBearing.reduce((sum, c) => {
      const g = assigned[c.course_code.trim().toUpperCase()] || "P";
      return sum + (c.credits ?? 0) * (KL_GRADE_POINTS[g] ?? 0);
    }, 0);

  const requiredCreditPoints = clampedTarget * gpaCredits;

  // Upgrade courses by 1 step, prioritizing higher-credit courses first and stronger internals
  if (!manualOverrides || Object.keys(manualOverrides).length === 0) {
    const prioritized = [...gpaBearing].sort((a, b) => {
      const crDiff = (b.credits ?? 0) - (a.credits ?? 0);
      if (crDiff !== 0) return crDiff;
      return (b.internalScored ?? 0) - (a.internalScored ?? 0);
    });

    let guard = 0;
    while (calcPoints() + 0.0001 < requiredCreditPoints && guard < 200) {
      guard += 1;
      let upgraded = false;
      for (const c of prioritized) {
        const code = c.course_code.trim().toUpperCase();
        const curIdx = ASC_PASS_GRADES.indexOf(assigned[code]);
        if (curIdx >= 0 && curIdx < ASC_PASS_GRADES.length - 1) {
          const nextGrade = ASC_PASS_GRADES[curIdx + 1];
          if (isGradeReachableForCourse(c, nextGrade, defaultSplit)) {
            assigned[code] = nextGrade;
            upgraded = true;
            if (calcPoints() + 0.0001 >= requiredCreditPoints) break;
          }
        }
      }
      if (!upgraded) break;
    }
  }

  const totalPts = calcPoints();
  const achievedSgpa = Math.round((totalPts / gpaCredits) * 100) / 100;
  const solvedCourses = courses.map((c) => {
    const code = c.course_code.trim().toUpperCase();
    return computeCourseMarkRequirements(c, assigned[code] || "P", defaultSplit);
  });

  return {
    targetSgpa: clampedTarget,
    achievedSgpa,
    gpaCredits,
    courses: solvedCourses,
    reachable: totalPts + 0.0001 >= requiredCreditPoints,
  };
}

export interface CompletedTermMatch {
  isCompleted: boolean;
  earnedSgpa: number | null;
  earnedCredits: number;
  termLabel: string;
}

export function detectCompletedTerm(
  yearLabel: string | undefined,
  semLabel: string | undefined,
  completedCourses: GradeCourseInput[],
  trend: Array<{ term: string; credits: number; sgpa: number; cgpa: number }> = []
): CompletedTermMatch {
  const y = (yearLabel || "").trim().toLowerCase();
  const s = (semLabel || "").trim().toLowerCase();
  if (!y || !s) {
    return { isCompleted: false, earnedSgpa: null, earnedCredits: 0, termLabel: "" };
  }

  const matchingCourses = completedCourses.filter((c) => {
    const t = (c.term || "").toLowerCase();
    return t.includes(y) && t.includes(s);
  });

  if (matchingCourses.length > 0) {
    const stats = computeCreditWeightedGpa(matchingCourses);
    return {
      isCompleted: true,
      earnedSgpa: stats.gpa,
      earnedCredits: stats.totalCredits,
      termLabel: `${yearLabel} ${semLabel}`,
    };
  }

  const matchingTrend = trend.find((tr) => {
    const t = (tr.term || "").toLowerCase();
    return t.includes(y) && t.includes(s);
  });

  if (matchingTrend) {
    return {
      isCompleted: true,
      earnedSgpa: matchingTrend.sgpa,
      earnedCredits: matchingTrend.credits,
      termLabel: matchingTrend.term,
    };
  }

  return { isCompleted: false, earnedSgpa: null, earnedCredits: 0, termLabel: "" };
}
