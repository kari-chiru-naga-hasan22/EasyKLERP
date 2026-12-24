import React, { useMemo, useState } from "react";
import { RefreshCw } from "lucide-react";
import type { AcademicCalendarConfig } from "@/lib/academicCalendar";
import { getAttendanceStatus, hasClasses } from "@/lib/attendanceMath";
import { describeDay, findNextClassDay, type DayInfo } from "@/lib/dayPlan";
import { buildMorningTriagePlan, simulateSelectedSlotsImpact, type TriageSlotItem } from "@/lib/morningTriage";
import { formatSlotTime, getIstDateParts } from "@/lib/periodTimings";
import { getIstTodayIso } from "@/lib/semesterEngine";
import { classTypeName, longDate, plural, readableName } from "@/lib/text";
import type { AttendanceSubject, TcbrMode, TimetableSlot, TodayHourStatus } from "@/lib/types";
import { Button, IconButton, Meter, Panel, STATUS_TEXT } from "./ui";

interface MorningTriageCardProps {
  weekly?: Record<string, TimetableSlot[]>;
  subjects: AttendanceSubject[];
  tcbrMode: TcbrMode;
  calendar?: AcademicCalendarConfig | null;
  now: Date;
  todayStatuses?: Record<string, TodayHourStatus[] | null>;
  checking?: boolean;
  onRecheck?: () => void;
}

const isMarked = (s: TriageSlotItem) => s.postingState === "present" || s.postingState === "absent";

function noClassReason(day: DayInfo): string {
  switch (day.kind) {
    case "sunday":
      return "It is Sunday.";
    case "holiday":
      return `${day.name || "Today"} is a holiday.`;
    case "exam":
      return `${day.name || "Exams"}: no regular classes.`;
    case "before":
      return "Classes have not started yet.";
    case "after":
      return "Classwork for this semester is over.";
    default:
      return "Nothing is on your timetable.";
  }
}

const PILLS = {
  safe: "bg-status-safe/15 text-status-safe",
  warn: "bg-status-warn/15 text-status-warn",
  danger: "bg-status-danger/15 text-status-danger",
  quiet: "bg-surface-2 text-ink-secondary",
};

function pillOf(item: TriageSlotItem, checking: boolean): { text: string; tone: keyof typeof PILLS } {
  if (item.postingState === "present") return { text: "Posted: present", tone: "safe" };
  if (item.postingState === "absent") return { text: "Posted: absent", tone: "danger" };
  if (item.isEnded) {
    if (item.postingState === "not_posted") return { text: "Not posted yet", tone: "warn" };
    return { text: checking ? "Checking" : "Could not check", tone: "quiet" };
  }
  if (!item.matched) return { text: "No attendance data", tone: "quiet" };
  if (item.verdict === "safe") return { text: "Safe to skip", tone: "safe" };
  if (item.verdict === "condoned") return { text: "Below 85%", tone: "warn" };
  return { text: "Attend", tone: "danger" };
}

interface DayPanelProps {
  id?: string;
  title: string;
  slots: TriageSlotItem[];
  subjects: AttendanceSubject[];
  tcbrMode: TcbrMode;
  /** Minutes since midnight, only for today. */
  minutesNow?: number;
  checking?: boolean;
  action?: React.ReactNode;
  footer?: React.ReactNode;
}

