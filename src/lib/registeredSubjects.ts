import type { AttendanceSubject, SubjectModeMetrics, TimetableSlot } from "./types";

/**
 * Adds courses that are on the timetable but not in the attendance register yet.
 * They carry the "none" status, so no page shows them as 0% or 100%.
 */
export function withTimetableSubjects(
  subjects: AttendanceSubject[],
  weekly: Record<string, TimetableSlot[]> | null | undefined
): AttendanceSubject[] {
  if (!weekly) return subjects;
  const known = new Set(subjects.map((s) => s.course_code.trim().toUpperCase()));
  const added: AttendanceSubject[] = [];
  for (const slot of Object.values(weekly).flat()) {
    const code = (slot.course_code || "").trim().toUpperCase();
    if (!code || known.has(code)) continue;
    known.add(code);
    const empty = (): SubjectModeMetrics => ({
      weighted_attended: 0,
      weighted_conducted: 0,
      effective_conducted: 0,
      attended: 0,
      absent: 0,
      tcbr: 0,
      percentage: 0,
      raw_percentage: 0,
      status: "none",
      bunk_85: {},
      bunk_75: {},
    });
    added.push({
      course_code: code,
      course_name: slot.course_name || code,
      academic_year: "",
      semester: "",
      components: [],
      modes: { official: empty(), all_tcbr: empty(), raw: empty() },
    });
  }
  return added.length > 0 ? [...subjects, ...added] : subjects;
}
