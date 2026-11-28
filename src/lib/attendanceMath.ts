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

  const currentCeil = Math.ceil((weightedAtt / weightedCon) * 100);
  if (currentCeil >= targetPct) {
    let skippable = 0;
    while (skippable < 500) {
      const nextDen = weightedCon + (skippable + 1) * componentWeight;
      if (Math.ceil((weightedAtt / nextDen) * 100) >= targetPct) {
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
    if (Math.ceil((nextNum / nextDen) * 100) >= targetPct) {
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

  const rawPercentage =
    weightedCon > 0 ? Math.round((weightedAtt / weightedCon) * 10000) / 100 : 0;
  const percentage = weightedCon > 0 ? Math.ceil((weightedAtt / weightedCon) * 100) : 0;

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
    status: getAttendanceStatus(percentage),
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

  const rawPercentage = den > 0 ? Math.round((num / den) * 10000) / 100 : 0;
  const percentage = den > 0 ? Math.ceil((num / den) * 100) : 0;
  return { rawPercentage, percentage, status: getAttendanceStatus(percentage) };
}