/** The classes of one day: what is posted already, and what skipping the others would do. */
const DayPanel: React.FC<DayPanelProps> = ({
  id,
  title,
  slots,
  subjects,
  tcbrMode,
  minutesNow,
  checking = false,
  action,
  footer,
}) => {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const isToday = minutesNow !== undefined;
  const open = slots.filter((s) => s.matched && !s.isEnded && !isMarked(s));
  const chosen = open.filter((s) => selected.has(s.id));
  const impacts = simulateSelectedSlotsImpact(slots, new Set(chosen.map((s) => s.id)), subjects, tcbrMode);

  const count = (test: (s: TriageSlotItem) => boolean) => slots.filter(test).length;
  const ended = count((s) => s.isEnded || isMarked(s));
  const unread = count((s) => s.isEnded && !isMarked(s) && s.postingState !== "not_posted");
  const safe = open.filter((s) => s.verdict === "safe").length;
  const middle = open.filter((s) => s.verdict === "condoned").length;
  const attend = open.length - safe - middle;
  const note = [
    ended > 0 && unread < ended && `Attendance posted for ${count(isMarked)} of ${plural(ended, "finished class", "finished classes")}`,
    safe > 0 && `${safe} safe to skip`,
    middle > 0 && `${middle} would take you below 85%`,
    attend > 0 && `${attend} to attend`,
  ]
    .filter(Boolean)
    .join(", ");

  const toggle = (slotId: string) =>
    setSelected((before) => {
      const next = new Set(before);
      if (!next.delete(slotId)) next.add(slotId);
      return next;
    });

  return (
    <Panel
      id={id}
      flush
      title={title}
      note={note || undefined}
      action={
        <div className="flex items-center gap-1">
          {open.length > 1 && (
            <Button
              onClick={() => setSelected(chosen.length === open.length ? new Set() : new Set(open.map((s) => s.id)))}
            >
              {chosen.length === open.length
                ? "Clear"
                : open.length < slots.length
                  ? "Try skipping the rest"
                  : "Try skipping the whole day"}
            </Button>
          )}
          {action}
        </div>
      }
    >
      <ul className="divide-y divide-hairline border-t border-hairline">
        {slots.map((item) => {
          const pill = pillOf(item, checking);
          const canPick = open.includes(item);
          const startsIn = isToday && item.startMin >= 0 ? item.startMin - minutesNow : -1;
          const row = (
            <>
              {open.length > 0 && (
                <input
                  type="checkbox"
                  className={`mt-0.5 h-5 w-5 shrink-0 accent-accent sm:mt-0 ${canPick ? "" : "invisible"}`}
                  disabled={!canPick}
                  checked={canPick && selected.has(item.id)}
                  onChange={() => toggle(item.id)}
                  aria-label={`Skip ${readableName(item.courseName)}, ${formatSlotTime(item.slot)}`}
                />
              )}
              <span className="flex min-w-0 flex-1 flex-col gap-x-4 gap-y-0.5 sm:flex-row sm:items-center">
                <span className="shrink-0 text-sm tabular-nums text-ink-secondary sm:w-32">
                  {formatSlotTime(item.slot)}
                  {item.isLive && <strong className="ml-2 text-accent sm:ml-0 sm:block">Now</strong>}
                  {startsIn > 0 && startsIn <= 90 && (
                    <strong className="ml-2 text-ink-primary sm:ml-0 sm:block">in {startsIn} min</strong>
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-medium text-ink-primary">{readableName(item.courseName)}</span>
                  <span className="block text-sm text-ink-secondary">
                    {classTypeName(item.ltps)}
                    {item.periods > 1 && `, ${item.periods} hours`}
                    {item.slot.room && `, room ${item.slot.room}`}
                  </span>
                </span>
                <span className="mt-1.5 flex shrink-0 items-center gap-3 sm:mt-0 sm:justify-end">
                  {canPick && (
                    <span className="text-sm tabular-nums text-ink-secondary">
                      {item.started ? `${item.currentPct}%` : "New"}
                      <span aria-hidden> → </span>
                      <span className="sr-only"> now, after skipping </span>
                      <strong className={STATUS_TEXT[getAttendanceStatus(item.ifSkippedPct)]}>{item.ifSkippedPct}%</strong>
                    </span>
                  )}
                  <span
                    className={`rounded-full px-3 py-1 text-center text-xs font-semibold sm:w-32 ${PILLS[pill.tone]}`}
                  >
                    {pill.text}
                  </span>
                </span>
              </span>
            </>
          );
          const rowClass = "flex items-start gap-3 px-4 py-3 sm:items-center md:px-5";
          return (
            <li key={item.id}>
              {canPick ? (
                <label className={`${rowClass} cursor-pointer hover:bg-surface-2/50`}>{row}</label>
              ) : (
                <div className={rowClass}>{row}</div>
              )}
            </li>
          );
        })}
      </ul>

      {impacts.length > 0 && (
        <div className="space-y-4 border-t border-hairline bg-surface-2/40 px-4 py-4 md:px-5" aria-live="polite">
          <p className="font-semibold">If you skip {plural(chosen.length, "class", "classes")}</p>
          {impacts.map((impact) => (
            <div key={impact.courseCode}>
              <div className="mb-2 flex items-baseline justify-between gap-3 text-sm">
                <span className="min-w-0 truncate">{readableName(impact.courseName)}</span>
                <span className="shrink-0 tabular-nums">
                  {impact.started ? `${impact.currentPct}% now, ` : ""}
                  <strong className={STATUS_TEXT[getAttendanceStatus(impact.afterPct)]}>{impact.afterPct}% after</strong>
                </span>
              </div>
              <Meter
                value={impact.started ? impact.currentPct : impact.afterPct}
                after={impact.afterPct}
                status={getAttendanceStatus(impact.afterPct)}
              />
            </div>
          ))}
        </div>
      )}
      {footer && <p className="border-t border-hairline px-4 py-3 text-sm text-ink-secondary md:px-5">{footer}</p>}
    </Panel>
  );
};

/** Today and the next class day, one under the other. */
export const MorningTriageCard: React.FC<MorningTriageCardProps> = ({
  weekly,
  subjects,
  tcbrMode,
  calendar,
  now,
  todayStatuses,
  checking = false,
  onRecheck,
}) => {
  const todayIso = getIstTodayIso(now);
  const { minutesOfDay } = getIstDateParts(now);
  const days = useMemo(() => {
    const options = { classesCounted: subjects.some((s) => hasClasses(s.modes[tcbrMode])) };
    return { today: describeDay(calendar, todayIso, options), next: findNextClassDay(calendar, weekly, todayIso, options) };
  }, [calendar, weekly, todayIso, subjects, tcbrMode]);

  const slotsOf = (day: DayInfo, isToday: boolean) =>
    buildMorningTriagePlan(day.kind === "class" ? weekly : {}, subjects, tcbrMode, {
      now,
      showDay: { dayKey: day.dayKey, isToday },
      todayStatuses,
    }).slots;

  const today = slotsOf(days.today, true);
  const todayIsOver = today.every((s) => s.isEnded || isMarked(s));
  const nextDay = days.next?.day;
  const holidays = (days.next?.skipped || []).filter((d) => d.kind === "holiday" || d.kind === "exam");
  const common = { subjects, tcbrMode };

  return (
    <>
      {today.length === 0 ? (
        <Panel title="No classes today">
          <p className="text-sm text-ink-secondary">{noClassReason(days.today)}</p>
        </Panel>
      ) : (
        <DayPanel
          {...common}
          key={todayIso}
          id="morning-triage-card"
          title={todayIsOver ? "Today's classes" : "Can I skip today?"}
          slots={today}
          minutesNow={minutesOfDay}
          checking={checking}
          action={
            onRecheck && (
              <IconButton label="Check again what is posted today" disabled={checking} onClick={onRecheck}>
                <RefreshCw className={`h-4 w-4 ${checking ? "animate-spin" : ""}`} />
              </IconButton>
            )
          }
        />
      )}
      {nextDay && (
        <DayPanel
          {...common}
          key={`next-${nextDay.iso}`}
          title={`Can I skip ${days.next?.daysAway === 1 ? "tomorrow" : longDate(nextDay.iso)}?`}
          slots={slotsOf(nextDay, false)}
          footer={
            holidays.length > 0 &&
            `Before that: ${holidays.map((d) => `${d.name || "holiday"} on ${longDate(d.iso)}`).join(", ")}.`
          }
        />
      )}
    </>
  );
};
