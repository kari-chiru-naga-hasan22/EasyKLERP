import React, { useMemo, useState } from "react";
import { AlertTriangle, ChevronDown, Info, ShieldCheck } from "lucide-react";
import { Meter, Panel, Segmented, STATUS_TEXT } from "@/components/ui";
import {
  calculateCrtFullDayGuidance,
  type CrtCluster,
  type CrtScheduleInfo,
} from "@/lib/crtSchedule";
import { plural } from "@/lib/text";
import type { AttendanceStatus, CrtAttendanceDay, CrtAttendanceResponse } from "@/lib/types";

interface CrtAttendanceStripProps {
  crt: CrtAttendanceResponse | null | undefined;
  schedule: CrtScheduleInfo;
  isCrtToday: boolean;
  onSelectCluster?: (cluster: CrtCluster) => void;
}

const TARGET_OPTIONS: { id: "75" | "85"; label: string }[] = [
  { id: "75", label: "75%" },
  { id: "85", label: "85%" },
];

function crtStatusFromPct(pct: number): AttendanceStatus {
  if (pct >= 85) return "safe";
  if (pct >= 75) return "warn";
  return "danger";
}

function dayBadgeLabel(day: CrtAttendanceDay): { text: string; className: string } {
  switch (day.pattern) {
    case "walkout":
      return {
        text: "Walkout risk",
        className: "border-status-danger/40 bg-status-danger/10 text-status-danger",
      };
    case "late_arrival":
      return {
        text: "Late arrival",
        className: "border-hairline-strong bg-surface-2 text-ink-secondary",
      };
    case "full_day_absent":
      return {
        text: "Full-day absent",
        className: "border-hairline-strong bg-surface-2 text-ink-secondary",
      };
    case "clean":
    default:
      return {
        text: day.in_progress ? "In progress" : "Clean",
        className: "border-status-safe/30 bg-status-safe/10 text-status-safe",
      };
  }
}

function renderHourDots(
  hours: ("P" | "A")[],
  startIndex: number,
  firstPresentIndex: number,
  label: string
) {
  return (
    <div className="flex items-center gap-1.5" aria-label={label}>
      {hours.length === 0 ? (
        <span className="text-[11px] text-ink-muted">—</span>
      ) : (
        hours.map((st, offset) => {
          const globalIdx = startIndex + offset;
          const isWalkoutAbsent = st === "A" && firstPresentIndex !== -1 && globalIdx > firstPresentIndex;
          const dotClass =
            st === "P"
              ? "bg-status-safe"
              : isWalkoutAbsent
                ? "bg-status-danger ring-2 ring-status-danger/30"
                : "bg-status-warn/60";
          const title =
            st === "P"
              ? "Present"
              : isWalkoutAbsent
                ? "Absent after attending an earlier hour (high removal risk)"
                : "Absent (low removal risk)";
          return (
            <span
              key={`${label}-${offset}`}
              title={title}
              aria-label={title}
              className={`h-2.5 w-2.5 rounded-full ${dotClass}`}
            />
          );
        })
      )}
    </div>
  );
}

