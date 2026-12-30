import React, { useEffect, useState } from "react";
import { WeekGrid } from "@/components/WeekGrid";
import { Button, PageTitle, Panel, Segmented, STATUS_TEXT } from "@/components/ui";
import { getAcademicCalendarConfig, type AcademicCalendarConfig } from "@/lib/academicCalendar";
import { hasClasses } from "@/lib/attendanceMath";
import { downloadTimetableIcs } from "@/lib/icsExport";
import { inferSlotLtps } from "@/lib/morningTriage";
import { resolveTimetableMeta } from "@/lib/timetableMeta";
import {
  compareSlots,
  detectLunchPeriod,
  filterCanonicalSlots,
  formatPeriodTag,
  formatSlotTime,
  getSlotTimeRange,
  LUNCH_WINDOWS,
  resolveLiveOrNextClass,
} from "@/lib/periodTimings";
import { classTypeName, plural, readableName } from "@/lib/text";
import { copyToClipboard, formatTodayTimetableWhatsApp } from "@/lib/whatsappCopy";
import type { AttendanceSubject, TcbrMode, TimetableResponse, TimetableSlot } from "@/lib/types";

interface TimetablePageProps {
  timetable: TimetableResponse | null;
  subjects: AttendanceSubject[];
  tcbrMode: TcbrMode;
  calendarConfig?: AcademicCalendarConfig;
  yearLabel?: string;
  semLabel?: string;
  onOpenFreeSlots?: () => void;
}

const DAYS = ["MON", "TUE", "WED", "THU", "FRI", "SAT"] as const;
type Day = (typeof DAYS)[number];
const DAY_NAMES: Record<Day, string> = {
  MON: "Monday",
  TUE: "Tuesday",
  WED: "Wednesday",
  THU: "Thursday",
  FRI: "Friday",
  SAT: "Saturday",
};
/** "9:20 to 15:30", so a day can be judged at a glance. */
function dayNote(slots: TimetableSlot[]): string | undefined {
  const times = slots.map(getSlotTimeRange).filter((t) => t.startMin >= 0 && t.endMin >= 0);
  if (times.length === 0) return undefined;
  const last = times.reduce((a, b) => (b.endMin > a.endMin ? b : a));
  return `${plural(slots.length, "class", "classes")}, ${times[0].startTime.replace(/^0/, "")} to ${last.endTime.replace(/^0/, "")}`;
}
const isDay = (value?: string): value is Day => DAYS.includes(value as Day);

