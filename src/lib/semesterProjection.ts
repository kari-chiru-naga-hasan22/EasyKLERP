/**
 * Full-Semester Projection & Self-Check Planner Engine for EasyKLERP.
 * Combines Timetable schedule + Academic Calendar instructional weekdays
 * with interactive user-editable inputs and KL University's exact
 * L=100, T=100, P=50, S=25 ceiling math.
 */

import {
  AcademicCalendarConfig,
  calculateInstructionalWeekdays,
  getAcademicCalendarConfig,
} from "./academicCalendar";
import { getComponentWeight, LTPS_WEIGHTS } from "./attendanceMath";
import type {
  AttendanceComponent,
  AttendanceSubject,
  TcbrMode,
  TimetableResponse,
  TimetableSlot,
} from "./types";

export interface ComponentProjectionState {
  component_type: "L" | "T" | "P" | "S" | string;
  weight: number;
  conducted: number;
  attended: number;
  autoRemaining: number;
  remaining: number;
  plannedBunks: number;
  isConductedOverridden?: boolean;
  isAttendedOverridden?: boolean;
  isRemainingOverridden?: boolean;
}

export interface ComputedComponentProjection extends ComponentProjectionState {
  finalConducted: number;
  finalAttended: number;
  canBunkMore85: number;
  minMustAttend85: number;
  canBunkMore75: number;
  minMustAttend75: number;
}

export interface SubjectProjectionResult {
  course_code: string;
  course_name: string;
  components: ComputedComponentProjection[];
  projectedWeightedNum: number;
  projectedWeightedDenom: number;
  projectedCeilPct: number;
  projectedRawPct: number;
  status: "safe" | "warn" | "danger";
  is85Reachable: boolean;
  is75Reachable: boolean;
  bunkBudget85Points: number;
  bunkBudget75Points: number;
  tradeoffSummary85: string;
  tradeoffSummary75: string;
  totalRemainingClasses: number;
  totalPlannedBunks: number;
  hasAnyOverrides: boolean;
}

export interface SubjectProjectionOverrides {
  components?: Record<
    string,
    {
      conducted?: number;
      attended?: number;
      remaining?: number;
      plannedBunks?: number;
    }
  >;
}

const OVERRIDES_STORAGE_PREFIX = "easyklerp_proj_overrides_v1:";

export function getSubjectOverrides(
  termKey: string,
  courseCode: string
): SubjectProjectionOverrides {
  try {
    const raw = localStorage.getItem(`${OVERRIDES_STORAGE_PREFIX}${termKey}:${courseCode}`);
    if (raw) return JSON.parse(raw);
  } catch {
    // Ignore
  }
  return {};
}

export function saveSubjectOverrides(
  termKey: string,
  courseCode: string,
  overrides: SubjectProjectionOverrides
): void {
  try {
    localStorage.setItem(
      `${OVERRIDES_STORAGE_PREFIX}${termKey}:${courseCode}`,
      JSON.stringify(overrides)
    );
  } catch {
    // Ignore
  }
}

export function clearSubjectOverrides(termKey: string, courseCode: string): void {
  try {
    localStorage.removeItem(`${OVERRIDES_STORAGE_PREFIX}${termKey}:${courseCode}`);
  } catch {
    // Ignore
  }
}

/**
 * Scan timetable weekly grid to count how many periods are scheduled
 * per weekday for each component of a course.
 */
export function countWeeklyPeriodsByComponent(
  timetable: TimetableResponse | null,
  courseCode: string
): Record<string, Record<string, number>> {
  const result: Record<string, Record<string, number>> = {
    L: { MON: 0, TUE: 0, WED: 0, THU: 0, FRI: 0, SAT: 0 },
    T: { MON: 0, TUE: 0, WED: 0, THU: 0, FRI: 0, SAT: 0 },
    P: { MON: 0, TUE: 0, WED: 0, THU: 0, FRI: 0, SAT: 0 },
    S: { MON: 0, TUE: 0, WED: 0, THU: 0, FRI: 0, SAT: 0 },
  };

  if (!timetable?.weekly) return result;

  const targetCode = courseCode.trim().toUpperCase();

  for (const [day, slots] of Object.entries(timetable.weekly)) {
    if (!Array.isArray(slots)) continue;
    const dayKey = day.toUpperCase().slice(0, 3);
    for (const slot of slots) {
      const slotCode = (slot.course_code || "").trim().toUpperCase();
      if (slotCode !== targetCode) continue;

      let cType = "L";
      if (slot.ltps) {
        cType = slot.ltps.trim().toUpperCase().slice(0, 1);
      } else if (slot.label) {
        const u = slot.label.toUpperCase();
        if (u.includes("-P") || u.includes("(P)") || u.includes("LAB")) cType = "P";
        else if (u.includes("-T") || u.includes("(T)") || u.includes("TUT")) cType = "T";
        else if (u.includes("-S") || u.includes("(S)") || u.includes("SKILL")) cType = "S";
      }

      if (!result[cType]) {
        result[cType] = { MON: 0, TUE: 0, WED: 0, THU: 0, FRI: 0, SAT: 0 };
      }

      const periods = slot.periods || (slot.period_end - slot.period_start + 1) || 1;
      result[cType][dayKey] = (result[cType][dayKey] || 0) + periods;
    }
  }

  return result;
}

