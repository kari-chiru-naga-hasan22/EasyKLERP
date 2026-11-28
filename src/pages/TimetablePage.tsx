import React from "react";
import { Clock } from "lucide-react";
import { StatusBadge } from "@/components/StatusBadge";
import type { AttendanceSubject, TcbrMode, TimetableResponse } from "@/lib/types";

interface TimetablePageProps {
  timetable: TimetableResponse | null;
  subjects: AttendanceSubject[];
  tcbrMode: TcbrMode;
}

const DAYS = ["MON", "TUE", "WED", "THU", "FRI", "SAT"];

export const TimetablePage: React.FC<TimetablePageProps> = ({
  timetable,
  subjects,
  tcbrMode,
}) => {
  const attMap = new Map(subjects.map((s) => [s.course_code, s.modes[tcbrMode]]));

  if (!timetable) {
    return <div className="text-sm text-[#9B968E]">Loading timetable...</div>;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-[#F3F1EC]">
          Time Tables
        </h1>
        <p className="mt-1 text-xs text-[#9B968E]">
          Today&apos;s live timeline cross-referenced with subject attendance alongside your full
          Monday–Saturday schedule.
        </p>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Today's Timeline */}
        <section className="xl:col-span-4 rounded-xl border border-[#262523] bg-[#141413] p-5">
          <div className="flex items-center gap-2 mb-4">
            <Clock className="h-4 w-4 text-[#D97736]" />
            <h2 className="font-display text-base font-semibold text-[#F3F1EC]">
              Today ({timetable.today_day})
            </h2>
          </div>

          <div className="space-y-3">
            {timetable.today.map((slot, idx) => {
              const att = attMap.get(slot.course_code);
              return (
                <div
                  key={idx}
                  className="rounded-lg border border-[#262523] bg-[#0C0C0B] p-3.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs text-[#D97736] tabular-nums">
                      {slot.start_time} – {slot.end_time}
                    </span>
                    {att && <StatusBadge status={att.status} label={`${att.percentage}%`} />}
                  </div>
                  <div className="mt-1.5 text-sm font-semibold text-[#F3F1EC]">
                    {slot.course_name || slot.label}
                  </div>
                  <div className="mt-0.5 text-xs font-mono text-[#9B968E]">
                    {slot.course_code} {slot.room ? `· Room ${slot.room}` : ""} · P{slot.period_start}
                    {slot.period_end > slot.period_start ? `–P${slot.period_end}` : ""}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Weekly Grid */}
        <section className="xl:col-span-8 rounded-xl border border-[#262523] bg-[#141413] p-5 space-y-3">
          <h2 className="font-display text-base font-semibold text-[#F3F1EC]">
            Weekly Schedule (MON – SAT)
          </h2>

          <div className="space-y-3">
            {DAYS.map((day) => {
              const slots = timetable.weekly[day] || [];
              const isToday = day === timetable.today_day;
              return (
                <div
                  key={day}
                  className={`rounded-lg border p-3.5 ${
                    isToday
                      ? "border-[#D97736]/50 bg-[#D97736]/5"
                      : "border-[#262523] bg-[#0C0C0B]"
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-start gap-3">
                    <div className="w-16 shrink-0 font-mono text-xs font-bold text-[#D97736] pt-1">
                      {day} {isToday ? "●" : ""}
                    </div>
                    <div className="flex-1 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                      {slots.length === 0 ? (
                        <span className="text-xs text-[#6E6A63]">No classes</span>
                      ) : (
                        slots.map((slot, sIdx) => (
                          <div
                            key={sIdx}
                            className="rounded-lg border border-[#262523] bg-[#141413] p-2.5"
                          >
                            <div className="font-mono text-[11px] text-[#9B968E] tabular-nums">
                              {slot.start_time}–{slot.end_time}
                            </div>
                            <div className="mt-0.5 text-xs font-semibold text-[#F3F1EC] truncate">
                              {slot.label}
                            </div>
                            <div className="text-[11px] font-mono text-[#D97736]">
                              {slot.room || "Room TBD"}
                            </div>
                          </div>
                        ))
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
