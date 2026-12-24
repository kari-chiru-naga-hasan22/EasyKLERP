import { ceilPercent, hasClasses } from "./attendanceMath";
import { dataStore } from "./cache";
import type { AttendanceSubject, TcbrMode } from "./types";

const STREAK_STORAGE_KEY = "easyklerp_safe_streak_v1";

export const FLAT_CONDONATION_FEE_INR = 500;

export type CondonationFeeStatus = "none" | "saved" | "at_risk" | "detention";

export interface StudentMetricsSummary {
  /** Subjects with at least one counted class. */
  totalSubjects: number;
  notStartedCount: number;
  safeCount: number;
  borderlineSafeCount: number;
  condonationRiskCount: number;
  detainedRiskCount: number;
  condonationStatus: CondonationFeeStatus;
  condonationAmountInr: number;
  condonationHeadline: string;
  condonationSubtext: string;
  condonationSavedInr: number;
  condonationAtRiskInr: number;
  avgBufferPct: number;
  safeStreakDays: number;
  totalAttendedClasses: number;
  totalConductedClasses: number;
  overallWeightedPct: number;
}

interface StreakRecord {
  lastDate: string; // YYYY-MM-DD in IST
  streak: number;
}

function getIstDateStamp(now = new Date()): string {
  const utcMs = now.getTime() + now.getTimezoneOffset() * 60000;
  const ist = new Date(utcMs + 5.5 * 3600000);
  const y = ist.getFullYear();
  const m = String(ist.getMonth() + 1).padStart(2, "0");
  const d = String(ist.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function daysBetween(dateA: string, dateB: string): number {
  const a = Date.parse(`${dateA}T00:00:00Z`);
  const b = Date.parse(`${dateB}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return 999;
  return Math.round((b - a) / (24 * 60 * 60 * 1000));
}

export function updateAndReadSafeStreak(
  allSafe: boolean,
  totalSubjects: number,
  now = new Date(),
  scope = ""
): number {
  if (totalSubjects === 0) return 0;
  const storageKey = scope ? `${STREAK_STORAGE_KEY}:${scope}` : STREAK_STORAGE_KEY;
  const today = getIstDateStamp(now);

  try {
    const raw = dataStore().getItem(storageKey);
    const prev: StreakRecord | null = raw ? JSON.parse(raw) : null;

    if (!allSafe) {
      dataStore().setItem(storageKey, JSON.stringify({ lastDate: today, streak: 0 }));
      return 0;
    }

    if (!prev || !prev.lastDate) {
      dataStore().setItem(storageKey, JSON.stringify({ lastDate: today, streak: 1 }));
      return 1;
    }

    const diff = daysBetween(prev.lastDate, today);
    let nextStreak = prev.streak;
    if (diff === 0) {
      nextStreak = Math.max(1, prev.streak);
    } else if (diff === 1) {
      nextStreak = prev.streak + 1;
    } else if (diff > 1) {
      nextStreak = 1;
    }

    dataStore().setItem(storageKey, JSON.stringify({ lastDate: today, streak: nextStreak }));
    return nextStreak;
  } catch {
    return allSafe ? 1 : 0;
  }
}

export function computeStudentMetrics(
  subjects: AttendanceSubject[],
  tcbrMode: TcbrMode,
  options: { updateStreak?: boolean; streakScope?: string } = {}
): StudentMetricsSummary {
  // Subjects with no classes yet have no percentage, so they are neither safe nor at risk.
  const started = subjects.filter((s) => hasClasses(s.modes[tcbrMode]));
  const totalSubjects = started.length;
  const notStartedCount = subjects.length - totalSubjects;
  let safeCount = 0;
  let borderlineSafeCount = 0;
  let condonationRiskCount = 0;
  let detainedRiskCount = 0;
  let safeBufferSum = 0;
  let totalWeightedAtt = 0;
  let totalWeightedCon = 0;
  let totalAttendedClasses = 0;
  let totalConductedClasses = 0;

  for (const subj of started) {
    const m = subj.modes[tcbrMode];

    totalWeightedAtt += m.weighted_attended;
    totalWeightedCon += m.weighted_conducted;
    totalAttendedClasses += m.attended;
    totalConductedClasses += m.effective_conducted;

    if (m.percentage >= 85) {
      safeCount += 1;
      safeBufferSum += Math.max(0, m.raw_percentage - 85);
      if (m.percentage <= 88) {
        borderlineSafeCount += 1;
      }
    } else if (m.percentage >= 75) {
      condonationRiskCount += 1;
    } else {
      detainedRiskCount += 1;
    }
  }

  const allSafe = totalSubjects > 0 && safeCount === totalSubjects;
  const safeStreakDays = options.updateStreak
    ? updateAndReadSafeStreak(allSafe, totalSubjects, new Date(), options.streakScope)
    : allSafe
    ? 1
    : 0;

  const overallWeightedPct = ceilPercent(totalWeightedAtt, totalWeightedCon);

  let condonationStatus: CondonationFeeStatus = "none";
  let condonationAmountInr = 0;
  let condonationHeadline = "—";
  let condonationSubtext =
    notStartedCount > 0 ? "No classes conducted yet" : "No subjects published yet";
  let condonationSavedInr = 0;
  let condonationAtRiskInr = 0;

  if (totalSubjects > 0) {
    if (condonationRiskCount === 0 && detainedRiskCount === 0) {
      condonationStatus = "saved";
      condonationAmountInr = FLAT_CONDONATION_FEE_INR;
      condonationSavedInr = FLAT_CONDONATION_FEE_INR;
      condonationHeadline = `₹${FLAT_CONDONATION_FEE_INR} Saved`;
      condonationSubtext =
        borderlineSafeCount > 0
          ? `Flat sem fee avoided · ${borderlineSafeCount} borderline (85–88%)`
          : "Flat sem condonation fee avoided";
    } else if (condonationRiskCount >= 1) {
      condonationStatus = "at_risk";
      condonationAmountInr = FLAT_CONDONATION_FEE_INR;
      condonationAtRiskInr = FLAT_CONDONATION_FEE_INR;
      condonationHeadline = `₹${FLAT_CONDONATION_FEE_INR} At Risk`;
      condonationSubtext = `Flat sem fee · covers all ${condonationRiskCount} subject${
        condonationRiskCount === 1 ? "" : "s"
      } in 75–84%${
        detainedRiskCount > 0
          ? ` · ${detainedRiskCount} in <75% detention risk`
          : ""
      }`;
    } else {
      condonationStatus = "detention";
      condonationAmountInr = 0;
      condonationHeadline = "Detention Risk";
      condonationSubtext = `${detainedRiskCount} subject${
        detainedRiskCount === 1 ? "" : "s"
      } <75% · recover to ≥75% first`;
    }
  }

  return {
    totalSubjects,
    notStartedCount,
    safeCount,
    borderlineSafeCount,
    condonationRiskCount,
    detainedRiskCount,
    condonationStatus,
    condonationAmountInr,
    condonationHeadline,
    condonationSubtext,
    condonationSavedInr,
    condonationAtRiskInr,
    avgBufferPct: safeCount > 0 ? Math.round((safeBufferSum / safeCount) * 10) / 10 : 0,
    safeStreakDays,
    totalAttendedClasses,
    totalConductedClasses,
    overallWeightedPct,
  };
}
