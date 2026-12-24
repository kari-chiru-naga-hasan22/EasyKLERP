import { hasClasses } from "./attendanceMath";
import { classTypeName, plural } from "./text";
import type { SubjectModeMetrics } from "./types";

const hours = (count: number, type: string): string =>
  plural(count, `${classTypeName(type).toLowerCase()} hour`);

/** Joins alternatives: any one of them is enough, or allowed. */
const either = (parts: string[]): string =>
  parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} or ${parts[parts.length - 1]}`;

/** What the student has to attend to get back to the goal, or can miss without falling below it. */
function options(m: SubjectModeMetrics) {
  const goal = m.percentage < 75 ? 75 : 85;
  const attend = Object.entries(goal === 75 ? m.bunk_75 : m.bunk_85).filter(([, b]) => b.recover > 0);
  const skip = Object.entries(m.bunk_85).filter(([, b]) => b.skippable > 0);
  return { goal, attend, skip };
}

/** One sentence that says what the student can or has to do. */
export function attendanceAdvice(m: SubjectModeMetrics): string {
  if (!hasClasses(m)) return "No class counted yet.";
  const { goal, attend, skip } = options(m);
  if (attend.length > 0) {
    return `Attend the next ${either(attend.map(([type, b]) => hours(b.recover, type)))} to reach ${goal}%.`;
  }
  return skip.length > 0
    ? `You can miss ${either(skip.map(([type, b]) => hours(b.skippable, type)))} and stay at 85%.`
    : "Missing any class now takes you below 85%.";
}

/** The same in short: "Skip 5 L (≥85%)". Several entries are alternatives. */
export function attendanceChips(m: SubjectModeMetrics): string[] {
  if (!hasClasses(m)) return ["No class yet"];
  const { goal, attend, skip } = options(m);
  if (attend.length > 0) return attend.map(([type, b]) => `Attend ${b.recover} ${type} (to ${goal}%)`);
  return skip.length > 0 ? skip.map(([type, b]) => `Skip ${b.skippable} ${type} (≥85%)`) : ["Skip 0 (≥85%)"];
}