export const TimetablePage: React.FC<TimetablePageProps> = ({
  timetable,
  subjects,
  tcbrMode,
  calendarConfig,
  yearLabel = "",
  semLabel = "",
  onOpenFreeSlots,
}) => {
  const today = timetable?.today_day;
  const [day, setDay] = useState<Day>(isDay(today) ? today : "MON");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (isDay(today)) setDay(today);
  }, [today]);

  if (!timetable) return <p className="text-sm text-ink-secondary">Loading your timetable</p>;

  const live = resolveLiveOrNextClass(timetable.weekly, new Date());
  const bySubject = new Map(subjects.map((s) => [s.course_code.trim().toUpperCase(), s.modes[tcbrMode]]));
  const lunchPeriod = detectLunchPeriod(timetable.weekly);
  const slotsOf = (d: Day) => filterCanonicalSlots(timetable.weekly[d]).sort(compareSlots);
  const total = DAYS.reduce((sum, d) => sum + slotsOf(d).length, 0);

  const percentOf = (slot: TimetableSlot) => {
    const m = bySubject.get(slot.course_code.trim().toUpperCase());
    return m && hasClasses(m) ? { value: m.percentage, tone: STATUS_TEXT[m.status] } : null;
  };
  const metaOf = (slot: TimetableSlot) => resolveTimetableMeta(slot, subjects);

  const actions = (
    <>
        {onOpenFreeSlots && <Button onClick={onOpenFreeSlots}>Free time with friends</Button>}
        <Button
          onClick={async () =>
            setCopied(await copyToClipboard(formatTodayTimetableWhatsApp(timetable.today_day, timetable.today)))
          }
        >
          {copied ? "Copied" : "Copy today"}
        </Button>
        <Button
          onClick={() =>
            downloadTimetableIcs(
              timetable,
              calendarConfig || getAcademicCalendarConfig(`${yearLabel}|${semLabel}`, "ug_sem_y3_y4"),
              yearLabel,
              semLabel
            )
          }
        >
          Add to calendar
        </Button>
    </>
  );

  return (
    <div className="space-y-5 xl:space-y-3 xl:[&_header>div:first-child]:flex xl:[&_header>div:first-child]:items-baseline xl:[&_header>div:first-child]:gap-3 xl:[&_header]:items-center xl:[&_header_h1]:text-2xl xl:[&_header_p]:mt-0 xl:[&_header_p]:text-sm">
      <PageTitle title="Timetable" note={`${plural(total, "class", "classes")} a week`}>
        <div className="hidden gap-2 xl:flex">{actions}</div>
      </PageTitle>

      <div className="space-y-4 xl:hidden">
        <Segmented
          fill
          label="Day"
          value={day}
          options={DAYS.map((d) => ({ id: d, label: DAY_NAMES[d].slice(0, 3) }))}
          onChange={setDay}
        />
        <Panel flush title={`${DAY_NAMES[day]}${day === today ? ", today" : ""}`} note={dayNote(slotsOf(day))}>
          {slotsOf(day).length === 0 ? (
            <p className="border-t border-hairline px-4 py-6 text-sm text-ink-secondary">No classes.</p>
          ) : (
            <ul className="divide-y divide-hairline border-t border-hairline">
              {slotsOf(day).map((slot, i, list) => {
                const { startTime, endTime } = getSlotTimeRange(slot);
                const percent = percentOf(slot);
                const isLive = day === today && live.state === "live" && live.slot === slot;
                const pTag = formatPeriodTag(slot);
                const prev = i > 0 ? list[i - 1] : null;
                const gap = prev ? getSlotTimeRange(slot).startMin - getSlotTimeRange(prev).endMin : 0;
                const hasLunch =
                  prev && lunchPeriod !== null && prev.period_end < lunchPeriod && slot.period_start > lunchPeriod;
                // One line for the whole gap, short breaks need none
                const free = hasLunch
                  ? LUNCH_WINDOWS[lunchPeriod].label
                  : gap >= 30
                    ? `Free for ${[gap >= 60 && `${Math.floor(gap / 60)} h`, gap % 60 > 0 && `${gap % 60} min`].filter(Boolean).join(" ")}`
                    : "";
                return (
                  <React.Fragment key={i}>
                    {free && (
                      <li className="bg-surface-2/50 px-4 py-2 text-sm tabular-nums text-ink-secondary md:px-5">{free}</li>
                    )}
                    <li className={`flex gap-3.5 px-4 py-3.5 md:px-5 ${isLive ? "bg-accent/10" : ""}`}>
                      <p className="w-14 shrink-0 tabular-nums leading-tight">
                        {startTime ? (
                          <>
                            <span className="block text-sm font-semibold">{startTime}</span>
                            <span className="block text-xs text-ink-secondary">
                              <span className="sr-only">to </span>
                              {endTime}
                            </span>
                            {pTag && (
                              <span className="mt-0.5 block text-xs text-ink-muted">
                                {pTag}
                              </span>
                            )}
                          </>
                        ) : (
                          <span className="text-sm text-ink-secondary">{formatSlotTime(slot)}</span>
                        )}
                      </p>
                      <div className="min-w-0 flex-1">
                        <p className="font-medium [overflow-wrap:anywhere]">
                          {readableName(slot.course_name) || slot.course_code || slot.label}
                        </p>
                        <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-sm text-ink-secondary">
                          {isLive && <strong className="text-accent">Now,</strong>}
                          <span>{classTypeName(inferSlotLtps(slot))}</span>
                          {metaOf(slot).displaySection && (
                            <span className="rounded bg-surface-2 px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-ink-primary">
                              {metaOf(slot).displaySection}
                            </span>
                          )}
                          {slot.room && <span>room {slot.room}</span>}
                        </p>
                        {metaOf(slot).facultyName && (
                          <p className="mt-0.5 truncate text-xs text-ink-muted">
                            {readableName(metaOf(slot).facultyName)}
                          </p>
                        )}
                      </div>
                      {percent && <span className={`figure shrink-0 text-lg ${percent.tone}`}>{percent.value}%</span>}
                    </li>
                  </React.Fragment>
                );
              })}
            </ul>
          )}
        </Panel>
        <div className="flex flex-wrap gap-2">{actions}</div>
      </div>

      <WeekGrid
        className="hidden xl:block"
        days={DAYS.map((d) => ({ key: d, name: DAY_NAMES[d], isToday: d === today, slots: slotsOf(d) }))}
        liveSlot={(live.state === "live" && live.slot) || null}
        percentOf={percentOf}
        metaOf={metaOf}
        lunchPeriod={lunchPeriod}
      />
    </div>
  );
};
