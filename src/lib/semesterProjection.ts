/**
 * Full-Semester Projection & Self-Check Planner Engine for EasyKLERP.
 * Combines Timetable schedule + Academic Calendar instructional weekdays
 * with interactive user-editable inputs and KL University's exact
 * L=100, T=100, P=50, S=25 ceiling math.
 */

import {
  AcademicCalendarConfig,
  calculateInstructionalWeekdays,
  type WeekdayCounts,
} from "./academicCalendar";
import { getComponentWeight, LTPS_WEIGHTS } from "./attendanceMath";
import type {
  AttendanceSubject,
  TcbrMode,
  TimetableResponse,
} from "./types";

export type LtpsType = "L" | "T" | "P" | "S";

const LTPS_ORDER: Record<LtpsType, number> = { L: 0, T: 1, P: 2, S: 3 };

const LTPS_PLURAL_LABELS: Record<LtpsType, [string, string]> = {
  L: ["Lecture", "Lectures"],
  T: ["Tutorial", "Tutorials"],
  P: ["Practical", "Practicals"],
  S: ["Skill", "Skills"],
};

export function normalizeLtps(raw?: string | null): LtpsType {
  const s = (raw || "").trim().toUpperCase();
  if (s === "L" || s === "T" || s === "P" || s === "S") return s;
  if (s.startsWith("LAB") || s.startsWith("PRAC")) return "P";
  if (s.startsWith("TUT")) return "T";
  if (s.startsWith("SKILL")) return "S";
  if (s.startsWith("LEC")) return "L";
  const ch = s.slice(0, 1);
  if (ch === "L" || ch === "T" || ch === "P" || ch === "S") return ch;
  return "L";
}

export function normalizeCourseCode(raw?: string | null): string {
  const s = (raw || "").trim().toUpperCase();
  if (!s) return "";
  const head = s.split("-")[0].replace(/\(\s*[A-Z0-9]+\s*\)/g, "").trim();
  const m = head.match(/^([A-Z0-9]{4,14})\b/);
  return m ? m[1] : head.replace(/\s+/g, "");
}

export interface ComponentProjectionState {
  component_type: LtpsType;
  weight: number;
  conducted: number;
  attended: number;
  autoWeeklyHours?: number;
  weeklyHours?: number;
  weeklyBreakdown?: Record<string, number>;
  autoRemaining: number;
  remaining: number;
  plannedBunks: number;
  isConductedOverridden?: boolean;
  isAttendedOverridden?: boolean;
  isWeeklyHoursOverridden?: boolean;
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
  remainingWorkingDays: WeekdayCounts;
  termEnded: boolean;
}

