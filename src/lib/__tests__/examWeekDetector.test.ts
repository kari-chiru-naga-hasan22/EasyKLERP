import { describe, expect, it } from "vitest";
import { getAcademicCalendarConfig } from "../academicCalendar";
import { detectExamWeek } from "../examWeekDetector";

describe("examWeekDetector", () => {
  it("activates Exam Mode during SEM IN-1 and End Exams and stays off during regular classwork", () => {
    const cal = getAcademicCalendarConfig("2026-2027|Odd Sem", "ug_sem_y3_y4");
    expect(cal).toBeDefined();

    // Regular classwork day
    const regular = detectExamWeek(cal, new Date("2026-08-10T06:00:00.000Z"));
    expect(regular.isExamWeek).toBe(false);
    expect(regular.status).toBe("regular");

    // Pick first exclusion window (e.g. SEM IN-1)
    if (cal.exclusions.length > 0) {
      const firstEx = cal.exclusions[0];
      const activeDuringEx = detectExamWeek(cal, new Date(`${firstEx.startDate}T06:00:00.000Z`));
      expect(activeDuringEx.isExamWeek).toBe(true);
      expect(activeDuringEx.status).toBe("active");
      expect(activeDuringEx.eventName).toBe(firstEx.name);
    }

    // End exams window
    if (cal.endExamsStart) {
      const endEx = detectExamWeek(cal, new Date(`${cal.endExamsStart}T06:00:00.000Z`));
      expect(endEx.isExamWeek).toBe(true);
      expect(endEx.status).toBe("active");
    }
  });
});
