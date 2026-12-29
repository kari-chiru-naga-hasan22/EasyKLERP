import type { FeedbackCourseGroup, FeedbackQuestion } from "./types";

export const FEEDBACK_CACHE_KEY = "live:feedback_pending_v1";
export const FEEDBACK_TTL_MS = 20 * 60 * 1000; // 20 minutes

export function countTotalPending(courses: FeedbackCourseGroup[]): number {
  return courses.reduce((sum, c) => sum + c.components.length, 0);
}

/**
 * Group flat feedback rows by course code (preserving order) in case a caller
 * passes raw items, or merge duplicate course entries cleanly.
 */
export function groupFeedbackCourses(courses: FeedbackCourseGroup[]): FeedbackCourseGroup[] {
  const byCode = new Map<string, FeedbackCourseGroup>();
  for (const course of courses) {
    const code = (course.course_code || "").trim().toUpperCase();
    if (!code) continue;
    const existing = byCode.get(code);
    if (!existing) {
      byCode.set(code, {
        ...course,
        course_code: code,
        components: [...course.components],
      });
    } else {
      existing.components.push(...course.components);
    }
  }
  return Array.from(byCode.values());
}

/**
 * Check whether every required question has a non-empty valid option selected.
 */
export function validateFeedbackAnswers(
  questions: FeedbackQuestion[],
  answers: Record<string, string>
): { valid: boolean; missingNumbers: number[] } {
  const missingNumbers: number[] = [];
  for (const q of questions) {
    if (!q.required) continue;
    const chosen = (answers[q.name] || "").trim();
    const isValidOption = chosen.length > 0 && q.options.some((opt) => opt.value === chosen);
    if (!isValidOption) {
      missingNumbers.push(q.number);
    }
  }
  return { valid: missingNumbers.length === 0, missingNumbers };
}

/**
 * Visually select the first (top-rated) option for every question.
 * The student still reviews and manually clicks Save.
 */
export function applyTopOptionPreset(questions: FeedbackQuestion[]): Record<string, string> {
  const next: Record<string, string> = {};
  for (const q of questions) {
    if (q.options.length > 0) {
      next[q.name] = q.options[0].value;
    }
  }
  return next;
}
