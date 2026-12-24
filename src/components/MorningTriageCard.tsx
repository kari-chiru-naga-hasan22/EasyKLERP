import React, { useMemo, useState } from "react";
import { CalendarClock, CheckSquare, ShieldAlert, ShieldCheck, Square } from "lucide-react";
import {
  buildMorningTriagePlan,
  simulateSelectedSlotsImpact,
  type TriageVerdict,
} from "@/lib/morningTriage";
import type {
  AttendanceSubject,
  TcbrMode,
  TimetableSlot,
  TodayHourStatus,
} from "@/lib/types";

interface MorningTriageCardProps {
  weekly: Record<string, TimetableSlot[]> | undefined | null;
  subjects: AttendanceSubject[];
  tcbrMode: TcbrMode;
  todayStatuses?: Record<string, TodayHourStatus[] | null>;
  collapsedByDefault?: boolean;
}

const VERDICT_BADGE: Record<
  TriageVerdict,
  { label: string; className: string }
> = {
  safe: {
    label: "Safe to Skip",
    className: "border-status-safe/40 bg-status-safe/15 text-status-safe",
  },
  condoned: {
    label: "Condoned",
    className: "border-status-warn/40 bg-status-warn/15 text-status-warn",
  },
  must_attend: {
    label: "Must Attend",
    className: "border-status-danger/40 bg-status-danger/15 text-status-danger",
  },
  unmatched: {
    label: "No Att. Data",
    className: "border-hairline bg-surface-2 text-ink-muted",
  },
};

