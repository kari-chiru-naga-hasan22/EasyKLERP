import React, { useEffect, useState } from "react";
import { CalendarPlus, Check, Clock, Copy, Radio, Users } from "lucide-react";
import { StatusBadge } from "@/components/StatusBadge";
import { getAcademicCalendarConfig, type AcademicCalendarConfig } from "@/lib/academicCalendar";
import { hasClasses } from "@/lib/attendanceMath";
import { downloadTimetableIcs } from "@/lib/icsExport";
import { inferSlotLtps } from "@/lib/morningTriage";
import { resolveLiveOrNextClass } from "@/lib/periodTimings";
import { copyToClipboard, formatTodayTimetableWhatsApp } from "@/lib/whatsappCopy";
import type { AttendanceSubject, TcbrMode, TimetableResponse } from "@/lib/types";

interface TimetablePageProps {
  timetable: TimetableResponse | null;
  subjects: AttendanceSubject[];
  tcbrMode: TcbrMode;
  calendarConfig?: AcademicCalendarConfig;
  yearLabel?: string;
  semLabel?: string;
  onOpenFreeSlots?: () => void;
}

const DAYS = ["MON", "TUE", "WED", "THU", "FRI", "SAT"];

const LTPS_BADGE: Record<string, string> = {
  L: "border-emerald/40 bg-emerald/15 text-emerald",
  T: "border-brass/40 bg-brass/15 text-brass",
  P: "border-status-safe/40 bg-status-safe/15 text-status-safe",
  S: "border-hairline-strong bg-surface-2 text-ink-secondary",
};

