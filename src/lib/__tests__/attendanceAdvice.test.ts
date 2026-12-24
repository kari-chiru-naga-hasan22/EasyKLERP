import { describe, expect, it } from "vitest";
import { attendanceAdvice, attendanceChips } from "../attendanceAdvice";
import { calculateSubjectModeMetrics, simulateAttendance } from "../attendanceMath";
import type { AttendanceComponent } from "../types";

const part = (ltps: string, attended: number, conducted: number) =>
  ({ ltps, attended, conducted, absent: conducted - attended, tcbr: 0, fr_date: "N" }) as AttendanceComponent;
const metrics = (...parts: AttendanceComponent[]) => calculateSubjectModeMetrics(parts, "official");

describe("attendanceAdvice", () => {
  it("says so when nothing is counted yet", () => {
    expect(attendanceAdvice(metrics(part("L", 0, 0)))).toBe("No class counted yet.");
  });

  it("names a number of hours that is right and cannot be one higher", () => {
    const m = metrics(part("L", 20, 20));
    const count = Number(attendanceAdvice(m).match(/miss (\d+) lecture hours and stay at 85%/)?.[1]);
    expect(simulateAttendance(m, { L: { attend: 0, skip: count } }).percentage).toBeGreaterThanOrEqual(85);
    expect(simulateAttendance(m, { L: { attend: 0, skip: count + 1 } }).percentage).toBeLessThan(85);
  });

  it("offers each class type as an alternative", () => {
    expect(attendanceAdvice(metrics(part("L", 20, 20), part("P", 20, 20)))).toMatch(
      /^You can miss \d+ lecture hours or \d+ practical hours and stay at 85%\.$/
    );
  });

  it("says the same in the short form", () => {
    expect(attendanceChips(metrics(part("L", 0, 0)))).toEqual(["No class yet"]);
    expect(attendanceChips(metrics(part("L", 1, 1)))).toEqual(["Skip 0 (≥85%)"]);
    for (const m of [
      metrics(part("L", 20, 20), part("P", 20, 20)),
      metrics(part("L", 10, 20)),
      metrics(part("L", 16, 20)),
    ]) {
      const counts = (text: string) => text.match(/\d+(?= (?:[LTPS] |\w+ hour))/g);
      expect(counts(attendanceChips(m).join(" "))).toEqual(counts(attendanceAdvice(m)));
    }
  });

  it("aims for 75% first when the student is below it", () => {
    expect(attendanceAdvice(metrics(part("L", 10, 20)))).toMatch(/^Attend the next \d+ lecture hours to reach 75%\.$/);
    expect(attendanceAdvice(metrics(part("L", 16, 20)))).toMatch(/to reach 85%\.$/);
  });
});
