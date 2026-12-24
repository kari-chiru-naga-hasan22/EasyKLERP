import { hasClasses } from "./attendanceMath";
import { classTypeName, plural } from "./text";
import type { SubjectModeMetrics } from "./types";

const hours = (count: number, type: string): string =>
  plural(count, `${classTypeName(type).toLowerCase()} hour`);

/** Joins alternatives: any one of them is enough, or allowed. */
const either = (parts: string[]): string =>
  parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} or ${parts[parts.length - 1]}`;

/** One sentence that says what the student can or has to do. */
export function attendanceAdvice(m: SubjectModeMetrics): string {
  if (!hasClasses(m)) return "No class counted yet.";
  const types = Object.entries(m.bunk_85);
  const target = m.percentage < 75 ? m.bunk_75 : m.bunk_85;
  const goal = m.percentage < 75 ? 75 : 85;
  const needed = Object.entries(target).filter(([, b]) => b.recover > 0);
  if (needed.length > 0) {
    return `Attend the next ${either(needed.map(([type, b]) => hours(b.recover, type)))} to reach ${goal}%.`;
  }
  const allowed = types.filter(([, b]) => b.skippable > 0);
  return allowed.length > 0
    ? `You can miss ${either(allowed.map(([type, b]) => hours(b.skippable, type)))} and stay at 85%.`
    : "Missing any class now takes you below 85%.";
}
