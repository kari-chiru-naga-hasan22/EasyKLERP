export type KlGrade = "O" | "A+" | "A" | "B+" | "B" | "C" | "P" | "F" | "AB" | "DT";

export const KL_GRADE_POINTS: Record<string, number> = {
  O: 10,
  "A+": 9,
  A: 8,
  "B+": 7,
  B: 6,
  C: 5,
  P: 4,
  F: 0,
  AB: 0,
  DT: 0,
};

export const SELECTABLE_GRADES: KlGrade[] = ["O", "A+", "A", "B+", "B", "C", "P", "F"];

export interface GradeCourseInput {
  course_code: string;
  course_name?: string;
  credits: number;
  grade: string;
  grade_points?: number;
  term?: string;
  term_sort_key?: number;
}

export interface WhatIfCourseItem {
  course_code: string;
  course_name: string;
  credits: number | null;
  officialCredits?: number | null;
  grade: KlGrade;
  isCustom?: boolean;
  isOfficial?: boolean;
  isPublished?: boolean;
}

export function formatCredits(credits: number | null | undefined): string {
  if (credits === null || credits === undefined || Number.isNaN(credits)) return "—";
  const rounded = Math.round(credits * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}

export function getGradePoints(grade: string, explicitPoints?: number): number {
  const norm = (grade || "").trim().toUpperCase();
  if (norm in KL_GRADE_POINTS) {
    return KL_GRADE_POINTS[norm];
  }
  if (typeof explicitPoints === "number" && !isNaN(explicitPoints)) {
    return explicitPoints;
  }
  return 0;
}

/** False for courses whose result is not out yet (blank, "NA", "I", "W"...); they carry no points. */
export function hasPublishedGrade(course: GradeCourseInput): boolean {
  const norm = (course.grade || "").trim().toUpperCase();
  return norm in KL_GRADE_POINTS || (course.grade_points ?? 0) > 0;
}

/**
 * Deduplicate completed courses by course_code, keeping the latest passed attempt
 * (or latest attempt if none passed), and exclude 0-credit and ungraded courses.
 */
export function deduplicateCourses<T extends GradeCourseInput>(courses: T[]): T[] {
  const byCode = new Map<string, T>();
  // The portal lists attempts in no fixed order, so go oldest term first
  const oldestFirst = [...courses].sort((a, b) => (a.term_sort_key ?? 0) - (b.term_sort_key ?? 0));

  for (const c of oldestFirst) {
    const credits = Number(c.credits) || 0;
    if (credits <= 0 || !hasPublishedGrade(c)) continue;

    const code = (c.course_code || "").trim().toUpperCase();
    if (!code) continue;

    const gp = getGradePoints(c.grade, c.grade_points);
    const existing = byCode.get(code);
    if (!existing) {
      byCode.set(code, c);
      continue;
    }

    const existingGp = getGradePoints(existing.grade, existing.grade_points);
    // Keep latest passed attempt; if current passed or existing failed, replace
    if (gp > 0 || existingGp === 0) {
      byCode.set(code, c);
    }
  }

  return Array.from(byCode.values());
}

/**
 * Compute raw credit-weighted CGPA/SGPA directly from course-level data.
 */
export function computeCreditWeightedGpa(courses: GradeCourseInput[]): {
  gpa: number;
  totalCredits: number;
  totalPoints: number;
} {
  const clean = deduplicateCourses(courses);
  let totalCredits = 0;
  let totalPoints = 0;

  for (const c of clean) {
    const cr = Number(c.credits) || 0;
    const gp = getGradePoints(c.grade, c.grade_points);
    totalCredits += cr;
    totalPoints += cr * gp;
  }

  const gpa = totalCredits > 0 ? Math.round((totalPoints / totalCredits) * 100) / 100 : 0;
  return { gpa, totalCredits, totalPoints };
}

export function getEquivalentPercentage(cgpa: number): number {
  if (cgpa <= 0) return 0;
  return Math.max(0, Math.round((10 * cgpa - 7.5) * 100) / 100);
}

export function getDegreeClassification(cgpa: number): string {
  if (cgpa >= 7.5) return "First Class with Distinction";
  if (cgpa >= 6.75) return "First Class";
  if (cgpa >= 5.75) return "Second Class";
  if (cgpa >= 5.25) return "Pass Class";
  return "Below Pass Class";
}

export interface TargetCgpaResult {
  targetCgpa: number;
  requiredSgpa: number;
  reachable: boolean;
  alreadyAchieved: boolean;
}

export function solveTargetCgpa(
  currentCgpa: number,
  currentCredits: number,
  targetCgpa: number,
  remainingCredits: number
): TargetCgpaResult {
  if (remainingCredits <= 0) {
    return {
      targetCgpa,
      requiredSgpa: 0,
      reachable: currentCgpa >= targetCgpa,
      alreadyAchieved: currentCgpa >= targetCgpa,
    };
  }

  const totalCredits = currentCredits + remainingCredits;
  const requiredPoints = targetCgpa * totalCredits - currentCgpa * currentCredits;
  const requiredSgpa = Math.round((requiredPoints / remainingCredits) * 100) / 100;

  return {
    targetCgpa,
    requiredSgpa,
    reachable: requiredSgpa <= 10.0,
    alreadyAchieved: requiredSgpa <= 0,
  };
}

export function computeWhatIfProjection(
  completedCourses: GradeCourseInput[],
  whatIfCourses: WhatIfCourseItem[],
  fallbackCgpa = 0,
  fallbackCredits = 0
): {
  baseCgpa: number;
  baseCredits: number;
  semSgpa: number;
  semCredits: number;
  newCgpa: number;
  delta: number;
  equivalentPct: number;
  classification: string;
} {
  // Prevent double-counting: if any whatIfCourse already exists in completedCourses
  // (e.g. end-sem results already published), replace those course entries in the simulation
  // rather than adding them a second time.
  const whatIfCodes = new Set(
    whatIfCourses
      .map((c) => (c.course_code || "").trim().toUpperCase())
      .filter(Boolean)
  );
  const dedupedCompleted = deduplicateCourses(completedCourses);
  const nonOverlappingCompleted = dedupedCompleted.filter(
    (c) => !whatIfCodes.has((c.course_code || "").trim().toUpperCase())
  );

  const fullBase = computeCreditWeightedGpa(completedCourses);
  const nonOverlapBase = computeCreditWeightedGpa(nonOverlappingCompleted);

  const hasRawCompleted = fullBase.totalCredits > 0;
  const baseCredits = hasRawCompleted ? fullBase.totalCredits : fallbackCredits;
  // Start from the CGPA the university shows when it differs from the course list
  const offsetPoints =
    hasRawCompleted &&
    fallbackCgpa > 0 &&
    Math.abs(fallbackCgpa - fullBase.totalPoints / fullBase.totalCredits) > 0.0101
      ? fallbackCgpa * fullBase.totalCredits - fullBase.totalPoints
      : 0;
  const basePoints = hasRawCompleted
    ? fullBase.totalPoints + offsetPoints
    : fallbackCgpa * fallbackCredits;
  const baseCgpa = baseCredits > 0 ? Math.round((basePoints / baseCredits) * 100) / 100 : 0;

  const simBaseCredits = hasRawCompleted ? nonOverlapBase.totalCredits : fallbackCredits;
  const simBasePoints = hasRawCompleted
    ? nonOverlapBase.totalPoints + offsetPoints
    : fallbackCgpa * fallbackCredits;

  let semCredits = 0;
  let semPoints = 0;
  for (const c of whatIfCourses) {
    if (c.credits === null || c.credits === undefined) continue;
    const cr = Math.max(0, Number(c.credits) || 0);
    if (cr <= 0) continue; // 0-credit courses contribute 0 to numerator and denominator
    const gp = KL_GRADE_POINTS[c.grade] ?? 0;
    semCredits += cr;
    semPoints += cr * gp;
  }

  const semSgpa = semCredits > 0 ? Math.round((semPoints / semCredits) * 100) / 100 : 0;
  const totalCredits = simBaseCredits + semCredits;
  const newCgpa =
    totalCredits > 0
      ? Math.round(((simBasePoints + semPoints) / totalCredits) * 100) / 100
      : baseCgpa;
  const delta = Math.round((newCgpa - baseCgpa) * 100) / 100;

  return {
    baseCgpa,
    baseCredits,
    semSgpa,
    semCredits,
    newCgpa,
    delta,
    equivalentPct: getEquivalentPercentage(newCgpa),
    classification: getDegreeClassification(newCgpa),
  };
}
