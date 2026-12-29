const CACHE_PREFIX = "easyklerp_cache_v5:";
export const CGPA_MARKS_PREFIX = "easyklerp_cgpa_marks_v3:";
const LEGACY_CACHE_PREFIXES = [
  "easyklerp_cache_v1:",
  "easyklerp_cache_v2:",
  "easyklerp_cache_v3:",
  "easyklerp_cache_v4:",
  // Earlier marks were not separated per student and could contain demo marks
  "easyklerp:cgpa_marks",
];
export const LAST_UID_KEY = "easyklerp_last_uid";

const KEEP_KEY = "easyklerp_keep_signed_in";
const ENDED_KEY = "easyklerp_session_ended";

/** The choice made at the last sign-in. Off means: nothing stays after the browser is closed. */
export function getKeepSignedIn(): boolean {
  try {
    return localStorage.getItem(KEEP_KEY) !== "0";
  } catch {
    return true;
  }
}

export function setKeepSignedIn(keep: boolean): void {
  try {
    localStorage.setItem(KEEP_KEY, keep ? "1" : "0");
  } catch {
    // Storage is blocked
  }
  // Nothing may stay behind in the place that is no longer used
  clearStudentKeys(keep ? "sessionStorage" : "localStorage");
}

/** The ERP ended the session: the next visit asks the server before it shows saved data. */
export function setSessionEnded(ended: boolean): void {
  try {
    if (ended) localStorage.setItem(ENDED_KEY, "1");
    else localStorage.removeItem(ENDED_KEY);
  } catch {
    // Storage is blocked
  }
}

export function canOpenWithSavedData(): boolean {
  try {
    return getKeepSignedIn() && localStorage.getItem(ENDED_KEY) !== "1";
  } catch {
    return false;
  }
}

/** Where the student's data is saved: until sign-out, or only until the browser is closed. */
export const dataStore = (): Storage => (getKeepSignedIn() ? localStorage : sessionStorage);

let _activeCacheUid = "";

export function setActiveCacheUser(uid: string): void {
  _activeCacheUid = (uid || "").trim();
}

export function getActiveCacheUser(): string {
  if (_activeCacheUid) return _activeCacheUid;
  try {
    return (dataStore().getItem(LAST_UID_KEY) || "").trim();
  } catch {
    return "";
  }
}

function scopedKey(key: string): string {
  const uid = getActiveCacheUser();
  if (!uid || key.startsWith("demo:") || key.startsWith(`${uid}:`)) {
    return `${CACHE_PREFIX}${key}`;
  }
  return `${CACHE_PREFIX}${uid}:${key}`;
}

export interface CachedRecord<T> {
  data: T;
  savedAt: string;
}

export const TTL = {
  PAST_TERM: 24 * 60 * 60 * 1000,              // 24 hours (late attendance posts and revaluation still change old terms)
  PROFILE_OR_CATALOG: 7 * 24 * 60 * 60 * 1000, // 7 days (student profile rarely changes)
  CATALOG: 24 * 60 * 60 * 1000,                // 24 hours
  COURSES: 12 * 60 * 60 * 1000,                // 12 hours (handouts & internals rarely change; manual Refresh bypasses)
  STANDARD_MODULE: 6 * 60 * 60 * 1000,         // 6 hours
  CURRENT_TERM_FAST: 20 * 60 * 1000,           // 20 minutes (attendance, timetable)
  CRT_ACTIVE_DAY: 30 * 60 * 1000,              // 30 minutes on detected CRT days
  CRT_OFF_DAY: 24 * 60 * 60 * 1000,            // 24 hours on non-CRT days
  CRT_UNREGISTERED: 7 * 24 * 60 * 60 * 1000,   // 7 days for non-CRT students
  FEEDBACK_PENDING: 20 * 60 * 1000,            // 20 minutes for pending faculty feedback
} as const;

