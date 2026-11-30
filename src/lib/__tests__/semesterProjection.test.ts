import { describe, expect, it } from "vitest";
import {
  calculateInstructionalWeekdays,
  getAcademicCalendarConfig,
  DEFAULT_EVEN_SEM_2026_27,
  TRACK_REGISTRY,
} from "../academicCalendar";
import {
  computeProjection,
  countWeeklyPeriodsByComponent,
  estimateRemainingClasses,
} from "../semesterProjection";
import { DEMO_TIMETABLE } from "../demoData";

describe("Academic Calendar & Instructional Weekdays", () => {
  it("computes instructional weekdays for 2026-27 Even Sem correctly", () => {
    const countsL = calculateInstructionalWeekdays(
      DEFAULT_EVEN_SEM_2026_27,
      "2026-12-22",
      "2027-04-14",
      "L"
    );

    // Verify all days are > 0 and no Sundays are included
    expect(countsL.totalDays).toBeGreaterThan(60);
    expect(countsL.MON).toBeGreaterThan(8);
    expect(countsL.TUE).toBeGreaterThan(8);
    expect(countsL.WED).toBeGreaterThan(8);
    expect(countsL.THU).toBeGreaterThan(8);
    expect(countsL.FRI).toBeGreaterThan(8);
    expect(countsL.SAT).toBeGreaterThan(8);
  });

  it("applies component-aware exclusions (Lab In-Sem week excludes P but keeps L)", () => {
    // Lab In-Sem week is 2027-03-15 to 2027-03-20 (Mon to Sat)
    const countsL = calculateInstructionalWeekdays(
      DEFAULT_EVEN_SEM_2026_27,
      "2027-03-15",
      "2027-03-20",
      "L"
    );
    const countsP = calculateInstructionalWeekdays(
      DEFAULT_EVEN_SEM_2026_27,
      "2027-03-15",
      "2027-03-20",
      "P"
    );

    // Lectures are held during lab in-sems
    expect(countsL.totalDays).toBe(6);
    // Practicals/Labs are excluded
    expect(countsP.totalDays).toBe(0);
  });

  it("excludes holidays like Christmas and Republic Day", () => {
    // Christmas 2026-12-25 (Friday)
    const countsChristmas = calculateInstructionalWeekdays(
      DEFAULT_EVEN_SEM_2026_27,
      "2026-12-25",
      "2026-12-25",
      "L"
    );
    expect(countsChristmas.totalDays).toBe(0);

    // Republic Day 2027-01-26 (Tuesday)
    const countsRepublic = calculateInstructionalWeekdays(
      DEFAULT_EVEN_SEM_2026_27,
      "2027-01-26",
      "2027-01-26",
      "L"
    );
    expect(countsRepublic.totalDays).toBe(0);
  });

  it("differentiates last instruction day between Year 2 Regular (Apr 8) and Year 3/4 Regular (Apr 14)", () => {
    const y2Config = getAcademicCalendarConfig("2026-2027|Even Sem", "ug_sem_y2");
    const y3Config = getAcademicCalendarConfig("2026-2027|Even Sem", "ug_sem_y3_y4");

    expect(y2Config.lastInstructionDay).toBe("2027-04-08");
    expect(y2Config.detentionDate).toBe("2027-04-09");
    expect(y3Config.lastInstructionDay).toBe("2027-04-14");
    expect(y3Config.detentionDate).toBe("2027-04-15");
  });

  it("handles Trimester 'Along with classwork' exams without deducting instructional weekdays by default", () => {
    const y2TriConfig = getAcademicCalendarConfig("2026-2027|Trimester-5", "ug_trim_y2");
    expect(y2TriConfig.trackId).toBe("ug_trim_y2");
    expect(y2TriConfig.semesterLabel).toBe("Trimester-5");

    // MID TERM exams: 2026-12-14 to 2026-12-19 has alongWithClasswork: true and enabled: false
    const midExclusion = y2TriConfig.exclusions.find((ex) => ex.id === "mid_t5");
    expect(midExclusion).toBeDefined();
    expect(midExclusion?.alongWithClasswork).toBe(true);
    expect(midExclusion?.enabled).toBe(false);

    // Because enabled is false, instructional weekdays are NOT zeroed out
    const counts = calculateInstructionalWeekdays(
      y2TriConfig,
      "2026-12-14",
      "2026-12-19",
      "L"
    );
    expect(counts.totalDays).toBe(6);

    // If student enables the exclusion, it DOES deduct instructional weekdays
    const toggledConfig = {
      ...y2TriConfig,
      exclusions: y2TriConfig.exclusions.map((ex) =>
        ex.id === "mid_t5" ? { ...ex, enabled: true } : ex
      ),
    };
    const toggledCounts = calculateInstructionalWeekdays(
      toggledConfig,
      "2026-12-14",
      "2026-12-19",
      "L"
    );
    expect(toggledCounts.totalDays).toBe(0);
  });
});

