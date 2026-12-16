import type { KlGrade } from "./cgpaMath";

export interface GradeScaleEntry {
  grade: KlGrade;
  label: string;
  points: number;
  minTotalPct: number;
  rangeLabel: string;
}

/**
 * Official KL University 10-point B.Tech grading scale (Single Source of Truth).
 */
export const KLU_GRADE_SCALE: readonly GradeScaleEntry[] = [
  { grade: "O", label: "O", points: 10, minTotalPct: 90, rangeLabel: "90–100%" },
  { grade: "A+", label: "A+", points: 9, minTotalPct: 80, rangeLabel: "80–89%" },
  { grade: "A", label: "A", points: 8, minTotalPct: 70, rangeLabel: "70–79%" },
  { grade: "B+", label: "B+", points: 7, minTotalPct: 60, rangeLabel: "60–69%" },
  { grade: "B", label: "B", points: 6, minTotalPct: 50, rangeLabel: "50–59%" },
  { grade: "C", label: "C", points: 5, minTotalPct: 46, rangeLabel: "46–49%" },
  { grade: "P", label: "Pass", points: 4, minTotalPct: 40, rangeLabel: "40–45%" },
  { grade: "F", label: "F", points: 0, minTotalPct: 0, rangeLabel: "<40%" },
] as const;

export const KLU_GRADE_CUTOFFS_PCT: Record<KlGrade, number> = {
  O: 90,
  "A+": 80,
  A: 70,
  "B+": 60,
  B: 50,
  C: 46,
  P: 40,
  F: 0,
  AB: 0,
  DT: 0,
};

export interface GradeCutoff {
  grade: string;
  minTotalPct: number;
}

export const KLU_PREDICTOR_CUTOFFS: GradeCutoff[] = [...KLU_GRADE_SCALE]
  .filter((e) => e.grade !== "F")
  .reverse()
  .map((e) => ({ grade: e.label, minTotalPct: e.minTotalPct }));

export function getMinInternalForGrade(
  grade: KlGrade,
  internalMax = 60,
  externalMax = 40
): number {
  const cutoff = KLU_GRADE_CUTOFFS_PCT[grade] ?? 0;
  const totalNeeded = Math.ceil((cutoff / 100) * (internalMax + externalMax));
  return Math.max(0, totalNeeded - externalMax);
}

export function getGradeFromTotalPct(totalPct: number): KlGrade {
  for (const entry of KLU_GRADE_SCALE) {
    if (totalPct >= entry.minTotalPct) return entry.grade;
  }
  return "F";
}
