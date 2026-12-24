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
import { Button, Empty, IconButton, Meter, Panel, Segmented, STATUS_TEXT } from "./ui";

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

/** The classes of today or the next class day, and what skipping them would do. */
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
  const [picked, setPicked] = useState<"today" | "next" | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const todayIso = getIstTodayIso(now);
  const { minutesOfDay } = getIstDateParts(now);
  const days = useMemo(() => {
    const options = { classesCounted: subjects.some((s) => hasClasses(s.modes[tcbrMode])) };
    return { today: describeDay(calendar, todayIso, options), next: findNextClassDay(calendar, weekly, todayIso, options) };
  }, [calendar, weekly, todayIso, subjects, tcbrMode]);

  const planFor = (day: DayInfo, isToday: boolean) =>
    buildMorningTriagePlan(day.kind === "class" ? weekly : {}, subjects, tcbrMode, {
      now,
      showDay: { dayKey: day.dayKey, isToday },
      todayStatuses,
    });
  const todayPlan = planFor(days.today, true);
  const todayIsOver = todayPlan.slots.every((s) => s.isEnded);
  const showToday = !days.next || (picked ? picked === "today" : !todayIsOver);
  const day = showToday ? days.today : days.next!.day;
  const plan = showToday ? todayPlan : planFor(day, false);
  const nextLabel = days.next?.daysAway === 1 ? "Tomorrow" : days.next ? longDate(days.next.day.iso).split(" ")[0] : "";

  const open = plan.slots.filter((s) => s.matched && !s.isEnded && !isMarked(s));
  const chosen = open.filter((s) => selected.has(s.id));
  const impacts = simulateSelectedSlotsImpact(plan.slots, new Set(chosen.map((s) => s.id)), subjects, tcbrMode);
  const holidays = (days.next?.skipped || []).filter((d) => d.kind === "holiday" || d.kind === "exam");

  const toggle = (id: string) =>
    setSelected((before) => {
      const next = new Set(before);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const stateOf = (item: TriageSlotItem) => {
    if (item.postingState === "present") return { text: "Marked present", tone: "text-status-safe" };
    if (item.postingState === "absent") return { text: "Marked absent", tone: "text-status-danger" };
    if (item.isEnded) return { text: item.postingState === "not_posted" ? "Not posted yet" : "Over", tone: "text-ink-muted" };
    if (!item.matched) return { text: "No attendance data", tone: "text-ink-muted" };
    if (item.verdict === "safe") return { text: `Safe to skip, ${item.ifSkippedPct}%`, tone: "text-status-safe" };
    if (item.verdict === "condoned")
      return { text: `${item.ifSkippedPct}% if you skip`, tone: "text-status-warn" };
    return {
      text: item.started ? `Attend, ${item.ifSkippedPct}% if you skip` : "Attend, first class",
      tone: "text-status-danger",
    };
  };

  return (
    <Panel
      id="morning-triage-card"
      flush
      title={plan.slots.length ? `${plural(plan.slots.length, "class", "classes")} ${showToday ? "today" : `on ${longDate(day.iso)}`}` : "Classes"}
      note={open.length > 0 ? "Tick the classes you want to skip to see what it does to your attendance." : undefined}
      action={
        <div className="flex items-center gap-1">
          {days.next && (
            <Segmented
              label="Day"
              value={showToday ? "today" : "next"}
              options={[
                { id: "today", label: "Today" },
                { id: "next", label: nextLabel },
              ]}
              onChange={(next) => {
                setPicked(next);
                setSelected(new Set());
              }}
            />
          )}
          {showToday && onRecheck && plan.slots.length > 0 && (
            <IconButton label="Check today's register again" disabled={checking} onClick={onRecheck}>
              <RefreshCw className={`h-4 w-4 ${checking ? "animate-spin" : ""}`} />
            </IconButton>
          )}
        </div>
      }
    >
      {plan.slots.length === 0 ? (
        <Empty title={showToday ? "No classes today" : "No classes"}>
          {noClassReason(day)}
          {days.next && ` Next class day: ${longDate(days.next.day.iso)}.`}
        </Empty>
      ) : (
        <>
          <ul className="divide-y divide-hairline border-t border-hairline">
            {plan.slots.map((item) => {
              const state = stateOf(item);
              const canPick = open.includes(item);
              const startsIn = showToday && item.startMin >= 0 ? item.startMin - minutesOfDay : -1;
              return (
                <li key={item.id}>
                  <label
                    className={`flex items-start gap-3 px-4 py-3 md:px-5 ${canPick ? "cursor-pointer hover:bg-surface-2/50" : ""}`}
                  >
                    <input
                      type="checkbox"
                      className="mt-1 h-[18px] w-[18px] shrink-0 accent-accent disabled:opacity-30"
                      disabled={!canPick}
                      checked={canPick && selected.has(item.id)}
                      onChange={() => toggle(item.id)}
                      aria-label={`Skip ${readableName(item.courseName)}`}
                    />
                    <span className="grid min-w-0 flex-1 gap-x-4 gap-y-0.5 sm:grid-cols-[8.5rem_minmax(0,1fr)_auto]">
                      <span className="text-sm tabular-nums text-ink-secondary">
                        {formatSlotTime(item.slot)}
                        {item.isLive && <strong className="block text-accent">Now</strong>}
                        {startsIn > 0 && startsIn <= 90 && (
                          <strong className="block text-ink-primary">in {startsIn} min</strong>
                        )}
                      </span>
                      <span className="min-w-0">
                        <span className="block font-medium text-ink-primary">{readableName(item.courseName)}</span>
                        <span className="block text-sm text-ink-secondary">
                          {classTypeName(item.ltps)}
                          {item.slot.room ? `, room ${item.slot.room}` : ""}
                        </span>
                      </span>
                      <span className={`text-sm font-medium sm:text-right ${state.tone}`}>{state.text}</span>
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>

          {open.length > 1 && (
            <div className="border-t border-hairline px-2 py-1 md:px-3">
              <Button
                look="quiet"
                onClick={() => setSelected(chosen.length === open.length ? new Set() : new Set(open.map((s) => s.id)))}
              >
                {chosen.length === open.length ? "Clear selection" : showToday ? "Skip the rest of the day" : "Skip the whole day"}
              </Button>
            </div>
          )}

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
        </>
      )}
      {!showToday && holidays.length > 0 && (
        <p className="border-t border-hairline px-4 py-3 text-sm text-ink-secondary md:px-5">
          Before that: {holidays.map((d) => `${d.name || "holiday"} on ${longDate(d.iso)}`).join(", ")}.
        </p>
      )}
    </Panel>
  );
};
