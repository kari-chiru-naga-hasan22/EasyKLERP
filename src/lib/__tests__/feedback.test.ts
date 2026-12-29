import { beforeEach, describe, expect, it, vi } from "vitest";
import { clearAllCache, readCache, removeCache, setActiveCacheUser, writeCache } from "../cache";
import {
  applyTopOptionPreset,
  countTotalPending,
  FEEDBACK_CACHE_KEY,
  groupFeedbackCourses,
  mergePendingWithSubmitted,
  readSubmittedFeedback,
  recordSubmittedFeedback,
  validateFeedbackAnswers,
} from "../feedback";
import type { FeedbackCourseGroup, FeedbackQuestion } from "../types";

const sampleQuestions: FeedbackQuestion[] = [
  {
    index: 0,
    name: "DynamicModel[0][ans]",
    number: 1,
    text: "Clarity of explanation?",
    required: true,
    options: [
      { value: "101:::1", label: "Excellent" },
      { value: "101:::2", label: "Good" },
    ],
  },
  {
    index: 1,
    name: "DynamicModel[1][ans]",
    number: 2,
    text: "Syllabus coverage?",
    required: true,
    options: [
      { value: "102:::1", label: "100% Matching" },
      { value: "102:::2", label: "Moderate" },
    ],
  },
];

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (k: string) => map.get(k) ?? null,
    key: (i: number) => Array.from(map.keys())[i] ?? null,
    removeItem: (k: string) => {
      map.delete(k);
    },
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
  };
}

describe("feedback helpers", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", createMemoryStorage());
    vi.stubGlobal("sessionStorage", createMemoryStorage());
    clearAllCache();
    setActiveCacheUser("2400000001");
  });

  it("groups duplicate course codes and counts total pending components", () => {
    const raw: FeedbackCourseGroup[] = [
      {
        course_code: "24ec07hf",
        course_name: "RF Analog",
        components: [{ item_id: "id1", component: "L", section: "S-51", faculty_name: "Prof A", form_token: "t1" }],
      },
      {
        course_code: "24EC07HF",
        course_name: "RF Analog",
        components: [{ item_id: "id2", component: "P", section: "S-51", faculty_name: "Prof A", form_token: "t2" }],
      },
    ];
    const grouped = groupFeedbackCourses(raw);
    expect(grouped).toHaveLength(1);
    expect(grouped[0].components).toHaveLength(2);
    expect(countTotalPending(grouped)).toBe(2);
  });

  it("validates required questions and rejects tampered values", () => {
    expect(validateFeedbackAnswers(sampleQuestions, {})).toEqual({
      valid: false,
      missingNumbers: [1, 2],
    });
    expect(
      validateFeedbackAnswers(sampleQuestions, {
        "DynamicModel[0][ans]": "101:::1",
        "DynamicModel[1][ans]": "INVALID",
      })
    ).toEqual({
      valid: false,
      missingNumbers: [2],
    });
    expect(
      validateFeedbackAnswers(sampleQuestions, {
        "DynamicModel[0][ans]": "101:::1",
        "DynamicModel[1][ans]": "102:::2",
      })
    ).toEqual({
      valid: true,
      missingNumbers: [],
    });
  });

  it("applies top-option preset without bypassing validation", () => {
    const preset = applyTopOptionPreset(sampleQuestions);
    expect(preset).toEqual({
      "DynamicModel[0][ans]": "101:::1",
      "DynamicModel[1][ans]": "102:::1",
    });
    expect(validateFeedbackAnswers(sampleQuestions, preset).valid).toBe(true);
  });

  it("invalidates feedback cache on Save and on Sign Out", () => {
    writeCache(FEEDBACK_CACHE_KEY, { courses: [], total_pending: 0 });
    expect(readCache(FEEDBACK_CACHE_KEY)).not.toBeNull();
    removeCache(FEEDBACK_CACHE_KEY);
    expect(readCache(FEEDBACK_CACHE_KEY)).toBeNull();

    writeCache(FEEDBACK_CACHE_KEY, { courses: [], total_pending: 0 });
    clearAllCache();
    setActiveCacheUser("2400000001");
    expect(readCache(FEEDBACK_CACHE_KEY)).toBeNull();
  });

  it("persists submitted items and merges them back after refresh", () => {
    recordSubmittedFeedback("2400000001", {
      item_id: "sub1",
      course_code: "24EC07HF",
      course_name: "RF Analog",
      semester: "Even Sem",
      component: "L",
      section: "S-51",
      faculty_name: "Prof A",
      submitted_at: "2026-12-29T17:00:00Z",
    });

    const pendingAfterRefresh: FeedbackCourseGroup[] = [
      {
        course_code: "24EC07HF",
        course_name: "RF Analog",
        components: [{ item_id: "pend1", component: "P", section: "S-51", faculty_name: "Prof A", form_token: "t2" }],
      },
    ];

    const merged = mergePendingWithSubmitted(pendingAfterRefresh, readSubmittedFeedback("2400000001"));
    expect(merged).toHaveLength(1);
    expect(merged[0].components).toHaveLength(2);
    expect(merged[0].components.find((c) => c.item_id === "sub1")?.submitted).toBe(true);
    expect(merged[0].components.find((c) => c.item_id === "pend1")?.submitted).toBe(false);

    // Cleared on logout
    clearAllCache();
    expect(readSubmittedFeedback("2400000001")).toEqual([]);
  });

  it("preserves server-marked submitted: true items across fresh browser / cache reset", () => {
    const serverPayload: FeedbackCourseGroup[] = [
      {
        course_code: "24CC3039",
        course_name: "IIOT",
        components: [
          { item_id: "s1", component: "S", section: "S-51", faculty_name: "Prof A", form_token: null, submitted: true },
        ],
      },
      {
        course_code: "24EC07HF",
        course_name: "RF Analog",
        components: [
          { item_id: "l1", component: "L", section: "S-51", faculty_name: "Prof B", form_token: "tok", submitted: false },
        ],
      },
    ];
    const merged = mergePendingWithSubmitted(serverPayload, []);
    expect(merged).toHaveLength(2);
    expect(merged[0].components[0].submitted).toBe(true);
    expect(merged[1].components[0].submitted).toBe(false);
  });
});
