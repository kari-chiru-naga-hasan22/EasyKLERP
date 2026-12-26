import React, { useLayoutEffect, useRef, useState } from "react";
import { Button, Dialog } from "@/components/ui";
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
const BELOW = 12;
/** Under this attendance the class shows its percentage. The rest is one click away. */
const LOW = 85;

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
  const [opened, setOpened] = useState<{ day: string; slot: TimetableSlot } | null>(null);
  // A day without classes gives its room to the others
  const columns = {
    gridTemplateColumns: `3.25rem ${days.map((d) => (d.slots.length > 0 ? "minmax(0,1fr)" : "minmax(0,0.4fr)")).join(" ")}`,
  };
  const [gridRef, room] = useRoomBelow();
  const pxPerMin = Math.min(MAX_PX_PER_MIN, Math.max(MIN_PX_PER_MIN, room / (to - from || 1)));
  const y = (min: number) => (min - from) * pxPerMin;

  // The scale shows when classes start. Starts too close together would print over each other.
  const starts = [...new Set(all.map((p) => p.startMin))]
    .sort((a, b) => a - b)
    .filter((min, i, list) => i === 0 || y(min) - y(list[i - 1]) >= 18);
  const untimed = placed.flatMap((p, i) => p.untimed.map((slot) => ({ day: days[i].name, slot })));

  const block = ({ slot, startMin, endMin, lane, lanes }: PlacedSlot, key: number, day: string) => {
    const percent = percentOf(slot);
    const isLive = slot === liveSlot;
    const height = Math.max((endMin - startMin) * pxPerMin - 5, 24);
    const twoLines = height >= 64;
    const oneRow = height < 34;
    const low = percent && percent.value < LOW;
    const name = readableName(slot.course_name) || slot.course_code || slot.label;
    const soft = isLive ? "" : "text-ink-secondary";
    return (
      <li
        key={key}
        className="absolute"
        style={{
          top: y(startMin) + 2,
          height,
          left: `calc(${(lane / lanes) * 100}% + 5px)`,
          width: `calc(${100 / lanes}% - 10px)`,
        }}
      >
        <button
          type="button"
          onClick={() => setOpened({ day, slot })}
          title={`${name}, ${formatSlotTime(slot)}`}
          className={`flex h-full w-full overflow-hidden rounded-lg px-3 text-left text-xs leading-[1.25] transition-shadow hover:ring-2 hover:ring-accent ${
            oneRow ? "items-center gap-2" : `flex-col justify-between ${twoLines ? "py-2.5" : height < 46 ? "py-0.5" : "py-1.5"}`
          } ${isLive ? "bg-accent text-accent-fg" : "bg-surface-1 shadow-[0_1px_2px_rgb(0_0_0/0.06)] dark:bg-surface-2"}`}
        >
          <span className={`font-semibold ${oneRow ? "min-w-0 flex-1 truncate" : twoLines ? "line-clamp-2" : "w-full truncate"}`}>
            {name}
          </span>
          <span className="sr-only">
            , {formatSlotTime(slot)}
            {isLive && ", now"},{" "}
          </span>
          <span className={`flex items-end justify-between gap-2 ${oneRow ? "max-w-[50%] shrink-0" : "w-full"} ${soft}`}>
            <span className="truncate">{slot.room || classTypeName(inferSlotLtps(slot))}</span>
            {low && !oneRow && (
              <span className={`shrink-0 font-semibold tabular-nums ${isLive ? "" : percent.tone}`}>{percent.value}%</span>
            )}
          </span>
        </button>
      </li>
    );
  };

  return (
    <div data-week className={className}>
      <div>
        <div className="grid pb-2" style={columns}>
          <span />
          {days.map((d) => (
            <h2 key={d.key} className={`px-3 text-sm font-medium ${d.isToday ? "text-accent" : d.slots.length === 0 ? "text-ink-muted" : ""}`}>
              {d.slots.length > 0 ? d.name : <abbr title={`${d.name}, no classes`} className="no-underline">{d.name.slice(0, 3)}</abbr>}
              {d.isToday && <span className="sr-only">, today</span>}
            </h2>
          ))}
        </div>
        {all.length === 0 ? (
          <p className="px-4 py-6 text-sm text-ink-secondary">No classes with a known time.</p>
        ) : (
          <div ref={gridRef} className="relative grid" style={{ ...columns, height: y(to) }}>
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
              <ul key={d.key} aria-label={d.name} className={`relative ${d.isToday ? "rounded-xl bg-accent/[0.08]" : ""}`}>
                {placed[i].timed.map((p, n) => block(p, n, d.name))}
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
      {opened && <SlotDialog {...opened} percent={percentOf(opened.slot)} onClose={() => setOpened(null)} />}
    </div>
  );
};

const SlotDialog: React.FC<{
  day: string;
  slot: TimetableSlot;
  percent: { value: number; tone: string } | null;
  onClose: () => void;
}> = ({ day, slot, percent, onClose }) => {
  const rows: [string, React.ReactNode][] = [
    ["Time", `${day}, ${formatSlotTime(slot)}`],
    ["Room", slot.room || "Not given"],
    ["Class", classTypeName(inferSlotLtps(slot))],
    ["Attendance", percent ? <strong className={percent.tone}>{percent.value}%</strong> : "No class counted yet"],
  ];
  return (
    <Dialog
      title={readableName(slot.course_name) || slot.course_code || slot.label}
      note={slot.course_code}
      size="sm"
      onClose={onClose}
      footer={<Button onClick={onClose}>Close</Button>}
    >
      <dl className="divide-y divide-hairline">
        {rows.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-6 py-3 first:pt-0 last:pb-0">
            <dt className="text-ink-secondary">{label}</dt>
            <dd className="text-right tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
    </Dialog>
  );
};
