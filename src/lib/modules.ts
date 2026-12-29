import { api } from "./api";
import { getModuleTTL, readCache, TTL } from "./cache";
import type { NavRoute } from "./types";

/** Every kind of ERP data the app loads. The dashboard is built from several of these. */
export type ModuleId = Exclude<NavRoute, "dashboard">;

export interface Term {
  yearId: string;
  semId: string;
}

export const NO_TERM: Term = { yearId: "", semId: "" };

export const sameTerm = (a: Term, b: Term): boolean =>
  a.yearId === b.yearId && a.semId === b.semId;

export const TERM_MODULES: ModuleId[] = [
  "attendance",
  "timetable",
  "courses",
  "exams",
  "hallticket",
];

export const isTermModule = (mod: ModuleId): boolean => TERM_MODULES.includes(mod);

/** Extra data a page shows next to its main data. */
export const COMPANION_MODULES: Record<NavRoute, ModuleId[]> = {
  // Home renders immediately from /api/bootstrap (which already bundles attendance + timetable + profile_summary).
  // Other tabs load strictly on demand when clicked so login never triggers a request storm.
  dashboard: [],
  attendance: ["timetable"],
  timetable: ["attendance"],
  // CGPA Planner needs registered course credits & internals from /api/courses (backed by 30d Redis credit cache).
  cgpa: ["courses"],
  courses: [],
  exams: [],
  fees: [],
  profile: [],
  counselling: [],
  hallticket: [],
  library: [],
  feedback: [],
};

// Bumped when the saved shape of a module changes
const CACHE_NAMES: Partial<Record<ModuleId, string>> = {
  exams: "exams_v3",
  courses: "courses_v4",
  cgpa: "cgpa_v2",
  hallticket: "hallticket_v2",
  library: "library_v2",
  fees: "fees_v2",
  profile: "profile_v2",
  feedback: "feedback_pending_v1",
};

export function moduleCacheKey(
  mod: ModuleId,
  demo: boolean,
  term: Term,
  regularity = "Regular"
): string {
  const base = `${demo ? "demo" : "live"}:${CACHE_NAMES[mod] || mod}`;
  if (!isTermModule(mod)) return base;
  return `${base}:${term.yearId}:${term.semId}:${mod === "hallticket" ? regularity : ""}`;
}

export function fetchModuleData(
  mod: ModuleId,
  demo: boolean,
  { yearId, semId }: Term,
  regularity: string,
  refresh: boolean
): Promise<unknown> {
  switch (mod) {
    case "attendance":
      return api.attendance(demo, yearId, semId, refresh);
    case "timetable":
      return api.timetable(demo, yearId, semId, refresh);
    case "courses":
      return api.courses(demo, yearId, semId, refresh);
    case "exams":
      return api.exams(demo, yearId, semId, refresh);
    case "hallticket":
      return api.hallticket(demo, yearId, semId, regularity, refresh);
    case "fees":
      return api.fees(demo, refresh);
    case "profile":
      return api.profile(demo, refresh);
    case "cgpa":
      return api.cgpa(demo, refresh);
    case "counselling":
      return api.counselling(demo, refresh);
    case "library":
      return api.library(demo, refresh);
    case "feedback":
      return api.feedbackPending(demo, refresh);
  }
}

/** True when the ERP answered without any rows, which usually changes soon. */
function hasNoRows(mod: ModuleId, data: any): boolean {
  switch (mod) {
    case "attendance":
      return !data?.subjects?.length;
    case "timetable":
      return !Object.values(data?.weekly || {}).some((s) => Array.isArray(s) && s.length > 0);
    case "courses":
      return !data?.courses?.length;
    case "exams":
      return !data?.end_results?.length;
    case "hallticket":
      return !data?.published;
    default:
      return false;
  }
}

/** How long saved data counts as fresh. Terms other than the current one change rarely. */
export function moduleTtl(mod: ModuleId, cacheKey: string, isOtherTerm: boolean): number {
  const ttl = getModuleTTL(mod, false);
  if (!isTermModule(mod)) return ttl;
  const saved = readCache<any>(cacheKey);
  if (saved && hasNoRows(mod, saved.data)) return TTL.CURRENT_TERM_FAST;
  return isOtherTerm ? getModuleTTL(mod, true) : ttl;
}

/** Answers with a part missing are shown but not saved, so the next visit tries again. */
export function isCompleteAnswer(data: any): boolean {
  if (data?.partial) return false;
  return true;
}