export const TimetablePage: React.FC<TimetablePageProps> = ({
  timetable,
  subjects,
  tcbrMode,
  calendarConfig,
  yearLabel = "2026-2027",
  semLabel = "Even Sem",
  onOpenFreeSlots,
}) => {
  const [copiedWa, setCopiedWa] = useState(false);
  const initialDay = timetable?.today_day && DAYS.includes(timetable.today_day) ? timetable.today_day : "MON";
  const [selectedMobileDay, setSelectedMobileDay] = useState<string>(initialDay);

  useEffect(() => {
    if (timetable?.today_day && DAYS.includes(timetable.today_day)) {
      setSelectedMobileDay(timetable.today_day);
    }
  }, [timetable?.today_day]);

  const attMap = new Map(subjects.map((s) => [s.course_code, s.modes[tcbrMode]]));
  const activeCal =
    calendarConfig || getAcademicCalendarConfig(`${yearLabel}|${semLabel}`, "ug_sem_y3_y4");

  if (!timetable) {
    return (
      <div className="rounded-xl border border-hairline bg-surface-1 p-8 text-xs font-mono text-ink-secondary">
        Loading timetable...
      </div>
    );
  }

  const liveInfo = resolveLiveOrNextClass(timetable.weekly, new Date());
  const mobileDaySlots = timetable.weekly[selectedMobileDay] || [];

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-hairline">
        <div>
          <h2 className="font-display text-xl lg:text-2xl font-bold tracking-tight text-ink-primary">
            Timetable
          </h2>
          <p className="font-mono text-[11px] text-ink-muted mt-0.5">
            Today: <strong className="text-emerald">{timetable.today_day}</strong> · {timetable.today.length} classes
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {onOpenFreeSlots && (
            <button
              type="button"
              onClick={onOpenFreeSlots}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-brass/40 bg-brass/10 px-3 py-1.5 text-xs font-mono font-semibold text-brass hover:bg-brass/20 active:scale-95 transition-all"
            >
              <Users className="h-3.5 w-3.5" />
              <span>Free Slots</span>
            </button>
          )}
          <button
            type="button"
            onClick={async () => {
              const ok = await copyToClipboard(
                formatTodayTimetableWhatsApp(timetable.today_day, timetable.today)
              );
              if (ok) {
                setCopiedWa(true);
                setTimeout(() => setCopiedWa(false), 2000);
              }
            }}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-hairline bg-surface-1 px-3 py-1.5 text-xs font-mono font-semibold text-ink-primary hover:bg-surface-2 active:scale-95 transition-all"
            title="Copy today's timetable for WhatsApp"
          >
            {copiedWa ? <Check className="h-3.5 w-3.5 text-emerald" /> : <Copy className="h-3.5 w-3.5" />}
            <span>{copiedWa ? "Copied!" : "Copy Today"}</span>
          </button>
          <button
            type="button"
            onClick={() => downloadTimetableIcs(timetable, activeCal, yearLabel, semLabel)}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-emerald/40 bg-emerald/10 px-3 py-1.5 text-xs font-mono font-semibold text-emerald hover:bg-emerald/20 active:scale-95 transition-all"
            title="Download recurring .ics calendar with holiday & exam exclusions"
          >
            <CalendarPlus className="h-3.5 w-3.5" />
            <span>Export .ics</span>
          </button>
        </div>
      </div>

      {/* Mobile Day-Pill Selector + Vertical Timeline (<768px) */}
      <div className="md:hidden space-y-4">
        <div className="grid grid-cols-6 gap-1.5 rounded-xl border border-hairline bg-surface-1 p-1.5">
          {DAYS.map((day) => {
            const active = selectedMobileDay === day;
            const isToday = day === timetable.today_day;
            return (
              <button
                key={day}
                type="button"
                onClick={() => setSelectedMobileDay(day)}
                className={`flex min-h-[44px] flex-col items-center justify-center rounded-lg font-mono text-[11px] font-semibold transition-colors ${
                  active
                    ? "bg-emerald text-canvas font-bold"
                    : "text-ink-secondary hover:bg-surface-2"
                }`}
              >
                <span>{day}</span>
                {isToday && (
                  <span
                    className={`mt-0.5 h-1 w-1 rounded-full ${
                      active ? "bg-canvas" : "bg-emerald"
                    }`}
                  />
                )}
              </button>
            );
          })}
        </div>

        <section className="rounded-xl border border-hairline bg-surface-1 p-4 space-y-3">
          <div className="flex items-center justify-between pb-2.5 border-b border-hairline">
            <div className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-emerald" />
              <h3 className="font-display text-sm font-bold text-ink-primary">
                {selectedMobileDay}
                {selectedMobileDay === timetable.today_day ? " · Today" : ""}
              </h3>
            </div>
            <span className="font-mono text-[11px] text-ink-muted tabular-nums">
              {mobileDaySlots.length} {mobileDaySlots.length === 1 ? "class" : "classes"}
            </span>
          </div>

          {mobileDaySlots.length === 0 ? (
            <div className="py-6 text-center text-xs text-ink-muted">
              No classes scheduled on {selectedMobileDay}.
            </div>
          ) : (
            <div className="relative pl-4 border-l border-hairline-strong space-y-3">
              {mobileDaySlots.map((slot, idx) => {
                const att = attMap.get(slot.course_code);
                const ltps = inferSlotLtps(slot);
                const isLive =
                  selectedMobileDay === timetable.today_day &&
                  liveInfo.state === "live" &&
                  liveInfo.slot?.course_code === slot.course_code &&
                  liveInfo.slot?.period_start === slot.period_start;

                return (
                  <div
                    key={idx}
                    className={`relative rounded-xl border p-3.5 ${
                      isLive ? "border-emerald/55 bg-emerald/8" : "border-hairline bg-canvas"
                    }`}
                  >
                    <span
                      className={`absolute -left-[21px] top-4 h-2.5 w-2.5 rounded-full border-2 border-surface-1 ${
                        isLive ? "bg-emerald animate-pulse" : "bg-emerald"
                      }`}
                    />
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-semibold text-brass tabular-nums">
                        {slot.start_time} – {slot.end_time}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {isLive && (
                          <span className="inline-flex items-center gap-1 rounded border border-emerald/40 bg-emerald/15 px-1.5 py-0.5 font-mono text-[9px] font-bold text-emerald">
                            <Radio className="h-2.5 w-2.5 animate-pulse" />
                            LIVE
                          </span>
                        )}
                        <span
                          className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                            LTPS_BADGE[ltps] || LTPS_BADGE.S
                          }`}
                        >
                          {ltps}
                        </span>
                        {att && hasClasses(att) && (
                          <StatusBadge status={att.status} label={`${att.percentage}%`} />
                        )}
                      </div>
                    </div>
                    <div className="mt-1.5 text-sm font-semibold text-ink-primary">
                      {slot.course_name || slot.label}
                    </div>
                    <div className="mt-0.5 text-xs font-mono text-ink-muted tabular-nums">
                      {slot.course_code}
                      {slot.room ? ` · Room ${slot.room}` : ""} · P{slot.period_start}
                      {slot.period_end > slot.period_start ? `–P${slot.period_end}` : ""}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Desktop Today + Weekly Grid (>=768px) */}
      <div className="hidden md:grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Pinned Today's Schedule */}
        <section className="xl:col-span-4 xl:sticky xl:top-[76px] rounded-xl border border-hairline bg-surface-1 p-5">
          <div className="flex items-center justify-between pb-3 border-b border-hairline">
            <div className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-emerald" />
              <h2 className="font-display text-base font-semibold text-ink-primary">
                Today ({timetable.today_day})
              </h2>
            </div>
            <span className="font-mono text-[11px] text-ink-muted tabular-nums">
              {timetable.today.length} slots
            </span>
          </div>

          <div className="mt-4 relative pl-4 border-l border-hairline-strong space-y-3">
            {timetable.today.length === 0 ? (
              <div className="py-6 text-xs text-ink-muted">No classes scheduled today.</div>
            ) : (
              timetable.today.map((slot, idx) => {
                const att = attMap.get(slot.course_code);
                const ltps = inferSlotLtps(slot);
                return (
                  <div
                    key={idx}
                    className="relative rounded-lg border border-hairline bg-canvas p-3.5"
                  >
                    <span className="absolute -left-[21px] top-4 h-2.5 w-2.5 rounded-full border-2 border-surface-1 bg-emerald" />
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-semibold text-brass tabular-nums">
                        {slot.start_time} – {slot.end_time}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                            LTPS_BADGE[ltps] || LTPS_BADGE.S
                          }`}
                        >
                          {ltps}
                        </span>
                        {att && hasClasses(att) && (
                          <StatusBadge status={att.status} label={`${att.percentage}%`} />
                        )}
                      </div>
                    </div>
                    <div className="mt-1.5 text-sm font-semibold text-ink-primary">
                      {slot.course_name || slot.label}
                    </div>
                    <div className="mt-0.5 text-xs font-mono text-ink-secondary tabular-nums">
                      {slot.course_code} {slot.room ? `· Room ${slot.room}` : ""} · P
                      {slot.period_start}
                      {slot.period_end > slot.period_start ? `–P${slot.period_end}` : ""}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>

        {/* Horizontal Weekly Grid */}
        <section className="xl:col-span-8 rounded-xl border border-hairline bg-surface-1 p-5 space-y-3">
          <div className="flex items-center justify-between pb-3 border-b border-hairline">
            <h2 className="font-display text-base font-semibold text-ink-primary">
              Weekly Grid (MON – SAT)
            </h2>
            <div className="flex items-center gap-2 font-mono text-[10px]">
              {(["L", "T", "P", "S"] as const).map((k) => (
                <span key={k} className={`rounded border px-1.5 py-0.5 ${LTPS_BADGE[k]}`}>
                  {k}
                </span>
              ))}
            </div>
          </div>

          <div className="space-y-2.5">
            {DAYS.map((day) => {
              const slots = timetable.weekly[day] || [];
              const isToday = day === timetable.today_day;
              return (
                <div
                  key={day}
                  className={`rounded-lg border p-3.5 ${
                    isToday ? "border-emerald/50 bg-emerald/5" : "border-hairline bg-canvas"
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-start gap-3">
                    <div className="w-16 shrink-0 pt-1">
                      <span
                        className={`font-mono text-xs font-bold ${
                          isToday ? "text-emerald" : "text-brass"
                        }`}
                      >
                        {day}
                      </span>
                      {isToday && (
                        <div className="font-mono text-[9px] uppercase tracking-wider text-emerald">
                          Today
                        </div>
                      )}
                    </div>
                    <div className="flex-1 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                      {slots.length === 0 ? (
                        <span className="text-xs text-ink-muted py-1">No classes</span>
                      ) : (
                        slots.map((slot, sIdx) => {
                          const att = attMap.get(slot.course_code);
                          const ltps = inferSlotLtps(slot);
                          return (
                            <div
                              key={sIdx}
                              className="rounded-lg border border-hairline bg-surface-1 p-2.5 hover:border-hairline-strong transition-colors"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-mono text-[11px] text-ink-secondary tabular-nums">
                                  {slot.start_time}–{slot.end_time}
                                </span>
                                <span
                                  className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                                    LTPS_BADGE[ltps] || LTPS_BADGE.S
                                  }`}
                                >
                                  {ltps}
                                </span>
                              </div>
                              <div className="mt-1 text-xs font-semibold text-ink-primary truncate">
                                {slot.label}
                              </div>
                              <div className="mt-1 flex items-center justify-between gap-2">
                                <span className="text-[11px] font-mono text-brass truncate">
                                  {slot.room || "Room TBD"}
                                </span>
                                {att && hasClasses(att) && (
                                  <span className="font-mono text-[10px] text-ink-muted tabular-nums">
                                    {att.percentage}%
                                  </span>
                                )}
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
};
