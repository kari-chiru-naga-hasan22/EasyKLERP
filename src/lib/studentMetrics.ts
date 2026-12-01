import { getIstDateParts } from "./periodTimings";
import type { AttendanceSubject, TcbrMode } from "./types";

const STREAK_STORAGE_KEY = "easyklerp_safe_streak_v1";

export interface StudentMetricsSummary {
  totalSubjects: number;
  safeCount: number;
  borderlineSafeCount: number;
  condonationRiskCount: number;
  detainedRiskCount: number;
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
  now = new Date()
): number {
  if (totalSubjects === 0) return 0;
  // Touch getIstDateParts to keep timezone handling consistent
  getIstDateParts(now);
  const today = getIstDateStamp(now);

  try {
    const raw = localStorage.getItem(STREAK_STORAGE_KEY);
    const prev: StreakRecord | null = raw ? JSON.parse(raw) : null;

    if (!allSafe) {
      localStorage.setItem(STREAK_STORAGE_KEY, JSON.stringify({ lastDate: today, streak: 0 }));
      return 0;
    }

    if (!prev || !prev.lastDate) {
      localStorage.setItem(STREAK_STORAGE_KEY, JSON.stringify({ lastDate: today, streak: 1 }));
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

    localStorage.setItem(STREAK_STORAGE_KEY, JSON.stringify({ lastDate: today, streak: nextStreak }));
    return nextStreak;
  } catch {
    return allSafe ? 1 : 0;
  }
}

export function computeStudentMetrics(
  subjects: AttendanceSubject[],
  tcbrMode: TcbrMode,
  options: { updateStreak?: boolean } = {}
): StudentMetricsSummary {
  const totalSubjects = subjects.length;
  let safeCount = 0;
  let borderlineSafeCount = 0;
  let condonationRiskCount = 0;
  let detainedRiskCount = 0;
  let safeBufferSum = 0;
  let totalWeightedAtt = 0;
  let totalWeightedCon = 0;
  let totalAttendedClasses = 0;
  let totalConductedClasses = 0;

  for (const subj of subjects) {
    const m = subj.modes[tcbrMode];
    if (!m) continue;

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
    ? updateAndReadSafeStreak(allSafe, totalSubjects)
    : allSafe
    ? Math.max(1, updateAndReadSafeStreak(true, totalSubjects))
    : 0;

  const overallWeightedPct =
    totalWeightedCon > 0
      ? Math.ceil((totalWeightedAtt / totalWeightedCon) * 100)
      : 0;

  return {
    totalSubjects,
    safeCount,
    borderlineSafeCount,
    condonationRiskCount,
    detainedRiskCount,
    condonationSavedInr: safeCount * 500,
    condonationAtRiskInr: condonationRiskCount * 500,
    avgBufferPct: safeCount > 0 ? Math.round((safeBufferSum / safeCount) * 10) / 10 : 0,
    safeStreakDays,
    totalAttendedClasses,
    totalConductedClasses,
    overallWeightedPct,
  };
}
