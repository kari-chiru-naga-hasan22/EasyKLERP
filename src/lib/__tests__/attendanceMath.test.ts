import { describe, expect, it } from "vitest";
import {
  calculateBunkAndRecovery,
  calculateSubjectModeMetrics,
  simulateAttendance,
} from "../attendanceMath";
import type { AttendanceComponent } from "../types";

function comp(
  ltps: string,
  conducted: number,
  attended: number,
  absent: number,
  tcbr: number,
  fr_date: "Y" | "N"
): AttendanceComponent {
  return {
    course_code: "TEST",
    course_name: "Test Course",
    ltps,
    weight: ltps === "L" || ltps === "T" ? 100 : ltps === "P" ? 50 : 25,
    section: "S-1",
    academic_year: "2026-2027",
    semester: "Odd Sem",
    fr_date,
    conducted,
    attended,
    absent,
    tcbr,
    portal_component_pct: 0,
  };
}

describe("KL University L-T-P-S + TCBR attendance math", () => {
  it("matches official, all_tcbr, and raw modes for OOP (24SC2006)", () => {
    const rows = [
      comp("L", 38, 29, 2, 7, "Y"),
      comp("P", 28, 22, 0, 6, "N"),
      comp("S", 20, 14, 2, 4, "N"),
    ];
    expect(calculateSubjectModeMetrics(rows, "official").percentage).toBe(87);
    expect(calculateSubjectModeMetrics(rows, "all_tcbr").percentage).toBe(95);
    expect(calculateSubjectModeMetrics(rows, "raw").percentage).toBe(77);
  });

  it("matches Visual Programming (24CS03EF) official 85% and all_tcbr 91%", () => {
    const rows = [
      comp("L", 39, 28, 2, 9, "Y"),
      comp("P", 28, 18, 4, 6, "N"),
    ];
    expect(calculateSubjectModeMetrics(rows, "official").percentage).toBe(85);
    expect(calculateSubjectModeMetrics(rows, "all_tcbr").percentage).toBe(91);
  });

  it("calculates exact skippable & recovery counts under ceiling rule", () => {
    const res = calculateBunkAndRecovery(2800, 2800, 100, 85);
    expect(res).toEqual({ skippable: 5, recover: 0 });
  });

  it("simulates attending and skipping classes accurately", () => {
    const base = calculateSubjectModeMetrics([comp("S", 30, 20, 10, 0, "N")], "official");
    expect(base.percentage).toBe(67);
    const projected = simulateAttendance(base, { S: { attend: 10, skip: 0 } });
    expect(projected.percentage).toBe(75);
  });

  it("handles 100% attendance (10/10) cleanly and drops projection when skipping 1, 2, 3+ classes", () => {
    const base = calculateSubjectModeMetrics([comp("L", 10, 10, 0, 0, "N")], "official");
    expect(base.percentage).toBe(100);
    expect(base.status).toBe("safe");
    expect(base.bunk_85.L).toEqual({ skippable: 1, recover: 0 });
    expect(base.bunk_75.L).toEqual({ skippable: 3, recover: 0 });

    expect(simulateAttendance(base, { L: { attend: 0, skip: 1 } }).percentage).toBe(91);
    expect(simulateAttendance(base, { L: { attend: 0, skip: 2 } })).toMatchObject({
      percentage: 84,
      status: "warn",
    });
    expect(simulateAttendance(base, { L: { attend: 0, skip: 4 } })).toMatchObject({
      percentage: 72,
      status: "danger",
    });
  });

  it("handles 88% safe, 80% condonation, 68% detention, and 0/0 conducted states", () => {
    const cond = calculateSubjectModeMetrics([comp("L", 25, 20, 5, 0, "N")], "official");
    expect(cond.percentage).toBe(80);
    expect(cond.bunk_85.L.recover).toBeGreaterThan(0);
    expect(cond.bunk_75.L.skippable).toBeGreaterThan(0);

    const det = calculateSubjectModeMetrics([comp("L", 25, 17, 8, 0, "N")], "official");
    expect(det.percentage).toBe(68);
    expect(det.bunk_85.L.recover).toBeGreaterThan(det.bunk_75.L.recover);

    const zero = calculateSubjectModeMetrics([comp("L", 0, 0, 0, 0, "N")], "official");
    expect(zero.weighted_conducted).toBe(0);
    expect(zero.bunk_85.L).toEqual({ skippable: 0, recover: 0 });
    expect(simulateAttendance(zero, { L: { attend: 1, skip: 0 } }).percentage).toBe(100);
    expect(simulateAttendance(zero, { L: { attend: 0, skip: 1 } }).percentage).toBe(0);
  });
});
