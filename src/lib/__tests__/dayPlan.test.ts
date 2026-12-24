import { describe, expect, it } from "vitest";
import type { AcademicCalendarConfig } from "../academicCalendar";
import { describeDay, findNextClassDay } from "../dayPlan";
import type { TimetableSlot } from "../types";

const calendar: AcademicCalendarConfig = {
  termKey: "2026-2027|Even Sem",
  trackId: "ug_sem_y3_y4",
  trackLabel: "",
  shortLabel: "",
  classworkStart: "2026-12-22",
  lastInstructionDay: "2027-04-14",
  endExamsStart: "2027-04-19",
  endExamsEnd: "2027-05-01",
  holidays: [
    { id: "xmas", name: "Christmas", date: "2026-12-25", enabled: true },
    { id: "off", name: "Switched off", date: "2026-12-28", enabled: false },
  ],
  exclusions: [
    { id: "in1", name: "SEM IN-1", startDate: "2027-02-08", endDate: "2027-02-13", enabled: true, appliesTo: "all" },
    { id: "lab", name: "Lab exams", startDate: "2027-03-15", endDate: "2027-03-20", enabled: true, appliesTo: "p_only" },
    { id: "fest", name: "Fest", startDate: "2027-03-01", endDate: "2027-03-02", enabled: true, appliesTo: "all", alongWithClasswork: true },
  ],
};
const slot = { period_start: 3, period_end: 3, course_code: "24CS1", label: "24CS1" } as TimetableSlot;

describe("describeDay", () => {
  it.each([
    ["2026-12-24", "class", ""],
    ["2026-12-25", "holiday", "Christmas"],
    ["2026-12-27", "sunday", ""],
    ["2026-12-28", "class", ""],
    ["2027-02-10", "exam", "SEM IN-1"],
    ["2027-03-01", "class", ""],
    ["2027-03-16", "class", ""],
    ["2027-04-15", "after", ""],
    ["2027-04-20", "exam", "End-semester exams"],
    ["2027-05-10", "after", ""],
    ["2026-12-21", "before", ""],
  ])("%s is a %s day", (iso, kind, name) => {
    expect(describeDay(calendar, iso)).toMatchObject({ kind, name });
  });

  it("trusts counted classes over a start date in the future", () => {
    expect(describeDay(calendar, "2026-12-21", { classesCounted: true }).kind).toBe("class");
  });

  it("treats every weekday as a class day without a calendar", () => {
    expect(describeDay(null, "2026-12-25").kind).toBe("class");
    expect(describeDay(null, "2026-12-27").kind).toBe("sunday");
  });
});

describe("findNextClassDay", () => {
  it("jumps over holidays, Sundays and days without classes", () => {
    const next = findNextClassDay(calendar, { MON: [slot], THU: [slot], FRI: [slot] }, "2026-12-24");
    expect(next?.day).toMatchObject({ iso: "2026-12-28", dayKey: "MON" });
    expect(next?.daysAway).toBe(4);
    expect(next?.skipped.map((d) => d.kind)).toEqual(["holiday", "class", "sunday"]);
  });

  it("finds nothing once the term is over or without a timetable", () => {
    expect(findNextClassDay(calendar, { MON: [slot] }, "2027-04-14")).toBeNull();
    expect(findNextClassDay(calendar, null, "2026-12-24")).toBeNull();
  });
});