/**
 * Auto-estimate remaining periods for each component of a course
 * by multiplying weekly timetable periods by instructional weekday counts.
 */
export function estimateRemainingClasses(
  timetable: TimetableResponse | null,
  courseCode: string,
  calendarConfig: AcademicCalendarConfig,
  referenceDateStr?: string
): Record<string, number> {
  const weeklyMap = countWeeklyPeriodsByComponent(timetable, courseCode);
  const remaining: Record<string, number> = { L: 0, T: 0, P: 0, S: 0 };

  const today = referenceDateStr
    ? new Date(referenceDateStr + "T00:00:00")
    : new Date();
  today.setHours(0, 0, 0, 0);

  const semStart = new Date(calendarConfig.classworkStart + "T00:00:00");
  const lastDay = new Date(calendarConfig.lastInstructionDay + "T00:00:00");

  // Determine start date for remaining classes:
  // If today is before commencement, count from commencement.
  // If today is during instruction, start from tomorrow to avoid double-counting conducted classes today.
  let startDate: Date;
  if (today < semStart) {
    startDate = semStart;
  } else {
    startDate = new Date(today);
    startDate.setDate(startDate.getDate() + 1);
  }

  if (startDate > lastDay) {
    return remaining;
  }

  const startStr = `${startDate.getFullYear()}-${String(startDate.getMonth() + 1).padStart(2, "0")}-${String(startDate.getDate()).padStart(2, "0")}`;
  const endStr = calendarConfig.lastInstructionDay;

  for (const cType of ["L", "T", "P", "S"] as const) {
    const counts = calculateInstructionalWeekdays(calendarConfig, startStr, endStr, cType);
    const dayPeriods = weeklyMap[cType] || { MON: 0, TUE: 0, WED: 0, THU: 0, FRI: 0, SAT: 0 };

    let total = 0;
    total += (dayPeriods.MON || 0) * counts.MON;
    total += (dayPeriods.TUE || 0) * counts.TUE;
    total += (dayPeriods.WED || 0) * counts.WED;
    total += (dayPeriods.THU || 0) * counts.THU;
    total += (dayPeriods.FRI || 0) * counts.FRI;
    total += (dayPeriods.SAT || 0) * counts.SAT;

    remaining[cType] = total;
  }

  return remaining;
}

/**
 * Given a set of component states, calculate the full end-of-semester projected attendance,
 * ceiling percentage, safe/warn/danger status, and 85%/75% bunk budgets.
 */
