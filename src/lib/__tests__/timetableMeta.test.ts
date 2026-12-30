import { describe, expect, it } from "vitest";
import { resolveTimetableMeta } from "../timetableMeta";
import type { AttendanceSubject, TimetableSlot } from "../types";

const makeSlot = (overrides: Partial<TimetableSlot> = {}): TimetableSlot => ({
  period_start: 1,
  period_end: 1,
  start_time: "07:10",
  end_time: "08:00",
  course_code: "24EC07HF",
  label: "24EC07HF",
  room: "R204",
  ltps: "L",
  ...overrides,
});

const subjects: AttendanceSubject[] = [
  {
    course_code: "24EC07HF",
    course_name: "RF Analog",
    academic_year: "2026-2027",
    semester: "Even Sem",
    components: [
      {
        course_code: "24EC07HF",
        course_name: "RF Analog",
        ltps: "L",
        weight: 100,
        section: "S-51-MA",
        main_section: "S-51",
        assoc_section: "MA",
        faculty_name: "Dr. Lecture",
        academic_year: "2026-2027",
        semester: "Even Sem",
        fr_date: "N",
        conducted: 10,
        attended: 9,
        absent: 1,
        tcbr: 0,
        portal_component_pct: 90,
      },
      {
        course_code: "24EC07HF",
        course_name: "RF Analog",
        ltps: "P",
        weight: 50,
        section: "S-51-C",
        main_section: "S-51",
        assoc_section: "C",
        faculty_name: "Dr. Lab",
        academic_year: "2026-2027",
        semester: "Even Sem",
        fr_date: "N",
        conducted: 6,
        attended: 6,
        absent: 0,
        tcbr: 0,
        portal_component_pct: 100,
      },
      {
        course_code: "24EC07HF",
        course_name: "RF Analog",
        ltps: "S",
        weight: 25,
        section: "S-50-B",
        main_section: "S-50",
        assoc_section: "B",
        faculty_name: "Dr. Skill",
        academic_year: "2026-2027",
        semester: "Even Sem",
        fr_date: "N",
        conducted: 4,
        attended: 4,
        absent: 0,
        tcbr: 0,
        portal_component_pct: 100,
      },
    ],
    modes: {} as AttendanceSubject["modes"],
  },
];

describe("resolveTimetableMeta", () => {
  it("shows full batch for P/S (S-51-C, S-50-B) and compact S-51 for L/T with MA", () => {
    const lMeta = resolveTimetableMeta(makeSlot({ ltps: "L" }), subjects);
    expect(lMeta.fullSection).toBe("S-51-MA");
    expect(lMeta.displaySection).toBe("S-51");
    expect(lMeta.facultyName).toBe("Dr. Lecture");

    const pMeta = resolveTimetableMeta(makeSlot({ ltps: "P" }), subjects);
    expect(pMeta.fullSection).toBe("S-51-C");
    expect(pMeta.displaySection).toBe("S-51-C");
    expect(pMeta.facultyName).toBe("Dr. Lab");

    const sMeta = resolveTimetableMeta(makeSlot({ ltps: "S" }), subjects);
    expect(sMeta.fullSection).toBe("S-50-B");
    expect(sMeta.displaySection).toBe("S-50-B");
    expect(sMeta.facultyName).toBe("Dr. Skill");
  });

  it("handles older cached timetable slots and missing attendance cleanly", () => {
    const fallback = resolveTimetableMeta(makeSlot({ section: "S-52", assoc_section: "B", ltps: "P" }), []);
    expect(fallback.displaySection).toBe("S-52-B");
    expect(fallback.facultyName).toBe("");

    const empty = resolveTimetableMeta(makeSlot({ course_code: "UNKNOWN" }), null);
    expect(empty.displaySection).toBe("");
    expect(empty.facultyName).toBe("");
  });
});
