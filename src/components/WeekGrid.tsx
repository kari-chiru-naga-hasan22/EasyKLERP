import React, { useLayoutEffect, useRef, useState } from "react";
import { Button, Dialog } from "@/components/ui";
import { inferSlotLtps } from "@/lib/morningTriage";
import type { TimetableSlotMeta } from "@/lib/timetableMeta";
import { formatSlotSection } from "@/lib/timetableSection";
import {
  detectLunchPeriod,
  filterCanonicalSlots,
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
  sectionOf?: (slot: TimetableSlot) => string;
  metaOf?: (slot: TimetableSlot) => TimetableSlotMeta;
  lunchPeriod?: 5 | 6 | 7 | null;
  className?: string;
}

/** A one-hour class needs this for its name and its room. */
const MIN_PERIOD_ROW_PX = 41;
const MAX_PERIOD_ROW_PX = 72;
const BREAK_ROW_PX = 10;
const LUNCH_ROW_PX = 26;
const BELOW = 12;
/** Under this attendance the class shows its percentage. The rest is one click away. */
const LOW = 85;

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
  sectionOf,
  metaOf,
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

  const [opened, setOpened] = useState<{ day: string; slot: TimetableSlot } | null>(null);
  // A day without classes gives its room to the others
  const columns = {
    gridTemplateColumns: `3.5rem ${canonicalDays.map((d) => (d.slots.length > 0 ? "minmax(0,1fr)" : "minmax(0,0.4fr)")).join(" ")}`,
  };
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
  let cursor = 0;

  for (const p of visiblePeriods) {
    const h = lunchInfo && p.period === lunchInfo.period ? LUNCH_ROW_PX : periodRowPx;
    periodTop.set(p.period, cursor);
    periodHeight.set(p.period, h);
    cursor += h;
    if (visibleBreaks.some((b) => b.afterPeriod === p.period)) {
      cursor += BREAK_ROW_PX;
    }
  }
  const totalHeight = cursor;

  const blockBounds = (slot: TimetableSlot) => {
    const pStart = Math.max(firstPeriod, Math.min(lastPeriod, slot.period_start));
    const pEnd = Math.max(pStart, Math.min(lastPeriod, slot.period_end || pStart));
    const top = periodTop.get(pStart) ?? 0;
    const bottom = (periodTop.get(pEnd) ?? top) + (periodHeight.get(pEnd) ?? periodRowPx);
    return { top: top + 2, height: bottom - top - 4 };
  };

  const block = ({ slot, lane, lanes }: PlacedSlot, key: number, day: string) => {
    const percent = percentOf(slot);
    const resolvedMeta = metaOf ? metaOf(slot) : null;
    const section = resolvedMeta
      ? resolvedMeta.displaySection
      : formatSlotSection(sectionOf ? sectionOf(slot) : slot.section || "", slot.assoc_section);
    const faculty = resolvedMeta?.facultyName || slot.faculty_name || "";
    const isLive = slot === liveSlot;
    const { top, height } = blockBounds(slot);
    const twoLines = height >= 64;
    const showFaculty = Boolean(faculty) && height >= 60;
    const low = percent && percent.value < LOW;
    const name = readableName(slot.course_name) || slot.course_code || slot.label;
    const soft = isLive ? "" : "text-ink-secondary";
    const meta = [section, slot.room || classTypeName(inferSlotLtps(slot))].filter(Boolean).join(" · ");
    return (
      <li
        key={key}
        className="absolute"
        style={{
          top,
          height,
          left: `calc(${(lane / lanes) * 100}% + 5px)`,
          width: `calc(${100 / lanes}% - 10px)`,
        }}
      >
        <button
          type="button"
          onClick={() => setOpened({ day, slot })}
          title={`${name}${section ? ` · ${section}` : ""}${faculty ? ` · ${readableName(faculty)}` : ""} (${formatPeriodTag(slot)}), ${formatSlotTime(slot)}`}
          className={`flex h-full w-full flex-col justify-between overflow-hidden rounded-lg px-3 text-left text-xs leading-[1.25] transition-shadow hover:ring-2 hover:ring-accent ${
            twoLines ? "py-2" : height < 46 ? "py-0.5" : "py-1.5"
          } ${isLive ? "bg-accent text-accent-fg" : "bg-surface-1 shadow-[0_1px_2px_rgb(0_0_0/0.06)] dark:bg-surface-2"}`}
        >
          <span className={`font-semibold ${twoLines ? "line-clamp-2" : "w-full truncate"}`}>
            {name}
          </span>
          <span className="sr-only">
            , {formatSlotTime(slot)}
            {isLive && ", now"},{" "}
          </span>
          <span className={`w-full space-y-0.5 ${soft}`}>
            {showFaculty && (
              <span className="block truncate text-[11px] opacity-85">
                {readableName(faculty)}
              </span>
            )}
            <span className="flex w-full items-end justify-between gap-2">
              <span className="truncate tabular-nums">{meta}</span>
              {low && (
                <span className={`shrink-0 font-semibold tabular-nums ${isLive ? "" : percent.tone}`}>{percent.value}%</span>
              )}
            </span>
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
          {canonicalDays.map((d) => (
            <h2 key={d.key} className={`px-3 text-sm font-medium ${d.isToday ? "text-accent" : d.slots.length === 0 ? "text-ink-muted" : ""}`}>
              {d.slots.length > 0 ? d.name : <abbr title={`${d.name}, no classes`} className="no-underline">{d.name.slice(0, 3)}</abbr>}
              {d.isToday && <span className="sr-only">, today</span>}
            </h2>
          ))}
        </div>

        {all.length === 0 ? (
          <p className="px-4 py-6 text-sm text-ink-secondary">No classes with a known time.</p>
        ) : (
          <div ref={gridRef} className="relative grid" style={{ ...columns, height: totalHeight }}>
            {/* Period Axis Rows (P1–P11) + Full-Width Lunch Break Band */}
            {visiblePeriods.map((p) => {
              const isLunch = lunchInfo?.period === p.period;
              const h = periodHeight.get(p.period)!;
              if (isLunch && lunchInfo) {
                return (
                  <div
                    key={`lunch-${p.period}`}
                    aria-hidden
                    className="pointer-events-none absolute inset-x-0 flex items-center justify-center rounded-lg bg-surface-2"
                    style={{ top: periodTop.get(p.period)!, height: h }}
                  >
                    <span className="text-xs tabular-nums text-ink-secondary">{lunchInfo.label}</span>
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
                  <p className="pt-1 text-xs leading-[1.25] tabular-nums text-ink-secondary">
                    <span className="block">{p.start.replace(/^0/, "")}</span>
                    <span className="block text-ink-muted">P{p.period}</span>
                  </p>
                </div>
              );
            })}

            {/* Day Columns */}
            <span />
            {canonicalDays.map((d, i) => (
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
              {day}, {formatSlotTime(slot).toLowerCase()}:{" "}
              {readableName(slot.course_name) || slot.course_code}
              {slot.room && `, room ${slot.room}`}
            </li>
          ))}
        </ul>
      )}
      {opened && (
        <SlotDialog
          {...opened}
          percent={percentOf(opened.slot)}
          section={
            metaOf
              ? metaOf(opened.slot).fullSection || metaOf(opened.slot).displaySection
              : sectionOf
                ? sectionOf(opened.slot)
                : opened.slot.section || ""
          }
          facultyName={
            metaOf ? metaOf(opened.slot).facultyName : opened.slot.faculty_name || ""
          }
          onClose={() => setOpened(null)}
        />
      )}
    </div>
  );
};

const SlotDialog: React.FC<{
  day: string;
  slot: TimetableSlot;
  percent: { value: number; tone: string } | null;
  section?: string;
  facultyName?: string;
  onClose: () => void;
}> = ({ day, slot, percent, section = "", facultyName = "", onClose }) => {
  const sectionLabel = section || formatSlotSection(slot.section, slot.assoc_section);
  const rows: [string, React.ReactNode][] = [
    ["Time", `${day}, ${formatSlotTime(slot)}`],
    ["Period", formatPeriodTag(slot) || "Not given"],
    ["Section", sectionLabel || "Not given"],
    ["Faculty", facultyName ? readableName(facultyName) : "Not available yet"],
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
