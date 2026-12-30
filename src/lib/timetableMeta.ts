import { inferSlotLtps } from "./morningTriage";
import type { AttendanceSubject, TimetableSlot } from "./types";

export interface TimetableSlotMeta {
  /** Full normalized section string (e.g. "S-51-C", "S-50-MA", "S-51"). */
  fullSection: string;
  /** Main section number (e.g. "S-51"). */
  mainSection: string;
  /** Associative batch/suffix (e.g. "A", "B", "C", "MA", or ""). */
  batch: string;
  /** Compact display label: "S-51-C" for P/S batches, "S-51" for L/T with MA. */
  displaySection: string;
  /** Mapped faculty name (from Redis-hydrated attendance or slot fallback). */
  facultyName: string;
}

function splitSection(raw: string): { full: string; main: string; batch: string } {
  const cleaned = (raw || "").trim().toUpperCase().replace(/\s+/g, " ");
  if (!cleaned) return { full: "", main: "", batch: "" };

  const m = /^S\s*[-–]?\s*(\d{1,3}[A-Z]?)(?:\s*[-–/\s]\s*\(?\s*([A-Z0-9]{1,4})\s*\)?)?$/.exec(cleaned);
  if (m) {
    const main = `S-${m[1]}`;
    const batch = (m[2] || "").trim().toUpperCase();
    return { full: batch ? `${main}-${batch}` : main, main, batch };
  }
  return { full: cleaned, main: cleaned, batch: "" };
}

/**
 * Zero-API-call metadata resolver joining a timetable slot against already-loaded
 * Attendance Register rows by `(course_code, component)` first, then `course_code`.
 */
export function resolveTimetableMeta(
  slot: TimetableSlot,
  subjects?: AttendanceSubject[] | null
): TimetableSlotMeta {
  const ltps = inferSlotLtps(slot).toUpperCase();
  const code = (slot.course_code || "").trim().toUpperCase();

  let rawSection = "";
  let mainSection = "";
  let batch = "";
  let facultyName = (slot.faculty_name || "").trim();

  // 1. Primary source: Attendance Register row matched by (course_code, component)
  const subject =
    code && subjects?.length
      ? subjects.find((s) => (s.course_code || "").trim().toUpperCase() === code)
      : undefined;

  if (subject?.components?.length) {
    const exact = subject.components.find(
      (c) => (c.ltps || "").trim().toUpperCase() === ltps && (c.section || "").trim().length > 0
    );
    const chosen = exact || subject.components.find((c) => (c.section || "").trim().length > 0);
    if (chosen) {
      const parsed = splitSection(chosen.section || "");
      rawSection = parsed.full;
      mainSection = (chosen.main_section || parsed.main || "").trim().toUpperCase();
      batch = (chosen.assoc_section || parsed.batch || "").trim().toUpperCase();
      if (!facultyName && chosen.faculty_name) {
        facultyName = chosen.faculty_name.trim();
      }
    }
  }

  // 2. Fallback to timetable slot's own section/assoc_section
  if (!rawSection && slot.section) {
    const parsed = splitSection(slot.section);
    rawSection = parsed.full;
    mainSection = parsed.main;
    batch = (slot.assoc_section || parsed.batch || "").trim().toUpperCase();
    if (batch && mainSection && !rawSection.endsWith(`-${batch}`)) {
      rawSection = `${mainSection}-${batch}`;
    }
  }

  // Format: P/S with batch A/B/C show full "S-51-C"; L/T with redundant "MA" show compact "S-51"
  const isPracticalOrSkill = ltps === "P" || ltps === "S";
  let displaySection = "";
  if (mainSection) {
    if (isPracticalOrSkill && batch && batch !== "MA") {
      displaySection = `${mainSection}-${batch}`;
    } else if (batch && batch !== "MA") {
      displaySection = `${mainSection}-${batch}`;
    } else {
      displaySection = mainSection;
    }
  } else {
    displaySection = rawSection;
  }

  return {
    fullSection: rawSection,
    mainSection,
    batch,
    displaySection,
    facultyName,
  };
}