export function getCrtCacheTtlMs(registered: boolean, isCrtToday: boolean): number {
  if (!registered) return TTL.CRT_UNREGISTERED;
  return isCrtToday ? TTL.CRT_ACTIVE_DAY : TTL.CRT_OFF_DAY;
}

export function getModuleTTL(moduleName: string, isPastTerm = false): number {
  if (isPastTerm) {
    return TTL.PAST_TERM;
  }
  switch (moduleName) {
    case "profile":
      return TTL.PROFILE_OR_CATALOG;
    case "feeCatalog":
      return TTL.CATALOG;
    case "attendance":
    case "timetable":
      return TTL.CURRENT_TERM_FAST;
    case "courses":
      return TTL.COURSES;
    case "feedback":
      return TTL.FEEDBACK_PENDING;
    case "cgpa":
    case "exams":
    case "fees":
    case "counselling":
    case "hallticket":
    case "library":
    default:
      return TTL.STANDARD_MODULE;
  }
}

export function isCacheFresh<T>(record: CachedRecord<T> | null, ttlMs: number): boolean {
  if (!record || !record.savedAt) return false;
  const age = Date.now() - new Date(record.savedAt).getTime();
  return age >= 0 && age < ttlMs;
}

export function readCache<T>(key: string): CachedRecord<T> | null {
  try {
    const raw = dataStore().getItem(scopedKey(key));
    if (!raw) return null;
    const record = JSON.parse(raw) as CachedRecord<T> | null;
    return record && record.data !== null && record.data !== undefined ? record : null;
  } catch {
    return null;
  }
}

export function writeCache<T>(key: string, data: T): CachedRecord<T> {
  const record: CachedRecord<T> = {
    data,
    savedAt: new Date().toISOString(),
  };
  try {
    dataStore().setItem(scopedKey(key), JSON.stringify(record));
  } catch {
    // Gracefully handle storage quota by purging legacy caches
    cleanLegacyCache();
    try {
      dataStore().setItem(scopedKey(key), JSON.stringify(record));
    } catch {
      // Ignore
    }
  }
  return record;
}

export function removeCache(key: string): void {
  try {
    dataStore().removeItem(scopedKey(key));
  } catch {
    // Ignore
  }
}

export function cleanLegacyCache(): void {
  try {
    const legacyKeys: string[] = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (k && LEGACY_CACHE_PREFIXES.some((p) => k.startsWith(p))) {
        legacyKeys.push(k);
      }
    }
    legacyKeys.forEach((k) => localStorage.removeItem(k));
  } catch {
    // Ignore
  }
}

export function clearAllCache(): void {
  _activeCacheUid = "";
  for (const area of ["localStorage", "sessionStorage"] as const) clearStudentKeys(area);
}

function clearStudentKeys(area: "localStorage" | "sessionStorage"): void {
  try {
    const store = globalThis[area];
    const keys: string[] = [];
    for (let i = 0; i < store.length; i += 1) {
      const k = store.key(i);
      if (
        k &&
        (k.startsWith(CACHE_PREFIX) ||
          LEGACY_CACHE_PREFIXES.some((p) => k.startsWith(p)) ||
          k.startsWith("easyklerp_att_prev_snapshot") ||
          k.startsWith("easyklerp_att_last_diff") ||
          k.startsWith("easyklerp_cgpa_marks") ||
          k.startsWith("easyklerp_safe_streak") ||
          k.startsWith("easyklerp_crt_cluster:") ||
          k.startsWith("easyklerp_feedback_submitted_v1:") ||
          k === LAST_UID_KEY)
      ) {
        keys.push(k);
      }
    }
    keys.forEach((k) => store.removeItem(k));
  } catch {
    // Ignore
  }
}

export function formatRelativeTime(isoString?: string | null): string {
  if (!isoString) return "Not synced";
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(isoString).getTime()) / 1000));
  if (diffSec < 15) return "Just now";
  if (diffSec < 60) return `${diffSec}s ago`;
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}
