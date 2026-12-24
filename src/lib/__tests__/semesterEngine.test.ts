import { describe, expect, it } from "vitest";
import { deriveDynamicSemesterBoundaries, generateRecurringHolidays } from "../semesterEngine";
import { computeEmpiricalWorkingFactor, forecastSemesterAttendance } from "../semesterForecast";
import type { AttendanceSubject, TimetableSlot } from "../types";

describe("semesterEngine (zero-maintenance future years & forecast)", () => {
  it("derives boundaries and recurring holidays dynamically for 2027-2028 and 2028-2029", () => {
    const b27 = deriveDynamicSemesterBoundaries({
      yearLabel: "2027-2028",
      semLabel: "Odd Sem",
      todayIso: "2027-09-01",
    });
    expect(b27.academicYear).toBe("2027-2028");
    expect(b27.semesterStartDate).toBe("2027-07-15");
    expect(b27.teachingWeeks).toBe(16);
    expect(b27.phase).toBe("classes");

    const b28 = deriveDynamicSemesterBoundaries({
      yearLabel: "2028-2029",
      semLabel: "Even Sem",
      endSemExamDate: "2029-04-20",
      todayIso: "2029-04-18",
    });
    expect(b28.lastWorkingDay).toBe("2029-04-17");
    expect(b28.phase).toBe("exam_week");
    expect(b28.source).toBe("handout");

    const hols = generateRecurringHolidays(2027, 2028);
    const dates = hols.map((h) => h.date);
    expect(dates).toEqual([
      "2027-08-15",
      "2027-10-02",
      "2027-12-25",
      "2028-01-01",
      "2028-01-26",
    ]);
  });

  it("clamps empirical working factor to [0.78, 0.98] and estimates remaining L/T/P/S classes", () => {
    const weekly: Record<string, TimetableSlot[]> = {
      MON: [
        { slot: 1, slot_label: "09:00", course_code: "24EC3112", course_name: "DTSP", ltps: "L", room: "C101", raw: "" } as any,
        { slot: 2, slot_label: "10:00", course_code: "24EC3112", course_name: "DTSP", ltps: "P", room: "C101", raw: "" } as any,
      ],
      WED: [
        { slot: 1, slot_label: "09:00", course_code: "24EC3112", course_name: "DTSP", ltps: "L", room: "C101", raw: "" } as any,
      ],
    };
    const subjects: AttendanceSubject[] = [
      {
        course_code: "24EC3112",
        course_name: "DTSP",
        academic_year: "2027-2028",
        semester: "Odd Sem",
        components: [
          { course_code: "24EC3112", course_name: "DTSP", ltps: "L", weight: 100, section: "S1", academic_year: "2027-2028", semester: "Odd Sem", attended: 17, conducted: 20, absent: 3, tcbr: 0, fr_date: "N", portal_component_pct: 85, register_url: "" },
          { course_code: "24EC3112", course_name: "DTSP", ltps: "P", weight: 50, section: "S1", academic_year: "2027-2028", semester: "Odd Sem", attended: 9, conducted: 10, absent: 1, tcbr: 0, fr_date: "N", portal_component_pct: 90, register_url: "" },
        ],
        modes: {} as any,
      },
    ];

    const factor = computeEmpiricalWorkingFactor({
      subjects,
      weeklyTimetable: weekly,
      semesterStartDate: "2027-07-15",
      todayIso: "2027-09-30", // ~11 weeks elapsed; 30/33 = 0.91
    });
    expect(factor).toBeGreaterThanOrEqual(0.78);
    expect(factor).toBeLessThanOrEqual(0.98);

    const boundaries = deriveDynamicSemesterBoundaries({
      yearLabel: "2027-2028",
      semLabel: "Odd Sem",
      todayIso: "2027-09-30",
    });
    const fc = forecastSemesterAttendance({
      subjects,
      weeklyTimetable: weekly,
      boundaries,
      rules: { holidays: generateRecurringHolidays(2027, 2028), exclusions: [] },
      todayIso: "2027-09-30",
    });
    expect(fc.estimatedRemainingWorkingDays).toBeGreaterThan(0);
    expect(fc.subjects[0].estimatedRemainingPeriods.L).toBeGreaterThan(0);
    expect(fc.subjects[0].maxPossibleFinalPct).toBeGreaterThanOrEqual(85);
    expect(fc.subjects[0].maxSafeBunks85).toBeGreaterThanOrEqual(0);
  });
});