export const CrtAttendanceStrip: React.FC<CrtAttendanceStripProps> = ({
  crt,
  schedule,
  isCrtToday,
  onSelectCluster,
}) => {
  const [expanded, setExpanded] = useState(false);
  const [target, setTarget] = useState<"75" | "85">("75");

  const targetNum = Number(target);
  const present = crt?.present_hours ?? 0;
  const total = crt?.total_hours ?? 0;
  const percentage = crt?.percentage ?? 0;
  const totalDays = crt?.total_days ?? crt?.days?.length ?? 0;
  const days = crt?.days ?? [];
  const status = crtStatusFromPct(percentage);

  const presentDayEquiv = useMemo(() => {
    const whole = Math.floor(present / 8);
    const rem = present % 8;
    return rem === 0 ? String(whole) : (present / 8).toFixed(1);
  }, [present]);

  const guidance = useMemo(
    () => calculateCrtFullDayGuidance(present, total, targetNum),
    [present, total, targetNum]
  );

  const walkoutDayNumbers = useMemo(
    () => days.filter((d) => d.pattern === "walkout").map((d) => d.day_number),
    [days]
  );

  // Strictly hidden for non-CRT students or while unconfirmed
  if (!crt || crt.registered !== true || total <= 0) {
    return null;
  }

  const isHighRisk = crt.overall_removal_risk === "high" || walkoutDayNumbers.length > 0;
  const schedulePillText =
    schedule.cluster !== null
      ? `Cluster ${schedule.cluster} · ${schedule.days.join(" & ")} · ${schedule.hoursRange}`
      : null;

  const guidanceText = guidance.meetsTarget
    ? guidance.canSkipDays > 0
      ? `Can skip ${plural(guidance.canSkipDays, "full CRT day")} (${guidance.canSkipDays * 8} hrs)`
      : `Stay on track — cannot skip a full CRT day for ${targetNum}%`
    : `Attend next ${plural(guidance.attendDaysNeeded, "CRT day")} (${plural(
        guidance.weeksNeeded,
        "wk"
      )}) for ${targetNum}%`;

  return (
    <Panel className="overflow-hidden">
      <div className="space-y-4">
        {/* Header Row */}
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
          <div className="min-w-0 space-y-2">
            <h2 className="text-base font-semibold tracking-[-0.01em] text-ink-primary">
              CRT · Campus Recruitment Training
            </h2>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {schedulePillText ? (
                <span className="inline-flex items-center rounded-full border border-hairline-strong bg-surface-2 px-2.5 py-0.5 font-medium text-ink-secondary">
                  {schedulePillText}
                </span>
              ) : onSelectCluster ? (
                <div className="inline-flex items-center gap-1.5 rounded-full border border-hairline-strong bg-surface-2 p-0.5">
                  <span className="pl-2 text-[11px] text-ink-muted">Schedule:</span>
                  {([1, 2] as CrtCluster[]).map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => onSelectCluster(c)}
                      className="rounded-full px-2.5 py-0.5 text-[11px] font-medium text-ink-secondary transition-colors hover:bg-surface-1 hover:text-ink-primary"
                    >
                      Cluster {c}
                    </button>
                  ))}
                </div>
              ) : null}

              {isCrtToday && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-accent/40 bg-accent/10 px-2.5 py-0.5 font-semibold text-accent">
                  <span className="h-1.5 w-1.5 rounded-full bg-accent" aria-hidden />
                  CRT Today
                </span>
              )}

              {isHighRisk ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-status-danger/40 bg-status-danger/10 px-2.5 py-0.5 font-semibold text-status-danger">
                  <AlertTriangle className="h-3.5 w-3.5" aria-hidden />
                  High Removal Risk (~99%)
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full border border-status-safe/30 bg-status-safe/10 px-2.5 py-0.5 font-medium text-status-safe">
                  <ShieldCheck className="h-3.5 w-3.5" aria-hidden />
                  Removal Risk: Low
                </span>
              )}
            </div>
          </div>

          <div className="flex items-baseline gap-3 self-center">
            <span className={`figure text-[1.875rem] leading-none ${STATUS_TEXT[status]}`}>
              {percentage.toFixed(1)}%
            </span>
            <div className="text-right text-xs tabular-nums text-ink-secondary">
              <div className="font-medium text-ink-primary">
                {present} / {total} hrs
              </div>
              <div>
                ({presentDayEquiv} / {totalDays} days)
              </div>
            </div>
          </div>
        </div>

        {/* High Removal Risk Alert Callout */}
        {isHighRisk && walkoutDayNumbers.length > 0 && (
          <div className="flex items-start gap-2.5 rounded-lg border border-status-danger/40 bg-status-danger/10 px-3.5 py-2.5 text-sm text-ink-primary">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-status-danger" aria-hidden />
            <p>
              {walkoutDayNumbers.map((d) => `Day ${d}`).join(", ")}: attended earlier hour, absent
              later — verify with CRT coordinator if marked in error.
            </p>
          </div>
        )}

        {/* Progress Bar */}
        <Meter value={percentage} status={status} />

        {/* Full-Day-Only Skip / Recovery Guidance */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <p className="text-sm font-medium tabular-nums text-ink-primary">{guidanceText}</p>
            <p className="flex items-start gap-1.5 text-xs text-ink-muted">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
              <span>
                Full-day absence or arriving late has low removal risk. Leaving after attending any
                hour carries ~99% removal risk.
              </span>
            </p>
          </div>

          <Segmented
            label="CRT target percentage"
            value={target}
            options={TARGET_OPTIONS}
            onChange={setTarget}
          />
        </div>

        {/* Expandable Day-by-Day Strip (Zero raw IDs) */}
        {days.length > 0 && (
          <div className="border-t border-hairline pt-3">
            <button
              type="button"
              aria-expanded={expanded}
              onClick={() => setExpanded((prev) => !prev)}
              className="flex w-full items-center justify-between gap-2 py-1 text-left text-sm font-medium text-ink-secondary transition-colors hover:text-ink-primary"
            >
              <span>
                Day-by-day breakdown ({plural(totalDays, "day")})
              </span>
              <ChevronDown
                className={`h-4 w-4 transition-transform ${expanded ? "rotate-180" : ""}`}
                aria-hidden
              />
            </button>

            {expanded && (
              <ul className="mt-2 divide-y divide-hairline">
                {days.map((day) => {
                  const seq = [...day.morning, ...day.afternoon];
                  const firstP = seq.indexOf("P");
                  const badge = dayBadgeLabel(day);
                  return (
                    <li
                      key={`crt-day-${day.day_number}`}
                      className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2.5 text-sm"
                    >
                      <div className="flex items-center gap-2.5">
                        <span className="w-14 font-medium tabular-nums text-ink-primary">
                          Day {day.day_number}
                        </span>
                        <span
                          className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${badge.className}`}
                        >
                          {badge.text}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] uppercase tracking-wide text-ink-muted">
                            Morning
                          </span>
                          {renderHourDots(
                            day.morning,
                            0,
                            firstP,
                            `Day ${day.day_number} morning hours`
                          )}
                        </div>
                        <span className="hidden text-hairline-strong sm:inline" aria-hidden>
                          |
                        </span>
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] uppercase tracking-wide text-ink-muted">
                            Afternoon
                          </span>
                          {renderHourDots(
                            day.afternoon,
                            day.morning.length,
                            firstP,
                            `Day ${day.day_number} afternoon hours`
                          )}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </div>
    </Panel>
  );
};
