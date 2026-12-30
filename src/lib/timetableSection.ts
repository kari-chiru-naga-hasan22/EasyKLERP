import { inferSlotLtps } from "./morningTriage";
import type { AttendanceSubject, TimetableSlot } from "./types";

/**
 * Resolve a timetable slot's section with zero extra API calls:
 * 1. `slot.section` from the timetable payload itself
 * 2. Fallback to already-loaded `attendance` subjects matched by (course_code, component)
 * 3. Fallback to already-loaded `attendance` subjects matched by course_code only
 */
export function resolveSlotSection(
  slot: TimetableSlot,
  subjects?: AttendanceSubject[] | null
): string {
  const direct = (slot.section || "").trim();
  if (direct) return direct;

  if (!subjects || subjects.length === 0) return "";
  const code = (slot.course_code || "").trim().toUpperCase();
  if (!code) return "";

  const subject = subjects.find((s) => (s.course_code || "").trim().toUpperCase() === code);
  if (!subject || !subject.components?.length) return "";

  const ltps = inferSlotLtps(slot).toUpperCase();
  const exact = subject.components.find(
    (c) => (c.ltps || "").trim().toUpperCase() === ltps && (c.section || "").trim().length > 0
  );
  if (exact?.section) return exact.section.trim();

  const anySec = subject.components.find((c) => (c.section || "").trim().length > 0);
  return anySec?.section ? anySec.section.trim() : "";
}

/** Format section + optional associative section cleanly (e.g. "S-51" or "S-51 (MA)"). */
export function formatSlotSection(section?: string, assocSection?: string): string {
  const main = (section || "").trim();
  if (!main) return "";
  const assoc = (assocSection || "").trim();
  return assoc ? `${main} (${assoc})` : main;
}