export function computeProjection(
  courseCode: string,
  courseName: string,
  components: ComponentProjectionState[]
): SubjectProjectionResult {
  let projectedWeightedNum = 0;
  let projectedWeightedDenom = 0;
  let totalRemainingClasses = 0;
  let totalPlannedBunks = 0;
  let hasAnyOverrides = false;

  const baseCalculated = components.map((comp) => {
    const finalConducted = comp.conducted + comp.remaining;
    const finalAttended = comp.attended + Math.max(0, comp.remaining - comp.plannedBunks);

    projectedWeightedNum += finalAttended * comp.weight;
    projectedWeightedDenom += finalConducted * comp.weight;
    totalRemainingClasses += comp.remaining;
    totalPlannedBunks += comp.plannedBunks;

    if (
      comp.isConductedOverridden ||
      comp.isAttendedOverridden ||
      comp.isRemainingOverridden ||
      comp.plannedBunks > 0
    ) {
      hasAnyOverrides = true;
    }

    return {
      ...comp,
      finalConducted,
      finalAttended,
    };
  });

  const projectedRawPct =
    projectedWeightedDenom > 0
      ? (projectedWeightedNum / projectedWeightedDenom) * 100
      : 100;
  const projectedCeilPct = Math.ceil(projectedRawPct);

  let status: "safe" | "warn" | "danger" = "safe";
  if (projectedCeilPct >= 85) status = "safe";
  else if (projectedCeilPct >= 75) status = "warn";
  else status = "danger";

  // Calculate maximum additional skippable classes for each component while staying >= Target %
  function computeCompBudget(targetPct: number) {
    return baseCalculated.map((c) => {
      // Unbunked classes available to be bunked
      const unbunkedRemaining = Math.max(0, c.remaining - c.plannedBunks);
      let canBunkMore = 0;

      // Check if currently >= targetPct
      if (Math.ceil((projectedWeightedNum / Math.max(1, projectedWeightedDenom)) * 100) >= targetPct) {
        for (let k = 1; k <= unbunkedRemaining; k++) {
          const testNum = projectedWeightedNum - k * c.weight;
          if (Math.ceil((testNum / projectedWeightedDenom) * 100) >= targetPct) {
            canBunkMore = k;
          } else {
            break;
          }
        }
      }

      // Min must attend in remaining classes to hit targetPct
      let minMustAttend = 0;
      if (canBunkMore > 0) {
        minMustAttend = Math.max(0, c.remaining - (c.plannedBunks + canBunkMore));
      } else {
        // Need to attend more (possibly recover some planned bunks or attend all remaining)
        let found = false;
        for (let a = 0; a <= c.remaining; a++) {
          // If we attend 'a' remaining classes, attended is c.attended + a
          const testNum = projectedWeightedNum - (c.finalAttended * c.weight) + ((c.attended + a) * c.weight);
          if (Math.ceil((testNum / projectedWeightedDenom) * 100) >= targetPct) {
            minMustAttend = a;
            found = true;
            break;
          }
        }
        if (!found) {
          minMustAttend = c.remaining; // Even attending 100% is below target
        }
      }

      return { canBunkMore, minMustAttend };
    });
  }

  const budget85 = computeCompBudget(85);
  const budget75 = computeCompBudget(75);

  const fullComponents: ComputedComponentProjection[] = baseCalculated.map((c, i) => ({
    ...c,
    canBunkMore85: budget85[i].canBunkMore,
    minMustAttend85: budget85[i].minMustAttend,
    canBunkMore75: budget75[i].canBunkMore,
    minMustAttend75: budget75[i].minMustAttend,
  }));

  // Check if 85% or 75% is reachable even if attending 100% of remaining classes
  const maxPossibleNum = components.reduce(
    (acc, c) => acc + (c.attended + c.remaining) * c.weight,
    0
  );
  const is85Reachable = Math.ceil((maxPossibleNum / Math.max(1, projectedWeightedDenom)) * 100) >= 85;
  const is75Reachable = Math.ceil((maxPossibleNum / Math.max(1, projectedWeightedDenom)) * 100) >= 75;

  // Discrete weighted point budget (how many weighted points can be lost before dropping below target)
  function calcPointsBudget(targetPct: number): number {
    if (Math.ceil((projectedWeightedNum / Math.max(1, projectedWeightedDenom)) * 100) < targetPct) {
      return 0;
    }
    let points = 0;
    while (points < 2000) {
      if (Math.ceil(((projectedWeightedNum - (points + 1)) / projectedWeightedDenom) * 100) >= targetPct) {
        points += 1;
      } else {
        break;
      }
    }
    return points;
  }

  const bunkBudget85Points = calcPointsBudget(85);
  const bunkBudget75Points = calcPointsBudget(75);

  function formatTradeoff(points: number, target: number): string {
    if (points <= 0) {
      return `Zero bunk margin remaining for ${target}%. Attend all upcoming classes!`;
    }
    const maxL = Math.floor(points / 100);
    const maxP = Math.floor(points / 50);
    const maxS = Math.floor(points / 25);
    const parts: string[] = [];
    if (maxL > 0) parts.push(`${maxL} Lecture${maxL > 1 ? "s" : ""}`);
    if (maxP > 0) parts.push(`${maxP} Practical${maxP > 1 ? "s" : ""}`);
    if (maxS > 0) parts.push(`${maxS} Skill${maxS > 1 ? "s" : ""}`);
    return `Can still skip up to ${parts.join(" OR ")} (or weighted mix) and finish at ≥${target}%.`;
  }

  return {
    course_code: courseCode,
    course_name: courseName,
    components: fullComponents,
    projectedWeightedNum,
    projectedWeightedDenom,
    projectedCeilPct,
    projectedRawPct,
    status,
    is85Reachable,
    is75Reachable,
    bunkBudget85Points,
    bunkBudget75Points,
    tradeoffSummary85: formatTradeoff(bunkBudget85Points, 85),
    tradeoffSummary75: formatTradeoff(bunkBudget75Points, 75),
    totalRemainingClasses,
    totalPlannedBunks,
    hasAnyOverrides,
  };
}

