import React, { useEffect, useState } from "react";
import { Button, PageTitle, Panel, Segmented, STATUS_TEXT } from "@/components/ui";
import { getAcademicCalendarConfig, type AcademicCalendarConfig } from "@/lib/academicCalendar";
import { hasClasses } from "@/lib/attendanceMath";
import { downloadTimetableIcs } from "@/lib/icsExport";
import { inferSlotLtps } from "@/lib/morningTriage";
import { compareSlots, formatSlotTime, resolveLiveOrNextClass } from "@/lib/periodTimings";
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

  const entry = (slot: TimetableSlot, d: Day) => {
    const m = bySubject.get(slot.course_code.trim().toUpperCase());
    const isLive = d === today && live.state === "live" && live.slot === slot;
    return (
      <>
        <p className="text-sm tabular-nums text-ink-secondary">
          {formatSlotTime(slot)}
          {isLive && <strong className="ml-2 text-accent">Now</strong>}
        </p>
        <p className="font-medium leading-snug [overflow-wrap:anywhere]">
          {readableName(slot.course_name) || slot.course_code || slot.label}
        </p>
        <p className="text-sm text-ink-secondary">
          {classTypeName(inferSlotLtps(slot))}
          {slot.room && <span className="whitespace-nowrap">, room {slot.room}</span>}
          {m && hasClasses(m) && (
            <span className={`ml-2 font-medium ${STATUS_TEXT[m.status]}`}>{m.percentage}%</span>
          )}
        </p>
      </>
    );
  };

  return (
    <div className="space-y-6">
      <PageTitle title="Timetable" note={`${plural(total, "class", "classes")} a week`}>
        {onOpenFreeSlots && <Button onClick={onOpenFreeSlots}>Free time with friends</Button>}
        <Button
          onClick={async () =>
            setCopied(await copyToClipboard(formatTodayTimetableWhatsApp(timetable.today_day, timetable.today)))
          }
        >
          {copied ? "Copied" : "Copy today for WhatsApp"}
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
          Add to my calendar
        </Button>
      </PageTitle>

      <div className="space-y-4 lg:hidden">
        <Segmented
          label="Day"
          value={day}
          options={DAYS.map((d) => ({ id: d, label: DAY_NAMES[d].slice(0, 3) }))}
          onChange={setDay}
        />
        <Panel flush title={`${DAY_NAMES[day]}${day === today ? ", today" : ""}`}>
          {slotsOf(day).length === 0 ? (
            <p className="border-t border-hairline px-4 py-6 text-sm text-ink-secondary">No classes.</p>
          ) : (
            <ul className="divide-y divide-hairline border-t border-hairline">
              {slotsOf(day).map((slot, i) => (
                <li key={i} className="px-4 py-3">
                  {entry(slot, day)}
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <div className="hidden overflow-hidden rounded-xl border border-hairline bg-surface-1 lg:grid lg:grid-cols-6">
        {DAYS.map((d) => (
          <section
            key={d}
            aria-label={DAY_NAMES[d]}
            className={`min-w-0 border-l border-hairline first:border-l-0 ${d === today ? "bg-surface-2/60" : ""}`}
          >
            <h2 className={`border-b px-3 py-3 font-semibold ${d === today ? "border-accent text-accent" : "border-hairline"}`}>
              {DAY_NAMES[d]}
            </h2>
            {slotsOf(d).length === 0 ? (
              <p className="px-3 py-3 text-sm text-ink-muted">No classes</p>
            ) : (
              <ul className="divide-y divide-hairline">
                {slotsOf(d).map((slot, i) => (
                  <li key={i} className="px-3 py-3">
                    {entry(slot, d)}
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>
    </div>
  );
};
