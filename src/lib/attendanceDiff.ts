import { effectiveConductedForMode, hasClasses } from "./attendanceMath";
import { dataStore } from "./cache";
import type { AttendanceSubject, TcbrMode } from "./types";

const SNAPSHOT_STORAGE_KEY = "easyklerp_att_prev_snapshot_v1";
const DIFF_STORAGE_KEY = "easyklerp_att_last_diff_v1";
const DIFF_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

export interface ComponentSnapshot {
  course_code: string;
  ltps: string;
  attended: number;
  conducted: number;
  absent: number;
  subject_pct: number;
}

export interface AttendanceSnapshotRecord {
  savedAt: string;
  components: Record<string, ComponentSnapshot>;
}

export interface AttendanceDiffItem {
  key: string; // `${course_code}:${ltps}`
  course_code: string;
  course_name: string;
  ltps: string;
  deltaAttended: number;
  deltaConducted: number;
  deltaAbsent: number;
  prevPct: number;
  newPct: number;
  deltaPct: number;
  summaryText: string;
  sentiment: "positive" | "negative" | "neutral";
}

export interface AttendanceDiffRecord {
  detectedAt: string;
  dismissed?: boolean;
  items: AttendanceDiffItem[];
}

export function buildSnapshotMap(
  subjects: AttendanceSubject[],
  tcbrMode: TcbrMode
): Record<string, ComponentSnapshot> {
  const map: Record<string, ComponentSnapshot> = {};
  for (const subj of subjects) {
    const subjPct = subj.modes[tcbrMode]?.percentage ?? 0;
    for (const comp of subj.components) {
      const effCon = effectiveConductedForMode(
        comp.conducted,
        comp.tcbr,
        comp.fr_date,
        tcbrMode
      );
      const key = `${subj.course_code.trim().toUpperCase()}:${comp.ltps.trim().toUpperCase()}`;
      map[key] = {
        course_code: subj.course_code,
        ltps: comp.ltps,
        attended: comp.attended,
        conducted: effCon,
        absent: comp.absent,
        subject_pct: subjPct,
      };
    }
  }
  return map;
}

export function diffSnapshots(
  prevMap: Record<string, ComponentSnapshot>,
  subjects: AttendanceSubject[],
  tcbrMode: TcbrMode
): AttendanceDiffItem[] {
  const items: AttendanceDiffItem[] = [];

  for (const subj of subjects) {
    if (!hasClasses(subj.modes[tcbrMode])) continue;
    const newPct = subj.modes[tcbrMode].percentage;
    const subjectPrefix = `${subj.course_code.trim().toUpperCase()}:`;
    for (const comp of subj.components) {
      const compKey = `${subj.course_code.trim().toUpperCase()}:${comp.ltps.trim().toUpperCase()}`;
      const prev = prevMap[compKey];
      if (!prev) continue;

      const effCon = effectiveConductedForMode(
        comp.conducted,
        comp.tcbr,
        comp.fr_date,
        tcbrMode
      );
      const deltaAttended = comp.attended - prev.attended;
      const deltaConducted = effCon - prev.conducted;
      const deltaAbsent = comp.absent - prev.absent;

      if (deltaAttended === 0 && deltaConducted === 0 && deltaAbsent === 0) {
        continue;
      }

      const prevPct = prev.subject_pct;
      // First class of the subject: there was no percentage to compare with before
      const hadPct = Object.entries(prevMap).some(
        ([key, snap]) => key.startsWith(subjectPrefix) && snap.conducted > 0
      );
      const deltaPct = hadPct ? newPct - prevPct : 0;

      let changeLabel = "";
      let sentiment: "positive" | "negative" | "neutral" = "neutral";

      if (deltaAbsent > 0 && deltaAttended === 0) {
        changeLabel = `+${deltaAbsent} Absent`;
        sentiment = "negative";
      } else if (deltaAttended > 0 && deltaAbsent <= 0) {
        changeLabel = `+${deltaAttended} Present`;
        sentiment = "positive";
      } else if (deltaAttended > 0 && deltaAbsent > 0) {
        changeLabel = `+${deltaAttended} Present, +${deltaAbsent} Absent`;
        sentiment = deltaPct >= 0 ? "positive" : "negative";
      } else if (deltaConducted !== 0) {
        changeLabel = `${deltaConducted > 0 ? "+" : ""}${deltaConducted} Conducted`;
        sentiment = deltaPct >= 0 ? "positive" : "negative";
      } else {
        changeLabel = `${deltaAttended > 0 ? "+" : ""}${deltaAttended} Attended`;
        sentiment = deltaAttended > 0 ? "positive" : "negative";
      }

      const pctPart =
        hadPct && prevPct !== newPct ? `${prevPct}% → ${newPct}%` : `${newPct}%`;

      items.push({
        key: compKey,
        course_code: subj.course_code,
        course_name: subj.course_name,
        ltps: comp.ltps,
        deltaAttended,
        deltaConducted,
        deltaAbsent,
        prevPct,
        newPct,
        deltaPct,
        summaryText: `${subj.course_code} (${comp.ltps}) · ${changeLabel} · ${pctPart}`,
        sentiment,
      });
    }
  }

  return items;
}

