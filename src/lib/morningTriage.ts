import { getComponentWeight, hasClasses, simulateAttendance } from "./attendanceMath";
import { compareSlots, getIstDateParts, getSlotTimeRange } from "./periodTimings";
import type {
  AttendanceStatus,
  AttendanceSubject,
  TcbrMode,
  TimetableSlot,
  TodayHourStatus,
} from "./types";

export type TriageVerdict = "safe" | "condoned" | "must_attend" | "unmatched";
/** "unknown": the register could not be read, which is not the same as nothing posted. */
export type SlotPostingState = "present" | "absent" | "not_posted" | "unknown" | null;

export interface TriageSlotItem {
  id: string;
  slot: TimetableSlot;
  courseCode: string;
  courseName: string;
  ltps: string;
  periods: number;
  startTime: string;
  endTime: string;
  startMin: number;
  endMin: number;
  isEnded: boolean;
  isLive: boolean;
  matched: boolean;
  /** False until the subject has had its first class; there is no current percentage then. */
  started: boolean;
  currentPct: number;
  ifSkippedPct: number;
  deltaPct: number;
  verdict: TriageVerdict;
  postingState?: SlotPostingState;
  postingHoursLabel?: string;
}

export interface TriageDayPlan {
  targetDayKey: string;
  isTomorrowPreview: boolean;
  isSunday: boolean;
  allEndedToday: boolean;
  safeCount: number;
  condonedCount: number;
  mustAttendCount: number;
  slots: TriageSlotItem[];
}

export interface CombinedSubjectImpact {
  courseCode: string;
  courseName: string;
  /** False when the subject had no classes before this one. */
  started: boolean;
  currentPct: number;
  afterPct: number;
  status: AttendanceStatus;
  totalPeriodsSkipped: number;
  componentsSkipped: string[];
}

const ORDERED_DAYS = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"] as const;

export function inferSlotLtps(slot: TimetableSlot): string {
  if (slot.ltps && ["L", "T", "P", "S"].includes(slot.ltps.toUpperCase())) {
    return slot.ltps.toUpperCase();
  }
  const m = (slot.label || "").match(/\(([LTPS])\)/i);
  if (m) return m[1].toUpperCase();
  return "L";
}

export function getSlotPeriods(slot: TimetableSlot): number {
  if (typeof slot.periods === "number" && slot.periods > 0) {
    return slot.periods;
  }
  if (slot.period_end >= slot.period_start && slot.period_start > 0) {
    return slot.period_end - slot.period_start + 1;
  }
  return 1;
}

export function classifyTriageVerdict(
  _currentPct: number,
  ifSkippedPct: number
): TriageVerdict {
  if (ifSkippedPct >= 85) return "safe";
  if (ifSkippedPct >= 75) return "condoned";
  return "must_attend";
}

export function resolveSlotPostingState(
  slot: TimetableSlot,
  courseCode: string,
  ltps: string,
  todayStatuses?: Record<string, TodayHourStatus[] | null>,
  isTodayAndStartedOrEnded = false
): { postingState: SlotPostingState; postingHoursLabel: string } {
  if (!todayStatuses) {
    return { postingState: null, postingHoursLabel: "" };
  }
  const key = `${courseCode.trim().toUpperCase()}:${ltps.trim().toUpperCase()}`;
  const entries = todayStatuses[key];
  if (!entries) {
    return { postingState: isTodayAndStartedOrEnded ? "unknown" : null, postingHoursLabel: "" };
  }
  const start = slot.period_start || 1;
  const end = Math.max(start, slot.period_end || start);
  const matching = entries.filter((e) => e.hour >= start && e.hour <= end);

  if (matching.length === 0) {
    return {
      postingState: isTodayAndStartedOrEnded ? "not_posted" : null,
      postingHoursLabel: "",
    };
  }

  const label = matching.map((m) => `H${m.hour} ${m.status}`).join(" · ");
  const hasAbsent = matching.some((m) => m.status.toUpperCase() === "A");
  return {
    postingState: hasAbsent ? "absent" : "present",
    postingHoursLabel: label,
  };
}

const LATEST_CLASS_END = 21 * 60;

/** Classes without a known time are the late ones. */
const hasEnded = (endMin: number, minutesOfDay: number): boolean =>
  minutesOfDay >= (endMin >= 0 ? endMin : LATEST_CLASS_END);

