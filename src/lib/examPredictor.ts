export interface GradeCutoff {
  grade: string;
  minTotalPct: number;
}

export const DEFAULT_GRADE_CUTOFFS: GradeCutoff[] = [
  { grade: "Pass", minTotalPct: 40 },
  { grade: "C", minTotalPct: 50 },
  { grade: "B", minTotalPct: 60 },
  { grade: "B+", minTotalPct: 70 },
  { grade: "A", minTotalPct: 80 },
  { grade: "A+", minTotalPct: 85 },
  { grade: "O", minTotalPct: 90 },
];

export interface PredictorRow {
  grade: string;
  minTotalPct: number;
  requiredExternal: number;
  externalMax: number;
  requiredExtPct: number;
  status: "secured" | "reachable" | "unreachable";
  difficulty: "Secured" | "Easy" | "Moderate" | "Tough" | "Impossible";
}

export function predictExternalMarks(params: {
  internalScored: number;
  internalMax: number;
  externalMax: number;
  minExternalPassPct?: number;
  cutoffs?: GradeCutoff[];
}): {
  minExternalPassMarks: number;
  rows: PredictorRow[];
} {
  const internalScored = Math.max(0, params.internalScored || 0);
  const internalMax = Math.max(1, params.internalMax || 60);
  const externalMax = Math.max(1, params.externalMax || 40);
  const minExtPct = params.minExternalPassPct ?? 40;
  const cutoffs = params.cutoffs || DEFAULT_GRADE_CUTOFFS;

  const totalMax = internalMax + externalMax;
  const minExternalPassMarks = Math.ceil((minExtPct / 100) * externalMax);

  const rows: PredictorRow[] = cutoffs.map((c) => {
    const targetTotalMarks = Math.ceil((c.minTotalPct / 100) * totalMax);
    const neededForTotal = Math.max(0, targetTotalMarks - internalScored);
    const requiredExternal = Math.max(minExternalPassMarks, neededForTotal);
    const requiredExtPct = Math.round((requiredExternal / externalMax) * 100);

    if (requiredExternal > externalMax) {
      return {
        grade: c.grade,
        minTotalPct: c.minTotalPct,
        requiredExternal,
        externalMax,
        requiredExtPct,
        status: "unreachable",
        difficulty: "Impossible",
      };
    }

    if (neededForTotal <= minExternalPassMarks) {
      return {
        grade: c.grade,
        minTotalPct: c.minTotalPct,
        requiredExternal: minExternalPassMarks,
        externalMax,
        requiredExtPct: Math.round((minExternalPassMarks / externalMax) * 100),
        status: "secured",
        difficulty: "Secured",
      };
    }

    let difficulty: PredictorRow["difficulty"] = "Easy";
    if (requiredExtPct >= 80) difficulty = "Tough";
    else if (requiredExtPct >= 55) difficulty = "Moderate";

    return {
      grade: c.grade,
      minTotalPct: c.minTotalPct,
      requiredExternal,
      externalMax,
      requiredExtPct,
      status: "reachable",
      difficulty,
    };
  });

  return { minExternalPassMarks, rows };
}
