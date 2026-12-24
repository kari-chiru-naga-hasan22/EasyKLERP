import type {
  AttendanceComponent,
  AttendanceStatus,
  BunkRecovery,
  SubjectModeMetrics,
  TcbrMode,
} from "./types";

export const LTPS_WEIGHTS: Record<string, number> = {
  L: 100,
  T: 100,
  P: 50,
  S: 25,
};

export function getComponentWeight(ltps: string): number {
  const key = (ltps || "L").trim().toUpperCase().slice(0, 1);
  return LTPS_WEIGHTS[key] ?? 100;
}

export function effectiveConductedForMode(
  conducted: number,
  tcbr: number,
  frDate: string,
  mode: TcbrMode
): number {
  const fr = (frDate || "N").trim().toUpperCase();
  let eff = conducted;
  if (mode === "official") {
    eff = conducted - (fr === "Y" ? tcbr : 0);
  } else if (mode === "all_tcbr") {
    eff = conducted - tcbr;
  }
  return Math.max(0, eff);
}

/**
 * KL rounds attendance up to the next whole percent. Multiplying before dividing keeps
 * the sum exact: (11 / 20) * 100 is 55.00000000000001 in floating point, which would
 * round up to 56 instead of 55.
 */
export function ceilPercent(num: number, den: number): number {
  if (!(den > 0) || !(num > 0)) return 0;
  const pct = Number(((num * 100) / den).toFixed(9));
  return Math.min(100, Math.ceil(pct));
}

/** Unrounded percentage to 2 decimals, never above 100. */
export function rawPercent(num: number, den: number): number {
  if (!(den > 0) || !(num > 0)) return 0;
  return Math.min(100, Math.round((num * 10000) / den) / 100);
}

/**
 * How many more classes of weight `weight` can be missed, out of a fixed final total `den`,
 * while the rounded-up percentage still reaches `targetPct`. Never more than `limit`.
 */
export function maxSkippable(
  num: number,
  den: number,
  weight: number,
  targetPct: number,
  limit: number
): number {
  if (!(den > 0) || !(weight > 0) || limit <= 0) return 0;
  // ceil(100 * n / den) >= target  <=>  100 * n > (target - 1) * den
  const spare = (100 * num - (targetPct - 1) * den) / (100 * weight);
  return Math.max(0, Math.min(limit, Math.ceil(Number(spare.toFixed(9))) - 1));
}

/** True once at least one class counts towards the percentage. */
export function hasClasses(metrics?: { weighted_conducted: number } | null): boolean {
  return Boolean(metrics && metrics.weighted_conducted > 0);
}

export function getAttendanceStatus(pct: number): AttendanceStatus {
  if (pct >= 85) return "safe";
  if (pct >= 75) return "warn";
  return "danger";
}

export function calculateBunkAndRecovery(
  weightedAtt: number,
  weightedCon: number,
  componentWeight: number,
  targetPct = 85
): BunkRecovery {
  if (weightedCon <= 0 || componentWeight <= 0) {
    return { skippable: 0, recover: 0 };
  }

  if (ceilPercent(weightedAtt, weightedCon) >= targetPct) {
    let skippable = 0;
    while (skippable < 500) {
      const nextDen = weightedCon + (skippable + 1) * componentWeight;
      if (ceilPercent(weightedAtt, nextDen) >= targetPct) {
        skippable += 1;
      } else {
        break;
      }
    }
    return { skippable, recover: 0 };
  }

  let recover = 0;
  while (recover < 500) {
    recover += 1;
    const nextNum = weightedAtt + recover * componentWeight;
    const nextDen = weightedCon + recover * componentWeight;
    if (ceilPercent(nextNum, nextDen) >= targetPct) {
      break;
    }
  }
  return { skippable: 0, recover };
}

export function calculateSubjectModeMetrics(
  components: AttendanceComponent[],
  mode: TcbrMode
): SubjectModeMetrics {
  let weightedAtt = 0;
  let weightedCon = 0;
  let totalEffCon = 0;
  let totalAtt = 0;
  let totalAbs = 0;
  let totalTcbr = 0;
  const types: string[] = [];

  for (const comp of components) {
    const w = getComponentWeight(comp.ltps);
    const effCon = effectiveConductedForMode(comp.conducted, comp.tcbr, comp.fr_date, mode);
    weightedAtt += comp.attended * w;
    weightedCon += effCon * w;
    totalEffCon += effCon;
    totalAtt += comp.attended;
    totalAbs += comp.absent;
    totalTcbr += comp.tcbr;
    if (!types.includes(comp.ltps)) {
      types.push(comp.ltps);
    }
  }

  const rawPercentage = rawPercent(weightedAtt, weightedCon);
  const percentage = ceilPercent(weightedAtt, weightedCon);

  const bunk85: Record<string, BunkRecovery> = {};
  const bunk75: Record<string, BunkRecovery> = {};
  for (const t of types) {
    const w = getComponentWeight(t);
    bunk85[t] = calculateBunkAndRecovery(weightedAtt, weightedCon, w, 85);
    bunk75[t] = calculateBunkAndRecovery(weightedAtt, weightedCon, w, 75);
  }

  return {
    weighted_attended: weightedAtt,
    weighted_conducted: weightedCon,
    effective_conducted: totalEffCon,
    attended: totalAtt,
    absent: totalAbs,
    tcbr: totalTcbr,
    raw_percentage: rawPercentage,
    percentage,
    status: weightedCon > 0 ? getAttendanceStatus(percentage) : "none",
    bunk_85: bunk85,
    bunk_75: bunk75,
  };
}

export function simulateAttendance(
  baseMetrics: SubjectModeMetrics,
  deltas: Record<string, { attend: number; skip: number }>
): { rawPercentage: number; percentage: number; status: AttendanceStatus } {
  let num = baseMetrics.weighted_attended;
  let den = baseMetrics.weighted_conducted;

  for (const [ltps, delta] of Object.entries(deltas)) {
    const w = getComponentWeight(ltps);
    const attend = Math.max(0, delta.attend || 0);
    const skip = Math.max(0, delta.skip || 0);
    num += attend * w;
    den += (attend + skip) * w;
  }

  const percentage = ceilPercent(num, den);
  return {
    rawPercentage: rawPercent(num, den),
    percentage,
    status: den > 0 ? getAttendanceStatus(percentage) : "none",
  };
}
