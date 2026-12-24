import React, { useLayoutEffect, useRef, useState } from "react";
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

/** Below this a one-hour class could not show its name and room. */
const MIN_PX_PER_MIN = 0.66;
const MAX_PX_PER_MIN = 1.4;
/** Space kept free under the table. */
const BELOW = 16;
const COLUMNS = "grid grid-cols-[3.75rem_repeat(6,minmax(0,1fr))]";

/** The height left on the screen for the element, with what follows it (classes without a time) kept in view. */
function useRoomBelow() {
  const ref = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(0);
  useLayoutEffect(() => {
    const measure = () => {
      if (!ref.current?.offsetParent) return; // Hidden on phones
      const grid = ref.current.getBoundingClientRect();
      const end = ref.current.closest("[data-week]")?.getBoundingClientRect().bottom ?? grid.bottom;
      setRoom(window.innerHeight - (grid.top + window.scrollY) - (end - grid.bottom) - BELOW);
    };
    measure();
    window.addEventListener("resize", measure);
    // Notices above the table and late fonts move it
    const observer = new ResizeObserver(measure);
    observer.observe(document.body);
    return () => {
      window.removeEventListener("resize", measure);
      observer.disconnect();
    };
  }, []);
  return [ref, room] as const;
}

/** The week on a time scale, so free hours are visible as empty space. It fills the screen without scrolling. */
export const WeekGrid: React.FC<WeekGridProps> = ({ days, liveSlot, percentOf, className = "" }) => {
  const placed = days.map((d) => layoutDay(d.slots));
  const all = placed.flatMap((p) => p.timed);
  const from = Math.min(...all.map((p) => p.startMin));
  const to = Math.max(...all.map((p) => p.endMin));
  const [gridRef, room] = useRoomBelow();
  const pxPerMin = Math.min(MAX_PX_PER_MIN, Math.max(MIN_PX_PER_MIN, room / (to - from || 1)));
  const y = (min: number) => (min - from) * pxPerMin;

  // The scale shows when classes start. Starts too close together would print over each other.
  const starts = [...new Set(all.map((p) => p.startMin))]
    .sort((a, b) => a - b)
    .filter((min, i, list) => i === 0 || y(min) - y(list[i - 1]) >= 18);
  const untimed = placed.flatMap((p, i) => p.untimed.map((slot) => ({ day: days[i].name, slot })));

  const block = ({ slot, startMin, endMin, lane, lanes }: PlacedSlot, key: number, isToday: boolean) => {
    const percent = percentOf(slot);
    const isLive = slot === liveSlot;
    const height = Math.max((endMin - startMin) * pxPerMin - 3, 24);
    const tall = height >= 82;
    const nameLines = height >= 58 ? "line-clamp-2" : "truncate";
    const name = readableName(slot.course_name) || slot.course_code || slot.label;
    const soft = isLive ? "" : "text-ink-secondary";
    return (
      <li
        key={key}
        title={`${name}, ${formatSlotTime(slot)}`}
        className={`absolute flex flex-col overflow-hidden rounded-lg px-2.5 text-xs leading-[1.25] ${tall ? "py-2" : height < 40 ? "justify-center py-0" : "py-1"} ${
          isLive ? "bg-accent text-accent-fg" : isToday ? "slab" : "bg-surface-1 dark:bg-surface-2"
        }`}
        style={{
          top: y(startMin) + 1,
          height,
          left: `calc(${(lane / lanes) * 100}% + 4px)`,
          width: `calc(${100 / lanes}% - 8px)`,
        }}
      >
        <p className={tall ? `tabular-nums ${soft}` : "sr-only"}>
          {formatSlotTime(slot)}
          {isLive && ", now"}
        </p>
        <p className={`shrink-0 font-semibold ${nameLines}`}>{name}</p>
        <p className={`flex items-end justify-between gap-2 ${height < 40 ? "" : "mt-auto"} ${soft}`}>
          <span className="truncate">
            {/* The room first: on a narrow column the end is cut */}
            {[slot.room, classTypeName(inferSlotLtps(slot))].filter(Boolean).join(", ")}
          </span>
          {percent && (
            <span className={`shrink-0 font-semibold tabular-nums ${isLive ? "" : percent.tone}`}>{percent.value}%</span>
          )}
        </p>
      </li>
    );
  };

  return (
    <div data-week className={className}>
      <div>
        <div className={`${COLUMNS} border-b border-hairline`}>
          <span />
          {days.map((d) => (
            <h2 key={d.key} className={`px-3 pb-2 text-lg font-medium tracking-[-0.02em] ${d.isToday ? "text-accent" : ""}`}>
              {d.name}
              {d.isToday && <span className="sr-only">, today</span>}
            </h2>
          ))}
        </div>
        {all.length === 0 ? (
          <p className="px-4 py-6 text-sm text-ink-secondary">No classes with a known time.</p>
        ) : (
          <div ref={gridRef} className={`${COLUMNS} relative mt-2`} style={{ height: y(to) }}>
            {starts.map((min) => (
              <div
                key={min}
                aria-hidden
                className="absolute inset-x-0 border-t border-hairline"
                style={{ top: y(min) }}
              >
                <span className="absolute left-0 top-1 text-xs tabular-nums text-ink-secondary">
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
