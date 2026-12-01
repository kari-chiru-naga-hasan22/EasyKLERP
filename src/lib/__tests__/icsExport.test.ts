import { describe, expect, it } from "vitest";
import { DEFAULT_EVEN_SEM_2026_27 } from "../academicCalendar";
import { DEMO_TIMETABLE } from "../demoData";
import { generateTimetableIcs } from "../icsExport";

describe("RFC 5545 .ics Timetable Export", () => {
  it("generates valid VCALENDAR with TZID=Asia/Kolkata, RRULE, EXDATE, VALARM, and END:VCALENDAR", () => {
    const ics = generateTimetableIcs(DEMO_TIMETABLE, DEFAULT_EVEN_SEM_2026_27);

    expect(ics).toContain("BEGIN:VCALENDAR");
    expect(ics).toContain("X-WR-TIMEZONE:Asia/Kolkata");
    expect(ics).toContain("BEGIN:VEVENT");
    expect(ics).toContain("DTSTART;TZID=Asia/Kolkata:");
    expect(ics).toContain("RRULE:FREQ=WEEKLY;UNTIL=20270414T235959Z");
    expect(ics).toContain("EXDATE;TZID=Asia/Kolkata:");
    expect(ics).toContain("BEGIN:VALARM");
    expect(ics).toContain("TRIGGER:-PT10M");
    expect(ics).toContain("END:VALARM");
    expect(ics).toContain("END:VEVENT");
    expect(ics).toContain("END:VCALENDAR");
  });
});
