import React, { useLayoutEffect, useRef, useState } from "react";
import { inferSlotLtps } from "@/lib/morningTriage";
import {
  formatCompactRange,
  formatPeriodTag,
  formatSlotTime,
  PERIOD_BREAKS,
  PERIOD_SLOTS,
} from "@/lib/periodTimings";
import { classTypeName, readableName } from "@/lib/text";
import type { TimetableSlot } from "@/lib/types";
import { layoutDay, type PlacedSlot } from "@/lib/weekLayout";

interface WeekGridProps {
  days: { key: string; name: string; isToday: boolean; slots: TimetableSlot[] }[];
  liveSlot: TimetableSlot | null;
  percentOf: (slot: TimetableSlot) => { value: number; tone: string } | null;
  className?: string;
}

/** Compact fixed row heights so all P1–P11 + break dividers fit comfortably on 1440×900. */
const MIN_PERIOD_ROW_PX = 46;
const MAX_PERIOD_ROW_PX = 64;
const BREAK_ROW_PX = 18;
const BELOW = 16;
const COLUMNS = "grid grid-cols-[5.25rem_repeat(6,minmax(0,1fr))]";

function useRoomBelow() {
  const ref = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(0);
  useLayoutEffect(() => {
    const measure = () => {
      if (!ref.current?.offsetParent) return;
      const grid = ref.current.getBoundingClientRect();
      const end = ref.current.closest("[data-week]")?.getBoundingClientRect().bottom ?? grid.bottom;
      setRoom(window.innerHeight - (grid.top + window.scrollY) - (end - grid.bottom) - BELOW);
    };
    measure();
    window.addEventListener("resize", measure);
    const observer = new ResizeObserver(measure);
    observer.observe(document.body);
    return () => {
      window.removeEventListener("resize", measure);
      observer.disconnect();
    };
  }, []);
  return [ref, room] as const;
}

/**
 * The week on a complete P1–P11 slot grid with explicit break dividers.
 * Every period row (including P2, P4, P6, P11) stays labeled on the left axis,
 * and every class card shows its exact merged start–end time.
 */
