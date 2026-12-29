import type { FeedbackCourseGroup, FeedbackQuestion } from "./types";

export const FEEDBACK_CACHE_KEY = "live:feedback_pending_v1";
export const FEEDBACK_SUBMITTED_PREFIX = "easyklerp_feedback_submitted_v1:";
export const FEEDBACK_TTL_MS = 20 * 60 * 1000; // 20 minutes

export interface SubmittedFeedbackEntry {
  item_id: string;
  course_code: string;
  course_name: string;
  semester?: string;
  component: string;
  section: string;
  faculty_name: string;
  submitted_at: string;
}

export function readSubmittedFeedback(uid: string): SubmittedFeedbackEntry[] {
  const key = uid.trim();
  if (!key) return [];
  try {
    const raw = localStorage.getItem(`${FEEDBACK_SUBMITTED_PREFIX}${key}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function recordSubmittedFeedback(uid: string, entry: SubmittedFeedbackEntry): SubmittedFeedbackEntry[] {
  const key = uid.trim();
  const existing = readSubmittedFeedback(key).filter((item) => item.item_id !== entry.item_id);
  const next = [...existing, entry];
  if (key) {
    try {
      localStorage.setItem(`${FEEDBACK_SUBMITTED_PREFIX}${key}`, JSON.stringify(next));
    } catch {
      // Storage unavailable
    }
  }
  return next;
}

export interface MergedFeedbackComponent {
  item_id: string;
  component: string;
  section: string;
  faculty_name: string;
  form_token: string;
  submitted: boolean;
  submitted_at?: string;
}

export interface MergedFeedbackCourse {
  course_code: string;
  course_name: string;
  semester?: string;
  components: MergedFeedbackComponent[];
}

/**
 * Merge live pending feedback from KL ERP with locally recorded submitted items
 * for this student so submitted components stay visible even after a page refresh.
 */
export function mergePendingWithSubmitted(
  pendingCourses: FeedbackCourseGroup[],
  submittedEntries: SubmittedFeedbackEntry[]
): MergedFeedbackCourse[] {
  const submittedById = new Map(submittedEntries.map((e) => [e.item_id, e]));
  const byCourse = new Map<string, MergedFeedbackCourse>();

  for (const course of groupFeedbackCourses(pendingCourses)) {
    const code = course.course_code;
    const target: MergedFeedbackCourse = {
      course_code: code,
      course_name: course.course_name,
      semester: course.semester,
      components: course.components.map((comp) => {
        const sub = submittedById.get(comp.item_id);
        return {
          item_id: comp.item_id,
          component: comp.component,
          section: comp.section,
          faculty_name: comp.faculty_name,
          form_token: comp.submitted ? "" : comp.form_token || "",
          submitted: Boolean(comp.submitted || sub),
          submitted_at: sub?.submitted_at,
        };
      }),
    };
    byCourse.set(code, target);
  }

  for (const sub of submittedEntries) {
    const code = (sub.course_code || "").trim().toUpperCase();
    if (!code) continue;
    let course = byCourse.get(code);
    if (!course) {
      course = {
        course_code: code,
        course_name: sub.course_name || code,
        semester: sub.semester,
        components: [],
      };
      byCourse.set(code, course);
    }
    const alreadyPresent = course.components.some((c) => c.item_id === sub.item_id);
    if (!alreadyPresent) {
      course.components.push({
        item_id: sub.item_id,
        component: sub.component,
        section: sub.section,
        faculty_name: sub.faculty_name,
        form_token: "",
        submitted: true,
        submitted_at: sub.submitted_at,
      });
    }
  }

  return Array.from(byCourse.values());
}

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