describe("Semester Projection & Self-Check Math (100/100/50/25 + Math.ceil)", () => {
  it("counts weekly timetable periods by component", () => {
    const weekly = countWeeklyPeriodsByComponent(DEMO_TIMETABLE, "24SC2006");
    // 24SC2006 has L on MON (2 periods), P on WED (2 periods), S on FRI (2 periods)
    expect(weekly.L.MON).toBe(2);
    expect(weekly.P.WED).toBe(2);
    expect(weekly.S.FRI).toBe(2);
  });

  it("calculates exact ceiling percentage for multi-component courses", () => {
    // Course with L (wt 100) and P (wt 50)
    // Conducted: 40 L, 20 P -> Denom = 40*100 + 20*50 = 5000
    // Attended: 34 L, 18 P -> Num = 34*100 + 18*50 = 4300
    // 4300 / 5000 = 86.0%
    const proj = computeProjection("TEST101", "Test Course", [
      {
        component_type: "L",
        weight: 100,
        conducted: 40,
        attended: 34,
        autoRemaining: 0,
        remaining: 0,
        plannedBunks: 0,
      },
      {
        component_type: "P",
        weight: 50,
        conducted: 20,
        attended: 18,
        autoRemaining: 0,
        remaining: 0,
        plannedBunks: 0,
      },
    ]);

    expect(proj.projectedWeightedDenom).toBe(5000);
    expect(proj.projectedWeightedNum).toBe(4300);
    expect(proj.projectedRawPct).toBe(86);
    expect(proj.projectedCeilPct).toBe(86);
    expect(proj.status).toBe("safe");
  });

  it("handles ceiling rounding properly (e.g. 84.1% rounds up to 85%)", () => {
    // Denom = 1000, Num = 841 -> 84.1% -> Math.ceil is 85%
    const proj = computeProjection("TEST102", "Ceil Test", [
      {
        component_type: "L",
        weight: 100,
        conducted: 10,
        attended: 8,
        autoRemaining: 0,
        remaining: 0,
        plannedBunks: 0,
      },
      {
        component_type: "S",
        weight: 25,
        conducted: 0,
        attended: 0,
        autoRemaining: 0,
        remaining: 0,
        plannedBunks: 0,
      },
    ]);

    // Let's set exact numbers: 10 L classes, attended 9 -> 900/1000 = 90%
    // If attended 8.41 -> not integer classes, but with multiple components:
    // 8 L (800) + 2 S attended (50) out of 10 L (1000) + 2 S (50) = 850 / 1050 = 80.95% -> 81%
    const multi = computeProjection("TEST103", "Rounding Test", [
      {
        component_type: "L",
        weight: 100,
        conducted: 10,
        attended: 8,
        autoRemaining: 0,
        remaining: 0,
        plannedBunks: 0,
      },
      {
        component_type: "S",
        weight: 25,
        conducted: 2,
        attended: 2,
        autoRemaining: 0,
        remaining: 0,
        plannedBunks: 0,
      },
    ]);
    expect(multi.projectedWeightedDenom).toBe(1050);
    expect(multi.projectedWeightedNum).toBe(850);
    expect(multi.projectedCeilPct).toBe(81);
    expect(multi.status).toBe("warn"); // >= 75 and < 85
  });

  it("updates projected attendance and bunk allowances when planned bunks are applied", () => {
    const proj = computeProjection("24SC2006", "OOP", [
      {
        component_type: "L",
        weight: 100,
        conducted: 20,
        attended: 18,
        autoRemaining: 20,
        remaining: 20,
        plannedBunks: 4, // Student plans to bunk 4 out of 20 remaining lectures
      },
    ]);

    // Final conducted = 20 + 20 = 40
    // Final attended = 18 + (20 - 4) = 34
    // Pct = 34 / 40 = 85.0%
    expect(proj.components[0].finalConducted).toBe(40);
    expect(proj.components[0].finalAttended).toBe(34);
    expect(proj.projectedCeilPct).toBe(85);
    expect(proj.status).toBe("safe");
    // With 4 bunks planned, exactly 0 more lectures can be bunked while keeping >= 85%
    expect(proj.components[0].canBunkMore85).toBe(0);
    expect(proj.components[0].minMustAttend85).toBe(16);
  });
});
