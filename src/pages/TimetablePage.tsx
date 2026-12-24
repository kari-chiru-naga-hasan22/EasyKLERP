import React, { useEffect, useState } from "react";
import { WeekGrid } from "@/components/WeekGrid";
import { Button, PageTitle, Panel, Segmented, STATUS_TEXT } from "@/components/ui";
import { getAcademicCalendarConfig, type AcademicCalendarConfig } from "@/lib/academicCalendar";
import { hasClasses } from "@/lib/attendanceMath";
import { downloadTimetableIcs } from "@/lib/icsExport";
import { inferSlotLtps } from "@/lib/morningTriage";
import { compareSlots, formatSlotTime, getSlotTimeRange, resolveLiveOrNextClass } from "@/lib/periodTimings";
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
  const slotsOf = (d: Day) => [...(timetable.weekly[d] || [])].sort(compareSlots);
  const total = DAYS.reduce((sum, d) => sum + slotsOf(d).length, 0);

  const percentOf = (slot: TimetableSlot) => {
    const m = bySubject.get(slot.course_code.trim().toUpperCase());
    return m && hasClasses(m) ? { value: m.percentage, tone: STATUS_TEXT[m.status] } : null;
  };

  return (
    <div className="space-y-6 xl:space-y-4 xl:[&_.display]:text-[2.25rem] xl:[&_header_p]:mt-1 xl:[&_header_p]:text-sm">
      <PageTitle title="Timetable" note={`${plural(total, "class", "classes")} a week`}>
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
      </PageTitle>

      <div className="space-y-4 xl:hidden">
        <Segmented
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
              {slotsOf(day).map((slot, i) => {
                const { startTime, endTime } = getSlotTimeRange(slot);
                const percent = percentOf(slot);
                const isLive = day === today && live.state === "live" && live.slot === slot;
                return (
                  <li key={i} className={`flex gap-4 px-4 py-4 md:px-5 ${isLive ? "bg-accent/10" : ""}`}>
                    <p className="w-14 shrink-0 tabular-nums">
                      {startTime ? (
                        <>
                          <span className="block font-semibold">{startTime.replace(/^0/, "")}</span>
                          <span className="block text-sm text-ink-secondary">
                            <span className="sr-only">to </span>
                            {endTime.replace(/^0/, "")}
                          </span>
                        </>
                      ) : (
                        <span className="text-sm text-ink-secondary">{formatSlotTime(slot)}</span>
                      )}
                    </p>
                    <div className="min-w-0 flex-1">
                      <p className="font-medium [overflow-wrap:anywhere]">
                        {readableName(slot.course_name) || slot.course_code || slot.label}
                      </p>
                      <p className="mt-0.5 text-sm text-ink-secondary">
                        {isLive && <strong className="text-accent">Now, </strong>}
                        {classTypeName(inferSlotLtps(slot))}
                        {slot.room && `, room ${slot.room}`}
                      </p>
                    </div>
                    {percent && <span className={`figure shrink-0 text-lg ${percent.tone}`}>{percent.value}%</span>}
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
      </div>

      <WeekGrid
        className="hidden xl:block"
        days={DAYS.map((d) => ({ key: d, name: DAY_NAMES[d], isToday: d === today, slots: slotsOf(d) }))}
        liveSlot={(live.state === "live" && live.slot) || null}
        percentOf={percentOf}
      />
    </div>
  );
};