function readJsonMap<T>(storageKey: string): Record<string, T> {
  try {
    const raw = dataStore().getItem(storageKey);
    if (!raw) return {};
    return JSON.parse(raw) as Record<string, T>;
  } catch {
    return {};
  }
}

function writeJsonMap<T>(storageKey: string, map: Record<string, T>): void {
  try {
    dataStore().setItem(storageKey, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

export function getDiffScopeKey(
  scope: string,
  yearId: string,
  semId: string,
  tcbrMode: TcbrMode
): string {
  return `${scope}:${yearId}:${semId}:${tcbrMode}`;
}

export function readActiveAttendanceDiff(scopeKey: string): AttendanceDiffRecord | null {
  const allDiffs = readJsonMap<AttendanceDiffRecord>(DIFF_STORAGE_KEY);
  const record = allDiffs[scopeKey];
  if (!record || record.dismissed || !record.items?.length) return null;
  const age = Date.now() - new Date(record.detectedAt).getTime();
  if (Number.isNaN(age) || age > DIFF_TTL_MS) return null;
  return record;
}

export function dismissAttendanceDiff(scopeKey: string): void {
  const allDiffs = readJsonMap<AttendanceDiffRecord>(DIFF_STORAGE_KEY);
  if (allDiffs[scopeKey]) {
    allDiffs[scopeKey] = { ...allDiffs[scopeKey], dismissed: true };
    writeJsonMap(DIFF_STORAGE_KEY, allDiffs);
  }
}

export function computeAndPersistAttendanceDiff(
  scopeKey: string,
  subjects: AttendanceSubject[],
  tcbrMode: TcbrMode
): AttendanceDiffRecord | null {
  if (!subjects || subjects.length === 0) {
    return readActiveAttendanceDiff(scopeKey);
  }

  const allSnapshots = readJsonMap<AttendanceSnapshotRecord>(SNAPSHOT_STORAGE_KEY);
  const prevSnapshot = allSnapshots[scopeKey];
  const currentMap = buildSnapshotMap(subjects, tcbrMode);

  let activeDiff = readActiveAttendanceDiff(scopeKey);

  if (prevSnapshot?.components) {
    const newItems = diffSnapshots(prevSnapshot.components, subjects, tcbrMode);
    if (newItems.length > 0) {
      activeDiff = {
        detectedAt: new Date().toISOString(),
        dismissed: false,
        items: newItems,
      };
      const allDiffs = readJsonMap<AttendanceDiffRecord>(DIFF_STORAGE_KEY);
      allDiffs[scopeKey] = activeDiff;
      writeJsonMap(DIFF_STORAGE_KEY, allDiffs);
    }
  }

  // Always update latest snapshot
  allSnapshots[scopeKey] = {
    savedAt: new Date().toISOString(),
    components: currentMap,
  };
  writeJsonMap(SNAPSHOT_STORAGE_KEY, allSnapshots);

  return activeDiff;
}

export function getDemoSampleDiff(): AttendanceDiffRecord {
  return {
    detectedAt: new Date().toISOString(),
    dismissed: false,
    items: [
      {
        key: "24EC3112:L",
        course_code: "24EC3112",
        course_name: "Wireless Sensor Networks",
        ltps: "L",
        deltaAttended: 0,
        deltaConducted: 1,
        deltaAbsent: 1,
        prevPct: 88,
        newPct: 86,
        deltaPct: -2,
        summaryText: "24EC3112 (L) · +1 Absent · 88% → 86%",
        sentiment: "negative",
      },
      {
        key: "24SC2006:P",
        course_code: "24SC2006",
        course_name: "Object Oriented Programming",
        ltps: "P",
        deltaAttended: 2,
        deltaConducted: 2,
        deltaAbsent: 0,
        prevPct: 83,
        newPct: 85,
        deltaPct: 2,
        summaryText: "24SC2006 (P) · +2 Present · 83% → 85%",
        sentiment: "positive",
      },
    ],
  };
}
