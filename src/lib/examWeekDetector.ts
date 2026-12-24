import type { AcademicCalendarConfig } from "./academicCalendar";

export interface ExamWeekStatus {
  isExamWeek: boolean;
  status: "active" | "imminent" | "regular";
  eventName: string | null;
  startDate: string | null;
  endDate: string | null;
  daysUntilStart: number | null;
  daysRemaining: number | null;
}

export function getIstDateIso(now = new Date()): string {
  const utcMs = now.getTime() + now.getTimezoneOffset() * 60000;
  const ist = new Date(utcMs + 5.5 * 3600000);
  const y = ist.getFullYear();
  const m = String(ist.getMonth() + 1).padStart(2, "0");
  const d = String(ist.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function diffDaysIso(fromIso: string, toIso: string): number {
  const a = Date.parse(`${fromIso}T00:00:00Z`);
  const b = Date.parse(`${toIso}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return 9999;
  return Math.round((b - a) / (24 * 60 * 60 * 1000));
}

export function detectExamWeek(
  calendar: AcademicCalendarConfig | null | undefined,
  now = new Date()
): ExamWeekStatus {
  if (!calendar) {
    return {
      isExamWeek: false,
      status: "regular",
      eventName: null,
      startDate: null,
      endDate: null,
      daysUntilStart: null,
      daysRemaining: null,
    };
  }

  const todayIso = getIstDateIso(now);

  const windows: Array<{ name: string; startDate: string; endDate: string }> = [];
  for (const ex of calendar.exclusions || []) {
    if (ex.enabled && ex.startDate && ex.endDate) {
      windows.push({
        name: ex.name,
        startDate: ex.startDate,
        endDate: ex.endDate,
      });
    }
  }
  if (calendar.endExamsStart) {
    windows.push({
      name: "SEM End Theory & Lab Exams",
      startDate: calendar.endExamsStart,
      endDate: calendar.endExamsEnd || calendar.endExamsStart,
    });
  }

  // 1. Check active window first
  for (const w of windows) {
    if (todayIso >= w.startDate && todayIso <= w.endDate) {
      return {
        isExamWeek: true,
        status: "active",
        eventName: w.name,
        startDate: w.startDate,
        endDate: w.endDate,
        daysUntilStart: 0,
        daysRemaining: Math.max(0, diffDaysIso(todayIso, w.endDate)),
      };
    }
  }

  // 2. Check imminent window (within 3 days before start)
  let bestImminent: ExamWeekStatus | null = null;
  for (const w of windows) {
    const daysUntil = diffDaysIso(todayIso, w.startDate);
    if (daysUntil > 0 && daysUntil <= 3) {
      if (
        !bestImminent ||
        (bestImminent.daysUntilStart !== null && daysUntil < bestImminent.daysUntilStart)
      ) {
        bestImminent = {
          isExamWeek: true,
          status: "imminent",
          eventName: w.name,
          startDate: w.startDate,
          endDate: w.endDate,
          daysUntilStart: daysUntil,
          daysRemaining: null,
        };
      }
    }
  }
  if (bestImminent) return bestImminent;

  return {
    isExamWeek: false,
    status: "regular",
    eventName: null,
    startDate: null,
    endDate: null,
    daysUntilStart: null,
    daysRemaining: null,
  };
}
