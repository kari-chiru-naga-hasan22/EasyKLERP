import React, { useMemo, useState } from "react";
import { RefreshCw } from "lucide-react";
import type { AcademicCalendarConfig } from "@/lib/academicCalendar";
import { getAttendanceStatus, hasClasses } from "@/lib/attendanceMath";
import { describeDay, findNextClassDay, type DayInfo } from "@/lib/dayPlan";
import { buildMorningTriagePlan, simulateSelectedSlotsImpact, type TriageSlotItem } from "@/lib/morningTriage";
import { formatSlotTime, getIstDateParts } from "@/lib/periodTimings";
import { resolveTimetableMeta } from "@/lib/timetableMeta";
import { getIstTodayIso } from "@/lib/semesterEngine";
import { classTypeName, longDate, plural, readableName } from "@/lib/text";
import type { AttendanceSubject, TcbrMode, TimetableSlot, TodayHourStatus } from "@/lib/types";
import { Button, IconButton, Meter, STATUS_TEXT } from "./ui";

interface MorningTriageCardProps {
  weekly?: Record<string, TimetableSlot[]>;
  subjects: AttendanceSubject[];
  tcbrMode: TcbrMode;
  calendar?: AcademicCalendarConfig | null;
  now: Date;
  todayStatuses?: Record<string, TodayHourStatus[] | null>;
  checking?: boolean;
  onRecheck?: () => void;
  /** Stands beside today on wide screens. */
  aside?: React.ReactNode;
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
  /** Today stands on black with the ID card beside it, the next day lies open on the page. */
  lead?: boolean;
  aside?: React.ReactNode;
}

/** The answer in one line. */
function headline(open: number, safe: number, attend: number, total: number, isToday: boolean): string {
  const day = isToday ? "today" : "that day";
  if (open === 0) return isToday ? `${plural(total, "class", "classes")} today` : plural(total, "class", "classes");
  if (attend === open) return open === 1 ? "Attend this one" : `Attend all ${open}`;
  if (safe === open) return open === 1 ? "1 class, safe to skip" : `All ${open} are safe to skip`;
  if (safe === 0) return `Better not to skip ${day}`;
  return `${safe} of ${open} safe to skip`;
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
  lead = false,
  aside,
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
    ended > 0 && unread < ended && `Attendance is posted for ${count(isMarked)} of ${plural(ended, "finished class", "finished classes")}.`,
    middle > 0 && `${plural(middle, "class", "classes")} would take you below 85%.`,
    attend > 0 && attend < open.length && `${plural(attend, "class", "classes")} you should attend.`,
    open.length > 1 && "Each class is counted on its own. Tick several to see them together.",
  ]
    .filter(Boolean)
    .join(" ");

  const toggle = (slotId: string) =>
    setSelected((before) => {
      const next = new Set(before);
      if (!next.delete(slotId)) next.add(slotId);
      return next;
    });

  return (
    <section id={id} className={lead ? "slab slab-lit flex gap-10 overflow-hidden rounded-2xl px-4 md:px-8" : "panel px-4 pb-1 pt-5 md:px-6 md:pt-6"}>
      <div className={`min-w-0 flex-1 ${lead ? "py-6 md:py-8" : ""}`}>
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4 pb-5">
          <div className="min-w-0">
            <h2 className={lead ? "text-base text-ink-secondary" : "section-title"}>{title}</h2>
            <p className={lead ? "display mt-2" : `mt-1.5 font-medium ${open.length > 0 && safe === open.length ? "text-status-safe" : ""}`}>
              {headline(open.length, safe, attend, slots.length, isToday)}
            </p>
            {note && <p className="mt-3 max-w-[60ch] text-sm text-ink-secondary">{note}</p>}
          </div>
          <div className="flex items-center gap-1">
            {open.length > 1 && (
              <Button
                look={lead ? "primary" : "secondary"}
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
        </div>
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
                  <span className="block text-lg font-medium tracking-[-0.015em] text-ink-primary">{readableName(item.courseName)}</span>
                  <span className="block text-sm text-ink-secondary">
                    {classTypeName(item.ltps)}
                    {(() => {
                      const meta = resolveTimetableMeta(item.slot, subjects);
                      return [
                        meta.displaySection ? ` · ${meta.displaySection}` : "",
                        item.periods > 1 ? `, ${item.periods} hours` : "",
                        item.slot.room ? `, room ${item.slot.room}` : "",
                      ].join("");
                    })()}
                  </span>
                  {(() => {
                    const fac = resolveTimetableMeta(item.slot, subjects).facultyName;
                    return fac ? (
                      <span className="block truncate text-xs text-ink-muted">
                        {readableName(fac)}
                      </span>
                    ) : null;
                  })()}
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
          const rowClass = "flex items-start gap-3 py-4 sm:items-center";
          return (
            <li key={item.id}>
              {canPick ? (
                <label className={`${rowClass} cursor-pointer`}>{row}</label>
              ) : (
                <div className={rowClass}>{row}</div>
              )}
            </li>
          );
        })}
      </ul>

      {impacts.length > 0 && (
        <div className="space-y-4 border-t border-hairline-strong py-5" aria-live="polite">
          <p className="text-lg font-medium">If you skip {plural(chosen.length, "class", "classes")}</p>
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
      {footer && <p className="border-t border-hairline py-3 text-sm text-ink-secondary">{footer}</p>}
      </div>
      {aside && <div className="hidden shrink-0 pb-10 lg:block">{aside}</div>}
    </section>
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
  aside,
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
        <section className="slab slab-lit flex gap-10 lg:min-h-[260px] overflow-hidden rounded-2xl px-4 md:px-8">
          <div className="flex-1 self-end py-6 md:py-8">
            <h2 className="display">No classes today</h2>
            <p className="mt-3 text-ink-secondary">{noClassReason(days.today)}</p>
          </div>
          {aside && <div className="hidden shrink-0 pb-10 lg:block">{aside}</div>}
        </section>
      ) : (
        <DayPanel
          {...common}
          key={todayIso}
          lead
          aside={aside}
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