export function buildMorningTriagePlan(
  weekly: Record<string, TimetableSlot[]> | undefined | null,
  subjects: AttendanceSubject[],
  tcbrMode: TcbrMode,
  options: {
    now?: Date;
    forceTomorrow?: boolean;
    /** The day to plan, when the caller already knows which day has classes. */
    showDay?: { dayKey: string; isToday: boolean };
    todayStatuses?: Record<string, TodayHourStatus[] | null>;
  } = {}
): TriageDayPlan {
  const now = options.now ?? new Date();
  const { dayKey, dayIndex, minutesOfDay } = getIstDateParts(now);
  const isSunday = dayKey === "SUN";

  const subjectMap = new Map<string, AttendanceSubject>();
  for (const s of subjects) {
    subjectMap.set(s.course_code.trim().toUpperCase(), s);
  }

  const todayRaw =
    !isSunday && weekly?.[dayKey]
      ? [...weekly[dayKey]].sort(compareSlots)
      : [];

  const allEndedToday =
    isSunday ||
    todayRaw.length === 0 ||
    todayRaw.every((s) => hasEnded(getSlotTimeRange(s).endMin, minutesOfDay));

  const useTomorrow = options.showDay
    ? !options.showDay.isToday
    : Boolean(options.forceTomorrow) || isSunday || allEndedToday;

  let targetDayKey: string = options.showDay?.dayKey ?? dayKey;
  if (useTomorrow && !options.showDay) {
    // Next instructional day (Sun -> Mon, Sat -> Mon, Mon..Fri -> next day)
    const nextIdx = dayIndex === 6 || dayIndex === 0 ? 1 : dayIndex + 1;
    targetDayKey = ORDERED_DAYS[nextIdx];
  }

  const rawSlots =
    weekly?.[targetDayKey]
      ? [...weekly[targetDayKey]].sort(compareSlots)
      : [];

  const slots: TriageSlotItem[] = rawSlots.map((slot, idx) => {
    const code = (slot.course_code || "").trim().toUpperCase();
    const ltps = inferSlotLtps(slot);
    const periods = getSlotPeriods(slot);
    const { startTime, endTime, startMin, endMin } = getSlotTimeRange(slot);
    const isEnded = !useTomorrow && hasEnded(endMin, minutesOfDay);
    const isLive =
      !useTomorrow && startMin >= 0 && endMin >= 0 && minutesOfDay >= startMin && minutesOfDay < endMin;

    const { postingState, postingHoursLabel } = !useTomorrow
      ? resolveSlotPostingState(
          slot,
          code,
          ltps,
          options.todayStatuses,
          isEnded || isLive
        )
      : { postingState: null, postingHoursLabel: "" };

    const subject = subjectMap.get(code);
    if (!subject) {
      return {
        id: `${targetDayKey}-${idx}-${code}-${slot.period_start}`,
        slot,
        courseCode: code,
        courseName: slot.course_name || code,
        ltps,
        periods,
        startTime,
        endTime,
        startMin,
        endMin,
        isEnded,
        isLive,
        matched: false,
        started: false,
        currentPct: 0,
        ifSkippedPct: 0,
        deltaPct: 0,
        verdict: "unmatched",
        postingState,
        postingHoursLabel,
      };
    }

    const baseMetrics = subject.modes[tcbrMode];
    const currentPct = baseMetrics.percentage;
    const sim = simulateAttendance(baseMetrics, {
      [ltps]: { attend: 0, skip: periods },
    });
    const ifSkippedPct = sim.percentage;
    const verdict = classifyTriageVerdict(currentPct, ifSkippedPct);

    return {
      id: `${targetDayKey}-${idx}-${code}-${slot.period_start}`,
      slot,
      courseCode: subject.course_code,
      courseName: subject.course_name || slot.course_name || subject.course_code,
      ltps,
      periods,
      startTime,
      endTime,
      startMin,
      endMin,
      isEnded,
      isLive,
      matched: true,
      started: hasClasses(baseMetrics),
      currentPct,
      ifSkippedPct,
      deltaPct: ifSkippedPct - currentPct,
      verdict,
      postingState,
      postingHoursLabel,
    };
  });

  // Classes that are over or already marked cannot be skipped any more
  const open = slots.filter(
    (s) => !s.isEnded && s.postingState !== "present" && s.postingState !== "absent"
  );
  const safeCount = open.filter((s) => s.verdict === "safe").length;
  const condonedCount = open.filter((s) => s.verdict === "condoned").length;
  const mustAttendCount = open.filter((s) => s.verdict === "must_attend").length;

  return {
    targetDayKey,
    isTomorrowPreview: useTomorrow,
    isSunday,
    allEndedToday,
    safeCount,
    condonedCount,
    mustAttendCount,
    slots,
  };
}

export function simulateSelectedSlotsImpact(
  slots: TriageSlotItem[],
  selectedIds: Set<string>,
  subjects: AttendanceSubject[],
  tcbrMode: TcbrMode
): CombinedSubjectImpact[] {
  const subjectMap = new Map<string, AttendanceSubject>();
  for (const s of subjects) {
    subjectMap.set(s.course_code.trim().toUpperCase(), s);
  }

  const perSubjectDeltas = new Map<
    string,
    {
      subject: AttendanceSubject;
      deltas: Record<string, { attend: number; skip: number }>;
      totalPeriods: number;
      comps: Set<string>;
    }
  >();

  for (const item of slots) {
    if (!selectedIds.has(item.id) || !item.matched) continue;
    const key = item.courseCode.trim().toUpperCase();
    const subject = subjectMap.get(key);
    if (!subject) continue;

    let entry = perSubjectDeltas.get(key);
    if (!entry) {
      entry = {
        subject,
        deltas: {},
        totalPeriods: 0,
        comps: new Set(),
      };
      perSubjectDeltas.set(key, entry);
    }

    // Ensure valid LTPS weight lookup
    const ltps = getComponentWeight(item.ltps) ? item.ltps : "L";
    if (!entry.deltas[ltps]) {
      entry.deltas[ltps] = { attend: 0, skip: 0 };
    }
    entry.deltas[ltps].skip += item.periods;
    entry.totalPeriods += item.periods;
    entry.comps.add(`${ltps}×${item.periods}`);
  }

  const results: CombinedSubjectImpact[] = [];
  for (const entry of perSubjectDeltas.values()) {
    const baseMetrics = entry.subject.modes[tcbrMode];
    const sim = simulateAttendance(baseMetrics, entry.deltas);
    results.push({
      courseCode: entry.subject.course_code,
      courseName: entry.subject.course_name,
      started: hasClasses(baseMetrics),
      currentPct: baseMetrics.percentage,
      afterPct: sim.percentage,
      status: sim.status,
      totalPeriodsSkipped: entry.totalPeriods,
      componentsSkipped: Array.from(entry.comps),
    });
  }

  return results;
}
