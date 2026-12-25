import React, { useLayoutEffect, useRef, useState } from "react";
import { inferSlotLtps } from "@/lib/morningTriage";
import {
  detectLunchPeriod,
  filterCanonicalSlots,
  formatCompactRange,
  formatPeriodTag,
  formatSlotTime,
  LUNCH_WINDOWS,
  MAX_PERIOD,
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
  lunchPeriod?: 5 | 6 | 7 | null;
  className?: string;
}

const MIN_PERIOD_ROW_PX = 46;
const MAX_PERIOD_ROW_PX = 64;
const BREAK_ROW_PX = 16;
const LUNCH_ROW_PX = 30;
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
 * Weekly timetable on a clean P1–P11 slot grid with dynamic per-student Lunch Break
 * detection and subtle session break dividers (no duplicate 10m break touching lunch).
 */
export const WeekGrid: React.FC<WeekGridProps> = ({
  days,
  liveSlot,
  percentOf,
  lunchPeriod: lunchProp,
  className = "",
}) => {
  const canonicalDays = days.map((d) => ({
    ...d,
    slots: filterCanonicalSlots(d.slots),
  }));
  const placed = canonicalDays.map((d) => layoutDay(d.slots));
  const all = placed.flatMap((p) => p.timed);
  const untimed = placed.flatMap((p, i) =>
    p.untimed.map((slot) => ({ day: canonicalDays[i].name, slot }))
  );

  const detectedLunch =
    lunchProp !== undefined
      ? lunchProp
      : detectLunchPeriod(all.map((p) => p.slot));
  const lunchInfo = detectedLunch ? LUNCH_WINDOWS[detectedLunch] : null;
  const absorbedBreakAfter = lunchInfo ? lunchInfo.absorbsBreakAfter : -1;

  // Render from first occupied period through last occupied period, capped strictly to P1–P11
  const firstPeriod =
    all.length > 0
      ? Math.max(1, Math.min(...all.map((p) => Math.max(1, p.slot.period_start))))
      : 1;
  const lastPeriod =
    all.length > 0
      ? Math.min(
          MAX_PERIOD,
          Math.max(...all.map((p) => Math.min(MAX_PERIOD, p.slot.period_end || p.slot.period_start)))
        )
      : MAX_PERIOD;
  const visiblePeriods = PERIOD_SLOTS.filter(
    (p) => p.period >= firstPeriod && p.period <= lastPeriod
  );
  const visibleBreaks = PERIOD_BREAKS.filter(
    (b) =>
      b.afterPeriod >= firstPeriod &&
      b.afterPeriod < lastPeriod &&
      b.afterPeriod !== absorbedBreakAfter
  );

  const [gridRef, room] = useRoomBelow();
  const hasLunchRow = Boolean(lunchInfo && visiblePeriods.some((p) => p.period === lunchInfo.period));
  const normalCount = visiblePeriods.length - (hasLunchRow ? 1 : 0);
  const fixedHeight =
    visibleBreaks.length * BREAK_ROW_PX + (hasLunchRow ? LUNCH_ROW_PX : 0);
  const computedRowPx =
    room > 0 && normalCount > 0 ? (room - fixedHeight) / normalCount : MIN_PERIOD_ROW_PX;
  const periodRowPx = Math.min(MAX_PERIOD_ROW_PX, Math.max(MIN_PERIOD_ROW_PX, computedRowPx));

  const periodTop = new Map<number, number>();
  const periodHeight = new Map<number, number>();
  const breakTop = new Map<number, number>();
  let cursor = 0;

  for (const p of visiblePeriods) {
    const h = lunchInfo && p.period === lunchInfo.period ? LUNCH_ROW_PX : periodRowPx;
    periodTop.set(p.period, cursor);
    periodHeight.set(p.period, h);
    cursor += h;
    if (visibleBreaks.some((b) => b.afterPeriod === p.period)) {
      breakTop.set(p.period, cursor);
      cursor += BREAK_ROW_PX;
    }
  }
  const totalHeight = cursor;

  const blockBounds = (slot: TimetableSlot) => {
    const pStart = Math.max(firstPeriod, Math.min(lastPeriod, slot.period_start));
    const pEnd = Math.max(pStart, Math.min(lastPeriod, slot.period_end || pStart));
    const top = periodTop.get(pStart) ?? 0;
    const bottom = (periodTop.get(pEnd) ?? top) + (periodHeight.get(pEnd) ?? periodRowPx);
    return { top: top + 2, height: Math.max(bottom - top - 4, 34) };
  };

  const block = ({ slot, lane, lanes }: PlacedSlot, key: number, isToday: boolean) => {
    const percent = percentOf(slot);
    const isLive = slot === liveSlot;
    const { top, height } = blockBounds(slot);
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
          isLive
            ? "bg-accent text-accent-fg shadow-sm"
            : isToday
              ? "slab"
              : "border border-hairline bg-surface-1 dark:bg-surface-2"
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
        <p className={`shrink-0 font-semibold ${compact ? "text-[11px]" : "mt-0.5 text-xs"} ${nameLines}`}>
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
          <span className="self-end px-1 pb-2 text-[10px] font-medium uppercase tracking-wider text-ink-muted">
            Time
          </span>
          {canonicalDays.map((d) => (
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
            {/* Period Axis Rows (P1–P11) + Full-Width Lunch Break Band */}
            {visiblePeriods.map((p) => {
              const isLunch = lunchInfo?.period === p.period;
              const h = periodHeight.get(p.period)!;
              if (isLunch && lunchInfo) {
                return (
                  <div
                    key={`lunch-${p.period}`}
                    aria-hidden
                    className="pointer-events-none absolute inset-x-0 flex items-center justify-center rounded-md border border-dashed border-hairline-strong bg-surface-2/55"
                    style={{ top: periodTop.get(p.period)!, height: h }}
                  >
                    <span className="text-[11px] font-medium tabular-nums text-ink-secondary">
                      P{p.period} · {lunchInfo.label}
                    </span>
                  </div>
                );
              }
              return (
                <div
                  key={`p-${p.period}`}
                  aria-hidden
                  className="pointer-events-none absolute inset-x-0 border-t border-hairline/80"
                  style={{ top: periodTop.get(p.period)!, height: h }}
                >
                  <div className="flex h-full flex-col justify-center pr-2 leading-[1.15]">
                    <span className="text-[11px] font-semibold tabular-nums text-ink-primary">
                      {p.start}
                    </span>
                    <span className="text-[10px] tabular-nums text-ink-muted">
                      P{p.period} · {p.end}
                    </span>
                  </div>
                </div>
              );
            })}

            {/* Ultra-Thin Non-Absorbed Session Break Dividers */}
            {visibleBreaks.map((brk) => (
              <div
                key={`brk-${brk.afterPeriod}`}
                aria-hidden
                className="pointer-events-none absolute inset-x-0 flex items-center border-t border-dashed border-hairline-strong/80 bg-surface-2/35"
                style={{ top: breakTop.get(brk.afterPeriod)!, height: BREAK_ROW_PX }}
              >
                <span className="px-1 text-[9px] font-medium tabular-nums tracking-tight text-ink-muted">
                  {brk.start}–{brk.end} · {brk.minutes}m
                </span>
              </div>
            ))}

            {/* Day Columns */}
            <span />
            {canonicalDays.map((d, i) => (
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