/**
 * Builds the complete projection for a subject, pulling live attendance components,
 * auto-estimated timetable remaining classes, and local user overrides.
 */
export function buildSubjectProjection(
  subject: AttendanceSubject | null,
  timetable: TimetableResponse | null,
  calendarConfig: AcademicCalendarConfig,
  overrides?: SubjectProjectionOverrides,
  mode: TcbrMode = "official"
): SubjectProjectionResult {
  const courseCode = subject?.course_code || "";
  const courseName = subject?.course_name || "";

  // Auto-estimated remaining classes from timetable
  const autoRemainingMap = estimateRemainingClasses(
    timetable,
    courseCode,
    calendarConfig
  );

  const componentsState: ComponentProjectionState[] = [];

  if (subject && subject.components && subject.components.length > 0) {
    for (const comp of subject.components) {
      const cType = ((comp as any).component || (comp as any).component_type || "L").toUpperCase().slice(0, 1) as "L" | "T" | "P" | "S";
      const weight = getComponentWeight(cType);

      // Effective conducted under active TCBR mode
      let baseConducted = comp.conducted;
      if (mode === "official") {
        const tcbrSub = comp.fr_date === "Y" ? (comp.tcbr || 0) : 0;
        baseConducted = Math.max(0, comp.conducted - tcbrSub);
      } else if (mode === "all_tcbr") {
        baseConducted = Math.max(0, comp.conducted - (comp.tcbr || 0));
      } else {
        baseConducted = comp.conducted;
      }
      const baseAttended = comp.attended;
      const autoRem = autoRemainingMap[cType] || 0;

      // Check user overrides
      const override = overrides?.components?.[cType];
      const conducted = override?.conducted !== undefined ? override.conducted : baseConducted;
      const attended = override?.attended !== undefined ? override.attended : baseAttended;
      const remaining = override?.remaining !== undefined ? override.remaining : autoRem;
      const plannedBunks = override?.plannedBunks !== undefined ? override.plannedBunks : 0;

      componentsState.push({
        component_type: cType,
        weight,
        conducted,
        attended,
        autoRemaining: autoRem,
        remaining,
        plannedBunks: Math.min(remaining, Math.max(0, plannedBunks)),
        isConductedOverridden: override?.conducted !== undefined && override.conducted !== baseConducted,
        isAttendedOverridden: override?.attended !== undefined && override.attended !== baseAttended,
        isRemainingOverridden: override?.remaining !== undefined && override.remaining !== autoRem,
      });
    }
  } else {
    // Early registration support: registered in Time Table but no attendance records yet
    for (const cType of ["L", "P", "T", "S"] as const) {
      const autoRem = autoRemainingMap[cType] || 0;
      if (autoRem > 0) {
        const weight = LTPS_WEIGHTS[cType] || 100;
        const override = overrides?.components?.[cType];
        const conducted = override?.conducted !== undefined ? override.conducted : 0;
        const attended = override?.attended !== undefined ? override.attended : 0;
        const remaining = override?.remaining !== undefined ? override.remaining : autoRem;
        const plannedBunks = override?.plannedBunks !== undefined ? override.plannedBunks : 0;

        componentsState.push({
          component_type: cType,
          weight,
          conducted,
          attended,
          autoRemaining: autoRem,
          remaining,
          plannedBunks: Math.min(remaining, Math.max(0, plannedBunks)),
          isConductedOverridden: override?.conducted !== undefined && override.conducted !== 0,
          isAttendedOverridden: override?.attended !== undefined && override.attended !== 0,
          isRemainingOverridden: override?.remaining !== undefined && override.remaining !== autoRem,
        });
      }
    }
  }

  // If still empty (course not in timetable), provide default single component L
  if (componentsState.length === 0) {
    componentsState.push({
      component_type: "L",
      weight: 100,
      conducted: 0,
      attended: 0,
      autoRemaining: 40,
      remaining: 40,
      plannedBunks: 0,
    });
  }

  return computeProjection(courseCode, courseName, componentsState);
}