export const WeekGrid: React.FC<WeekGridProps> = ({ days, liveSlot, percentOf, className = "" }) => {
  const placed = days.map((d) => layoutDay(d.slots));
  const all = placed.flatMap((p) => p.timed);
  const untimed = placed.flatMap((p, i) => p.untimed.map((slot) => ({ day: days[i].name, slot })));

  const [gridRef, room] = useRoomBelow();
  const totalBreakPx = PERIOD_BREAKS.length * BREAK_ROW_PX;
  const computedRowPx =
    room > 0
      ? (room - totalBreakPx) / PERIOD_SLOTS.length
      : MIN_PERIOD_ROW_PX;
  const periodRowPx = Math.min(MAX_PERIOD_ROW_PX, Math.max(MIN_PERIOD_ROW_PX, computedRowPx));

  // Build exact vertical coordinates for every period P1–P11 and break divider
  const periodTop = new Map<number, number>();
  const breakTop = new Map<number, number>();
  let cursor = 0;
  for (const p of PERIOD_SLOTS) {
    periodTop.set(p.period, cursor);
    cursor += periodRowPx;
    const brk = PERIOD_BREAKS.find((b) => b.afterPeriod === p.period);
    if (brk) {
      breakTop.set(brk.afterPeriod, cursor);
      cursor += BREAK_ROW_PX;
    }
  }
  const totalHeight = cursor;

  const blockBounds = (slot: TimetableSlot, startMin: number, endMin: number) => {
    const pStart = slot.period_start;
    const pEnd = slot.period_end >= pStart ? slot.period_end : pStart;
    if (periodTop.has(pStart) && periodTop.has(pEnd)) {
      const top = periodTop.get(pStart)!;
      const bottom = periodTop.get(pEnd)! + periodRowPx;
      return { top: top + 2, height: Math.max(bottom - top - 4, 34) };
    }
    // Fallback for any custom-time slot outside P1–P11
    const first = PERIOD_SLOTS[0].startMin;
    const last = PERIOD_SLOTS[PERIOD_SLOTS.length - 1].endMin;
    const scale = totalHeight / (last - first || 1);
    const top = (startMin - first) * scale;
    return { top: top + 2, height: Math.max((endMin - startMin) * scale - 4, 34) };
  };

  const block = ({ slot, startMin, endMin, lane, lanes }: PlacedSlot, key: number, isToday: boolean) => {
    const percent = percentOf(slot);
    const isLive = slot === liveSlot;
    const { top, height } = blockBounds(slot, startMin, endMin);
    const compact = height < 52;
    const nameLines = height >= 76 ? "line-clamp-2" : "truncate";
    const name = readableName(slot.course_name) || slot.course_code || slot.label;
    const soft = isLive ? "opacity-90" : "text-ink-secondary";
    const timeRange = formatCompactRange(slot);
    const pTag = formatPeriodTag(slot);

    return (
      <li
        key={key}
        title={`${name} (${pTag}), ${formatSlotTime(slot)}`}
        className={`absolute flex flex-col overflow-hidden rounded-lg px-2 text-xs leading-[1.2] transition-colors ${
          compact ? "py-1" : "py-1.5"
        } ${
          isLive ? "bg-accent text-accent-fg shadow-sm" : isToday ? "slab" : "bg-surface-1 dark:bg-surface-2 border border-hairline"
        }`}
        style={{
          top,
          height,
          left: `calc(${(lane / lanes) * 100}% + 3px)`,
          width: `calc(${100 / lanes}% - 6px)`,
        }}
      >
        <p className={`flex items-center justify-between gap-1 text-[10px] font-medium tabular-nums ${soft}`}>
          <span className="truncate">
            {timeRange}
            {isLive ? " · Now" : ""}
          </span>
          {!compact && pTag && <span className="shrink-0 opacity-80">{pTag}</span>}
        </p>
        <p className={`shrink-0 font-semibold ${compact ? "text-[11px]" : "text-xs mt-0.5"} ${nameLines}`}>
          {name}
        </p>
        <p className={`mt-auto flex items-end justify-between gap-1.5 text-[10px] ${soft}`}>
          <span className="truncate">
            {[slot.room, classTypeName(inferSlotLtps(slot))].filter(Boolean).join(" · ")}
          </span>
          {percent && (
            <span className={`shrink-0 font-semibold tabular-nums ${isLive ? "" : percent.tone}`}>
              {percent.value}%
            </span>
          )}
        </p>
      </li>
    );
  };

  return (
    <div data-week className={className}>
      <div>
        <div className={`${COLUMNS} border-b border-hairline`}>
          <span className="px-1 pb-2 text-[10px] font-medium uppercase tracking-wider text-ink-muted self-end">
            Time
          </span>
          {days.map((d) => (
            <h2
              key={d.key}
              className={`px-2.5 pb-2 text-base font-medium tracking-[-0.02em] ${
                d.isToday ? "text-accent" : ""
              }`}
            >
              {d.name}
              {d.isToday && <span className="sr-only">, today</span>}
            </h2>
          ))}
        </div>

        {all.length === 0 ? (
          <p className="px-4 py-6 text-sm text-ink-secondary">No classes with a known time.</p>
        ) : (
          <div ref={gridRef} className={`${COLUMNS} relative mt-1`} style={{ height: totalHeight }}>
            {/* All 11 Period Axis Rows (P1–P11) */}
            {PERIOD_SLOTS.map((p) => {
              const isLunchRow = p.period === 7;
              return (
                <div
                  key={`p-${p.period}`}
                  aria-hidden
                  className={`pointer-events-none absolute inset-x-0 border-t border-hairline/80 ${
                    isLunchRow ? "bg-surface-2/35" : ""
                  }`}
                  style={{ top: periodTop.get(p.period)!, height: periodRowPx }}
                >
                  <div className="flex h-full flex-col justify-center pr-2 leading-[1.15]">
                    <span className="text-[11px] font-semibold tabular-nums text-ink-primary">
                      {p.start}
                    </span>
                    <span className="text-[10px] tabular-nums text-ink-muted">
                      P{p.period} · {isLunchRow ? "Lunch" : p.end}
                    </span>
                  </div>
                </div>
              );
            })}

            {/* Break Dividers Between Continuous Sessions */}
            {PERIOD_BREAKS.map((brk) => (
              <div
                key={`brk-${brk.afterPeriod}`}
                aria-hidden
                className="pointer-events-none absolute inset-x-0 flex items-center border-t border-dashed border-hairline-strong bg-surface-2/45"
                style={{ top: breakTop.get(brk.afterPeriod)!, height: BREAK_ROW_PX }}
              >
                <span className="px-1 text-[9px] font-medium tabular-nums tracking-tight text-ink-muted">
                  {brk.start}–{brk.end} · {brk.minutes}m
                </span>
              </div>
            ))}

            {/* Day Columns */}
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
              {day}, {formatSlotTime(slot).toLowerCase()}:{" "}
              {readableName(slot.course_name) || slot.course_code}
              {slot.room && `, room ${slot.room}`}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
