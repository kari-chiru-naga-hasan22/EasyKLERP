import { describe, expect, it } from "vitest";
import { formatSlotSection, resolveSlotSection } from "../timetableSection";
import type { AttendanceSubject, TimetableSlot } from "../types";

const makeSlot = (overrides: Partial<TimetableSlot> = {}): TimetableSlot => ({
  period_start: 1,
  period_end: 1,
  start_time: "07:10",
  end_time: "08:00",
  course_code: "24EC3112",
  label: "24EC3112-L",
  room: "R204",
  ltps: "L",
  ...overrides,
});

const subjects: AttendanceSubject[] = [
  {
    course_code: "24EC3112",
    course_name: "DTSP",
    academic_year: "2026-2027",
    semester: "Even Sem",
    components: [
      {
        course_code: "24EC3112",
        course_name: "DTSP",
        ltps: "L",
        weight: 100,
        section: "S-51",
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
        course_code: "24EC3112",
        course_name: "DTSP",
        ltps: "P",
        weight: 50,
        section: "S-52",
        academic_year: "2026-2027",
        semester: "Even Sem",
        fr_date: "N",
        conducted: 6,
        attended: 6,
        absent: 0,
        tcbr: 0,
        portal_component_pct: 100,
      },
    ],
    modes: {} as AttendanceSubject["modes"],
  },
];

describe("timetableSection", () => {
  it("prefers slot.section directly when present", () => {
    expect(resolveSlotSection(makeSlot({ section: "S-59" }), subjects)).toBe("S-59");
  });

  it("falls back to attendance (course_code, ltps) then course_code", () => {
    expect(resolveSlotSection(makeSlot({ ltps: "P", section: "" }), subjects)).toBe("S-52");
    expect(resolveSlotSection(makeSlot({ ltps: "T", section: undefined }), subjects)).toBe("S-51");
  });

  it("handles missing subjects or section cleanly without throwing", () => {
    expect(resolveSlotSection(makeSlot({ course_code: "UNKNOWN" }), subjects)).toBe("");
    expect(resolveSlotSection(makeSlot(), [])).toBe("");
    expect(resolveSlotSection(makeSlot(), null)).toBe("");
  });

  it("formats main + associative section cleanly", () => {
    expect(formatSlotSection("S-51", "MA")).toBe("S-51 (MA)");
    expect(formatSlotSection("S-51", "")).toBe("S-51");
    expect(formatSlotSection("", "MA")).toBe("");
  });
});