export const MorningTriageCard: React.FC<MorningTriageCardProps> = ({
  weekly,
  subjects,
  tcbrMode,
  todayStatuses,
  collapsedByDefault = false,
}) => {
  const [forceTomorrow, setForceTomorrow] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [expanded, setExpanded] = useState(!collapsedByDefault);

  const plan = useMemo(
    () =>
      buildMorningTriagePlan(weekly, subjects, tcbrMode, {
        forceTomorrow,
        todayStatuses,
      }),
    [weekly, subjects, tcbrMode, forceTomorrow, todayStatuses]
  );

  const selectableIds = useMemo(
    () =>
      plan.slots
        .filter(
          (s) =>
            s.matched &&
            (plan.isTomorrowPreview || !s.isEnded) &&
            s.postingState !== "present" &&
            s.postingState !== "absent"
        )
        .map((s) => s.id),
    [plan]
  );

  const allSelected =
    selectableIds.length > 0 && selectableIds.every((id) => selectedIds.has(id));

  const toggleSlot = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleFullDay = () => {
    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(selectableIds));
    }
  };

  const combinedImpacts = useMemo(
    () => simulateSelectedSlotsImpact(plan.slots, selectedIds, subjects, tcbrMode),
    [plan.slots, selectedIds, subjects, tcbrMode]
  );

  const summaryParts: string[] = [];
  if (plan.safeCount > 0) summaryParts.push(`${plan.safeCount} safe to skip`);
  if (plan.condonedCount > 0) summaryParts.push(`${plan.condonedCount} condoned`);
  if (plan.mustAttendCount > 0) summaryParts.push(`${plan.mustAttendCount} must attend`);
  const summaryText =
    plan.slots.length === 0
      ? `No classes scheduled for ${plan.targetDayKey}`
      : summaryParts.length > 0
      ? summaryParts.join(" · ")
      : `${plan.slots.length} scheduled`;

  return (
    <div
      id="morning-triage-card"
      className="rounded-xl border border-hairline bg-surface-1 overflow-hidden"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 border-b border-hairline bg-surface-2/60">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="rounded-lg bg-emerald/15 border border-emerald/30 p-2 text-emerald shrink-0">
            <CalendarClock className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="font-display text-sm font-bold text-ink-primary">
                Can I Skip {plan.isTomorrowPreview ? `${plan.targetDayKey}?` : "Today?"}
              </h3>
              <span className="rounded-full border border-hairline bg-surface-1 px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-ink-muted">
                {plan.isTomorrowPreview
                  ? plan.isSunday
                    ? "Monday Preview"
                    : plan.allEndedToday && !forceTomorrow
                    ? "Tomorrow Preview"
                    : `${plan.targetDayKey} Preview`
                  : `${plan.targetDayKey} Live Triage`}
              </span>
            </div>
            <p className="text-[11px] text-ink-muted font-mono tabular-nums mt-0.5">
              {summaryText}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {!plan.isSunday && !plan.allEndedToday && (
            <button
              type="button"
              onClick={() => {
                setForceTomorrow((v) => !v);
                setSelectedIds(new Set());
              }}
              className="rounded-lg border border-hairline bg-surface-1 px-2.5 py-1.5 text-[11px] font-mono text-ink-secondary hover:text-ink-primary hover:border-hairline-strong active:scale-95 transition-all"
            >
              {forceTomorrow ? "Back to Today" : "Preview Tomorrow"}
            </button>
          )}
          {selectableIds.length > 0 && (
            <button
              type="button"
              onClick={toggleFullDay}
              className={`rounded-lg border px-3 py-1.5 text-[11px] font-mono font-semibold active:scale-95 transition-all ${
                allSelected
                  ? "border-brass/50 bg-brass/15 text-brass"
                  : "border-emerald/40 bg-emerald/10 text-emerald hover:bg-emerald/20"
              }`}
            >
              {allSelected ? "Clear Full-Day Sim" : "Simulate Skipping Full Day"}
            </button>
          )}
          {collapsedByDefault && (
            <button
              type="button"
              onClick={() => setExpanded((e) => !e)}
              className="rounded-lg border border-hairline bg-surface-1 px-2.5 py-1.5 text-[11px] font-mono text-ink-muted hover:text-ink-primary"
            >
              {expanded ? "Collapse" : "Expand"}
            </button>
          )}
        </div>
      </div>

      {expanded && (
        <div className="p-4 space-y-3">
          {plan.slots.length === 0 ? (
            <div className="py-5 text-center text-xs text-ink-muted font-mono">
              No scheduled classes found for {plan.targetDayKey}.
            </div>
          ) : (
            <div className="divide-y divide-hairline rounded-lg border border-hairline overflow-hidden">
              {plan.slots.map((item) => {
                const badge = VERDICT_BADGE[item.verdict];
                const checked = selectedIds.has(item.id);
                const isAlreadyPosted =
                  item.postingState === "present" || item.postingState === "absent";
                const disabled =
                  !item.matched || (!plan.isTomorrowPreview && item.isEnded) || isAlreadyPosted;

                return (
                  <div
                    key={item.id}
                    onClick={() => !disabled && toggleSlot(item.id)}
                    title={
                      isAlreadyPosted
                        ? `Already posted as ${item.postingState === "present" ? "Present" : "Absent"} on KLERP`
                        : undefined
                    }
                    className={`flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 px-3.5 py-2.5 transition-colors ${
                      disabled
                        ? "opacity-55 bg-surface-2/30 cursor-default"
                        : checked
                        ? "bg-brass/10 cursor-pointer"
                        : "hover:bg-surface-2/60 cursor-pointer"
                    }`}
                  >
                    <div className="flex items-start sm:items-center gap-3 min-w-0">
                      <button
                        type="button"
                        disabled={disabled}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (!disabled) toggleSlot(item.id);
                        }}
                        className="mt-0.5 sm:mt-0 text-ink-muted hover:text-emerald disabled:opacity-40 shrink-0"
                        aria-label={`Select ${item.courseCode} to simulate skip`}
                      >
                        {checked ? (
                          <CheckSquare className="h-4 w-4 text-brass" />
                        ) : (
                          <Square className="h-4 w-4" />
                        )}
                      </button>

                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono text-[11px] font-semibold text-ink-muted tabular-nums">
                            {item.startTime}–{item.endTime}
                          </span>
                          <span className="font-mono text-xs font-bold text-ink-primary">
                            {item.courseCode}
                          </span>
                          <span className="rounded bg-surface-2 border border-hairline px-1.5 py-0.5 font-mono text-[10px] text-ink-secondary">
                            {item.ltps} · {item.periods}p
                          </span>
                          {item.isLive && (
                            <span className="rounded-full bg-emerald/15 border border-emerald/40 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald">
                              LIVE NOW
                            </span>
                          )}
                          {!plan.isTomorrowPreview && item.isEnded && (
                            <span className="font-mono text-[10px] text-ink-muted">
                              ENDED
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-ink-secondary truncate mt-0.5">
                          {item.courseName}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between sm:justify-end gap-2.5 pl-7 sm:pl-0 shrink-0 flex-wrap">
                      {item.matched && !isAlreadyPosted && (
                        <div className="font-mono text-xs tabular-nums flex items-center gap-1.5">
                          <span className="text-ink-secondary">{item.started ? `${item.currentPct}%` : "New"}</span>
                          <span className="text-ink-muted">→</span>
                          <span
                            className={`font-bold ${
                              item.ifSkippedPct >= 85
                                ? "text-status-safe"
                                : item.ifSkippedPct >= 75
                                ? "text-status-warn"
                                : "text-status-danger"
                            }`}
                          >
                            {item.ifSkippedPct}%
                          </span>
                        </div>
                      )}
                      {item.postingState === "present" ? (
                        <span
                          className="inline-flex items-center rounded-full border border-status-safe/40 bg-status-safe/15 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-status-safe"
                          title={item.postingHoursLabel || "Marked Present on KLERP"}
                        >
                          Present
                        </span>
                      ) : item.postingState === "absent" ? (
                        <span
                          className="inline-flex items-center rounded-full border border-status-danger/40 bg-status-danger/15 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-status-danger"
                          title={item.postingHoursLabel || "Marked Absent on KLERP"}
                        >
                          Absent
                        </span>
                      ) : item.postingState === "not_posted" ? (
                        <span className="inline-flex items-center rounded-full border border-hairline bg-surface-2 px-2.5 py-0.5 font-mono text-[10px] text-ink-muted">
                          Not Posted
                        </span>
                      ) : (
                        <span
                          className={`inline-flex items-center rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold ${badge.className}`}
                        >
                          {badge.label}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Combined Simulation Readout */}
          {combinedImpacts.length > 0 && (
            <div className="rounded-lg border border-brass/35 bg-brass/10 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-brass">
                  Combined Skip Impact ({selectedIds.size} slot{selectedIds.size > 1 ? "s" : ""})
                </span>
                <span className="font-mono text-[10px] text-ink-muted">
                  Exact 100/100/50/25 ceiling math
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {combinedImpacts.map((imp) => (
                  <div
                    key={imp.courseCode}
                    className="flex items-center justify-between gap-2 rounded-md border border-hairline bg-surface-1 px-2.5 py-1.5"
                  >
                    <div className="min-w-0">
                      <div className="font-mono text-xs font-bold text-ink-primary truncate">
                        {imp.courseCode}
                      </div>
                      <div className="font-mono text-[10px] text-ink-muted">
                        Skip {imp.componentsSkipped.join(" + ")}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 font-mono text-xs tabular-nums shrink-0">
                      <span className="text-ink-muted">{imp.started ? `${imp.currentPct}%` : "New"} →</span>
                      <span
                        className={`font-bold ${
                          imp.afterPct >= 85
                            ? "text-status-safe"
                            : imp.afterPct >= 75
                            ? "text-status-warn"
                            : "text-status-danger"
                        }`}
                      >
                        {imp.afterPct}%
                      </span>
                      {imp.afterPct >= 85 ? (
                        <ShieldCheck className="h-3.5 w-3.5 text-status-safe" />
                      ) : (
                        <ShieldAlert
                          className={`h-3.5 w-3.5 ${
                            imp.afterPct >= 75 ? "text-status-warn" : "text-status-danger"
                          }`}
                        />
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