export interface SubjectProjectionOverrides {
  components?: Record<
    string,
    {
      conducted?: number;
      attended?: number;
      weeklyHours?: number;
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
): Record<LtpsType, Record<string, number>> {
  const result: Record<LtpsType, Record<string, number>> = {
    L: { MON: 0, TUE: 0, WED: 0, THU: 0, FRI: 0, SAT: 0 },
    T: { MON: 0, TUE: 0, WED: 0, THU: 0, FRI: 0, SAT: 0 },
    P: { MON: 0, TUE: 0, WED: 0, THU: 0, FRI: 0, SAT: 0 },
    S: { MON: 0, TUE: 0, WED: 0, THU: 0, FRI: 0, SAT: 0 },
  };

  if (!timetable?.weekly) return result;

  const targetCode = normalizeCourseCode(courseCode);
  if (!targetCode) return result;

  for (const [day, slots] of Object.entries(timetable.weekly)) {
    if (!Array.isArray(slots)) continue;
    const dayKey = day.toUpperCase().slice(0, 3);
    if (!["MON", "TUE", "WED", "THU", "FRI", "SAT"].includes(dayKey)) continue;

    for (const slot of slots) {
      const slotCode = normalizeCourseCode(slot.course_code || slot.label);
      if (slotCode !== targetCode) continue;

      let cType: LtpsType = "L";
      if (slot.ltps) {
        cType = normalizeLtps(slot.ltps);
      } else if (slot.label) {
        const u = slot.label.toUpperCase();
        if (/\(\s*P\s*\)|\b(LAB|PRACTICAL)\b|-P-|-P\b/.test(u)) cType = "P";
        else if (/\(\s*T\s*\)|\b(TUTORIAL|TUT)\b|-T-|-T\b/.test(u)) cType = "T";
        else if (/\(\s*S\s*\)|\b(SKILL|SKILLING)\b|-S-|-S\b/.test(u)) cType = "S";
      }

      const periods =
        slot.periods ||
        (slot.period_end && slot.period_start ? slot.period_end - slot.period_start + 1 : 0) ||
        1;
      result[cType][dayKey] = (result[cType][dayKey] || 0) + periods;
    }
  }

  return result;
}

export function getRemainingWorkingDaysWindow(
  calendarConfig: AcademicCalendarConfig,
  referenceDateStr?: string,
  componentType: LtpsType = "L"
): { counts: WeekdayCounts; termEnded: boolean } {
  const today = referenceDateStr
    ? new Date(referenceDateStr + "T00:00:00")
    : new Date();
  today.setHours(0, 0, 0, 0);

  const semStart = new Date(calendarConfig.classworkStart + "T00:00:00");
  const lastDay = new Date(calendarConfig.lastInstructionDay + "T00:00:00");

  let startDate: Date;
  if (today < semStart) {
    startDate = semStart;
  } else {
    startDate = new Date(today);
    startDate.setDate(startDate.getDate() + 1);
  }

  if (isNaN(startDate.getTime()) || isNaN(lastDay.getTime()) || startDate > lastDay) {
    return {
      counts: { MON: 0, TUE: 0, WED: 0, THU: 0, FRI: 0, SAT: 0, totalDays: 0 },
      termEnded: today > lastDay,
    };
  }

  const startStr = `${startDate.getFullYear()}-${String(startDate.getMonth() + 1).padStart(2, "0")}-${String(startDate.getDate()).padStart(2, "0")}`;
  const endStr = calendarConfig.lastInstructionDay;
  const counts = calculateInstructionalWeekdays(calendarConfig, startStr, endStr, componentType);
  return { counts, termEnded: false };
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
): Record<LtpsType, number> {
  const weeklyMap = countWeeklyPeriodsByComponent(timetable, courseCode);
  const remaining: Record<LtpsType, number> = { L: 0, T: 0, P: 0, S: 0 };

  for (const cType of ["L", "T", "P", "S"] as const) {
    const { counts } = getRemainingWorkingDaysWindow(calendarConfig, referenceDateStr, cType);
    if (counts.totalDays === 0) {
      remaining[cType] = 0;
      continue;
    }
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
  components: ComponentProjectionState[],
  remainingWorkingDays: WeekdayCounts = { MON: 0, TUE: 0, WED: 0, THU: 0, FRI: 0, SAT: 0, totalDays: 0 },
  termEnded = false
): SubjectProjectionResult {
  let projectedWeightedNum = 0;
  let projectedWeightedDenom = 0;
  let totalRemainingClasses = 0;
  let totalPlannedBunks = 0;
  let hasAnyOverrides = false;

  const sorted = [...components].sort(
    (a, b) => (LTPS_ORDER[a.component_type] ?? 9) - (LTPS_ORDER[b.component_type] ?? 9)
  );

  const baseCalculated = sorted.map((comp) => {
    const finalConducted = comp.conducted + comp.remaining;
    const finalAttended = comp.attended + Math.max(0, comp.remaining - comp.plannedBunks);

    projectedWeightedNum += finalAttended * comp.weight;
    projectedWeightedDenom += finalConducted * comp.weight;
    totalRemainingClasses += comp.remaining;
    totalPlannedBunks += comp.plannedBunks;

    if (
      comp.isConductedOverridden ||
      comp.isAttendedOverridden ||
      comp.isWeeklyHoursOverridden ||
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
      const unbunkedRemaining = Math.max(0, c.remaining - c.plannedBunks);
      let canBunkMore = 0;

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

      let minMustAttend = 0;
      if (canBunkMore > 0) {
        minMustAttend = Math.max(0, c.remaining - (c.plannedBunks + canBunkMore));
      } else {
        let found = false;
        for (let a = 0; a <= c.remaining; a++) {
          const testNum =
            projectedWeightedNum - c.finalAttended * c.weight + (c.attended + a) * c.weight;
          if (Math.ceil((testNum / projectedWeightedDenom) * 100) >= targetPct) {
            minMustAttend = a;
            found = true;
            break;
          }
        }
        if (!found) {
          minMustAttend = c.remaining;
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

  const maxPossibleNum = sorted.reduce(
    (acc, c) => acc + (c.attended + c.remaining) * c.weight,
    0
  );
  const is85Reachable =
    Math.ceil((maxPossibleNum / Math.max(1, projectedWeightedDenom)) * 100) >= 85;
  const is75Reachable =
    Math.ceil((maxPossibleNum / Math.max(1, projectedWeightedDenom)) * 100) >= 75;

  function calcPointsBudget(targetPct: number): number {
    if (Math.ceil((projectedWeightedNum / Math.max(1, projectedWeightedDenom)) * 100) < targetPct) {
      return 0;
    }
    let points = 0;
    while (points < 5000) {
      if (
        Math.ceil(((projectedWeightedNum - (points + 1)) / projectedWeightedDenom) * 100) >=
        targetPct
      ) {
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
    if (totalRemainingClasses === 0) {
      return "0 classes remaining in this term — click any Est. Rem box above to test future classes or switch to the active term.";
    }
    if (points <= 0) {
      return `Zero bunk margin remaining for ${target}%. Attend all upcoming classes!`;
    }
    const parts: string[] = [];
    for (const c of fullComponents) {
      const unbunkedRem = Math.max(0, c.remaining - c.plannedBunks);
      const maxC = Math.min(unbunkedRem, Math.floor(points / c.weight));
      if (maxC > 0) {
        const [sing, plur] = LTPS_PLURAL_LABELS[c.component_type];
        parts.push(`${maxC} ${maxC === 1 ? sing : plur}`);
      }
    }
    if (parts.length === 0) {
      return `Zero bunk margin remaining for ${target}% across remaining classes.`;
    }
    const mixSuffix = parts.length > 1 ? " (or weighted mix)" : "";
    return `Can still skip up to ${parts.join(" OR ")}${mixSuffix} and finish at ≥${target}%.`;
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
    remainingWorkingDays,
    termEnded,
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
  mode: TcbrMode = "official",
  referenceDateStr?: string
): SubjectProjectionResult {
  const courseCode = subject?.course_code || "";
  const courseName = subject?.course_name || "";

  const weeklyMap = countWeeklyPeriodsByComponent(timetable, courseCode);
  const autoRemainingMap = estimateRemainingClasses(
    timetable,
    courseCode,
    calendarConfig,
    referenceDateStr
  );
  const { counts: remainingWorkingDays, termEnded } = getRemainingWorkingDaysWindow(
    calendarConfig,
    referenceDateStr,
    "L"
  );

  // Merge/deduplicate components by normalized LTPS type
  const mergedByType = new Map<
    LtpsType,
    { baseConducted: number; baseAttended: number }
  >();

  if (subject && subject.components && subject.components.length > 0) {
    for (const comp of subject.components) {
      const cType = normalizeLtps(
        comp.ltps ?? (comp as any).component ?? (comp as any).component_type
      );

      let effConducted = comp.conducted;
      if (mode === "official") {
        const tcbrSub = comp.fr_date === "Y" ? comp.tcbr || 0 : 0;
        effConducted = Math.max(0, comp.conducted - tcbrSub);
      } else if (mode === "all_tcbr") {
        effConducted = Math.max(0, comp.conducted - (comp.tcbr || 0));
      }

      const prev = mergedByType.get(cType) || { baseConducted: 0, baseAttended: 0 };
      mergedByType.set(cType, {
        baseConducted: prev.baseConducted + effConducted,
        baseAttended: prev.baseAttended + comp.attended,
      });
    }
  } else {
    // Early registration support: registered in Time Table but no attendance records yet
    for (const cType of ["L", "T", "P", "S"] as const) {
      const weeklyTotal = Object.values(weeklyMap[cType] || {}).reduce((a, b) => a + b, 0);
      if (weeklyTotal > 0 || (autoRemainingMap[cType] || 0) > 0) {
        mergedByType.set(cType, { baseConducted: 0, baseAttended: 0 });
      }
    }
  }

  const componentsState: ComponentProjectionState[] = [];
  const sortedTypes = Array.from(mergedByType.keys()).sort(
    (a, b) => LTPS_ORDER[a] - LTPS_ORDER[b]
  );

  for (const cType of sortedTypes) {
    const { baseConducted, baseAttended } = mergedByType.get(cType)!;
    const weight = getComponentWeight(cType);
    const weeklyBreakdown = weeklyMap[cType] || { MON: 0, TUE: 0, WED: 0, THU: 0, FRI: 0, SAT: 0 };
    const autoWeeklyHours = Object.values(weeklyBreakdown).reduce((a, b) => a + b, 0);
    const autoRem = autoRemainingMap[cType] || 0;

    const override = overrides?.components?.[cType];
    const weeklyHours =
      override?.weeklyHours !== undefined ? override.weeklyHours : autoWeeklyHours;

    // Compute remaining classes from weeklyHours if overridden, unless remaining itself is explicitly overridden
    let computedAutoOrWeeklyRem = autoRem;
    if (override?.weeklyHours !== undefined && override.weeklyHours !== autoWeeklyHours) {
      if (autoWeeklyHours > 0 && autoRem > 0) {
        computedAutoOrWeeklyRem = Math.round((weeklyHours / autoWeeklyHours) * autoRem);
      } else {
        const { counts } = getRemainingWorkingDaysWindow(calendarConfig, referenceDateStr, cType);
        const estWeeks = counts.totalDays / 6;
        computedAutoOrWeeklyRem = Math.round(weeklyHours * estWeeks);
      }
    }

    const conducted = override?.conducted !== undefined ? override.conducted : baseConducted;
    const attended = override?.attended !== undefined ? override.attended : baseAttended;
    const remaining =
      override?.remaining !== undefined ? override.remaining : computedAutoOrWeeklyRem;
    const plannedBunks = override?.plannedBunks !== undefined ? override.plannedBunks : 0;

    componentsState.push({
      component_type: cType,
      weight,
      conducted,
      attended,
      autoWeeklyHours,
      weeklyHours,
      weeklyBreakdown,
      autoRemaining: computedAutoOrWeeklyRem,
      remaining,
      plannedBunks: Math.min(remaining, Math.max(0, plannedBunks)),
      isConductedOverridden:
        override?.conducted !== undefined && override.conducted !== baseConducted,
      isAttendedOverridden:
        override?.attended !== undefined && override.attended !== baseAttended,
      isWeeklyHoursOverridden:
        override?.weeklyHours !== undefined && override.weeklyHours !== autoWeeklyHours,
      isRemainingOverridden:
        override?.remaining !== undefined && override.remaining !== computedAutoOrWeeklyRem,
    });
  }

  return computeProjection(
    courseCode,
    courseName,
    componentsState,
    remainingWorkingDays,
    termEnded
  );
}
