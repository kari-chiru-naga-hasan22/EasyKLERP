import React from "react";
import { inferSlotLtps } from "@/lib/morningTriage";
import { formatSlotTime, getSlotTimeRange } from "@/lib/periodTimings";
import { classTypeName, readableName } from "@/lib/text";
import type { TimetableSlot } from "@/lib/types";
import { layoutDay, type PlacedSlot } from "@/lib/weekLayout";

interface WeekGridProps {
  days: { key: string; name: string; isToday: boolean; slots: TimetableSlot[] }[];
  liveSlot: TimetableSlot | null;
  percentOf: (slot: TimetableSlot) => { value: number; tone: string } | null;
  className?: string;
}

const PX_PER_MIN = 1.4;
const COLUMNS = "grid grid-cols-[3.75rem_repeat(6,minmax(0,1fr))]";

/** The week on a time scale, so free hours are visible as empty space. */
export const WeekGrid: React.FC<WeekGridProps> = ({ days, liveSlot, percentOf, className = "" }) => {
  const placed = days.map((d) => layoutDay(d.slots));
  const all = placed.flatMap((p) => p.timed);
  const from = Math.min(...all.map((p) => p.startMin));
  const to = Math.max(...all.map((p) => p.endMin));
  const y = (min: number) => (min - from) * PX_PER_MIN;

  // The scale shows when classes start. Starts too close together would print over each other.
  const starts = [...new Set(all.map((p) => p.startMin))]
    .sort((a, b) => a - b)
    .filter((min, i, list) => i === 0 || y(min) - y(list[i - 1]) >= 18);
  const untimed = placed.flatMap((p, i) => p.untimed.map((slot) => ({ day: days[i].name, slot })));

  const block = ({ slot, startMin, endMin, lane, lanes }: PlacedSlot, key: number, isToday: boolean) => {
    const percent = percentOf(slot);
    const isLive = slot === liveSlot;
    const tall = endMin - startMin >= 80;
    const name = readableName(slot.course_name) || slot.course_code || slot.label;
    const soft = isLive ? "" : "text-ink-secondary";
    return (
      <li
        key={key}
        title={`${name}, ${formatSlotTime(slot)}`}
        className={`absolute flex flex-col overflow-hidden rounded-lg px-2.5 py-1.5 text-xs ${
          isLive ? "bg-accent text-accent-fg" : isToday ? "tint-accent" : "bg-surface-2"
        }`}
        style={{
          top: y(startMin) + 1,
          height: Math.max((endMin - startMin) * PX_PER_MIN - 3, 24),
          left: `calc(${(lane / lanes) * 100}% + 4px)`,
          width: `calc(${100 / lanes}% - 8px)`,
        }}
      >
        <p className={tall ? `tabular-nums ${soft}` : "sr-only"}>
          {formatSlotTime(slot)}
          {isLive && ", now"}
        </p>
        <p className={`font-semibold ${tall ? "line-clamp-3" : "line-clamp-2"}`}>{name}</p>
        <p className={`mt-auto flex items-end justify-between gap-2 ${soft}`}>
          <span className={tall ? "min-w-0" : "truncate"}>
            {classTypeName(inferSlotLtps(slot))}
            {slot.room && `, ${slot.room}`}
          </span>
          {percent && (
            <span className={`shrink-0 font-semibold tabular-nums ${isLive ? "" : percent.tone}`}>{percent.value}%</span>
          )}
        </p>
      </li>
    );
  };

  return (
    <div className={className}>
      <div className="overflow-hidden rounded-xl border border-hairline bg-surface-1">
        <div className={`${COLUMNS} border-b border-hairline`}>
          <span />
          {days.map((d) => (
            <h2 key={d.key} className={`px-3 py-3 text-sm font-semibold ${d.isToday ? "text-accent" : ""}`}>
              {d.name}
              {d.isToday && <span className="font-normal">, today</span>}
            </h2>
          ))}
        </div>
        {all.length === 0 ? (
          <p className="px-4 py-6 text-sm text-ink-secondary">No classes with a known time.</p>
        ) : (
          <div className={`${COLUMNS} relative my-3`} style={{ height: y(to) }}>
            {starts.map((min) => (
              <div
                key={min}
                aria-hidden
                className="absolute inset-x-0 border-t border-hairline"
                style={{ top: y(min) }}
              >
                <span className="absolute left-3 top-1 text-xs tabular-nums text-ink-secondary">
                  {Math.floor(min / 60)}:{String(min % 60).padStart(2, "0")}
                </span>
              </div>
            ))}
            <span />
            {days.map((d, i) => (
              <ul key={d.key} aria-label={d.name} className="relative">
                {placed[i].timed.map((p, n) => block(p, n, d.isToday))}
              </ul>
            ))}
          </div>
        )}
      </div>
      {untimed.length > 0 && (
        <ul className="mt-3 space-y-1 text-sm text-ink-secondary">
          {untimed.map(({ day, slot }, i) => (
            <li key={i}>
              {day}, {formatSlotTime(slot).toLowerCase()}: {readableName(slot.course_name) || slot.course_code}
              {slot.room && `, room ${slot.room}`}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
