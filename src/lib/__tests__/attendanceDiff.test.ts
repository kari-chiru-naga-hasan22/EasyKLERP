import { beforeEach, describe, expect, it } from "vitest";
import {
  computeAndPersistAttendanceDiff,
  dismissAttendanceDiff,
  readActiveAttendanceDiff,
} from "../attendanceDiff";
import { calculateSubjectModeMetrics } from "../attendanceMath";
import type { AttendanceSubject } from "../types";

const store = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
  setItem: (k: string, v: string) => {
    store.set(k, String(v));
  },
  removeItem: (k: string) => {
    store.delete(k);
  },
  clear: () => store.clear(),
};

function makeSubj(code: string, ltps: string, conducted: number, attended: number): AttendanceSubject {
  const comps = [
    {
      course_code: code,
      course_name: `Subject ${code}`,
      ltps,
      weight: ltps === "P" ? 50 : 100,
      section: "S1",
      academic_year: "2026-2027",
      semester: "Odd Sem",
      fr_date: "N",
      conducted,
      attended,
      absent: conducted - attended,
      tcbr: 0,
      portal_component_pct: Math.ceil((attended / conducted) * 100),
    },
  ];
  return {
    course_code: code,
    course_name: `Subject ${code}`,
    academic_year: "2026-2027",
    semester: "Odd Sem",
    components: comps,
    modes: {
      official: calculateSubjectModeMetrics(comps, "official"),
      all_tcbr: calculateSubjectModeMetrics(comps, "all_tcbr"),
      raw: calculateSubjectModeMetrics(comps, "raw"),
    },
  };
}

describe("attendanceDiff", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("detects +1 Absent and +2 Present and preserves diff across empty reload", () => {
    const scope = "live:29:1:official";
    const initial = [makeSubj("24EC3112", "L", 24, 21), makeSubj("24SC2006", "P", 12, 10)];
    // Initial baseline snapshot -> no diff yet
    expect(computeAndPersistAttendanceDiff(scope, initial, "official")).toBeNull();

    // Update: +1 Absent on 24EC3112 (25 conducted, 21 attended => 84% from 88%), +2 Present on 24SC2006 (14 conducted, 12 attended => 86% from 84%)
    const updated = [makeSubj("24EC3112", "L", 25, 21), makeSubj("24SC2006", "P", 14, 12)];
    const diff = computeAndPersistAttendanceDiff(scope, updated, "official");
    expect(diff).not.toBeNull();
    expect(diff!.items).toHaveLength(2);
    expect(diff!.items[0].summaryText).toContain("+1 Absent");
    expect(diff!.items[0].summaryText).toContain("88% → 84%");
    expect(diff!.items[1].summaryText).toContain("+2 Present");

    // Quick reload with unchanged data must NOT overwrite the non-empty diff
    const reloaded = computeAndPersistAttendanceDiff(scope, updated, "official");
    expect(reloaded).not.toBeNull();
    expect(reloaded!.items).toHaveLength(2);

    // Dismissing hides it
    dismissAttendanceDiff(scope);
    expect(readActiveAttendanceDiff(scope)).toBeNull();
  });
});
