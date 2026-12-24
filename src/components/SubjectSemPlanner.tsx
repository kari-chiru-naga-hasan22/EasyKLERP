import React, { useState, useMemo } from "react";
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Compass,
  HelpCircle,
  Minus,
  Plus,
  RotateCcw,
} from "lucide-react";
import { InfoTooltip } from "@/components/InfoTooltip";
import { StatusBadge } from "@/components/StatusBadge";
import type { AcademicCalendarConfig } from "@/lib/academicCalendar";
import {
  buildSubjectProjection,
  clearSubjectOverrides,
  getSubjectOverrides,
  saveSubjectOverrides,
  type LtpsType,
  type SubjectProjectionOverrides,
  type SubjectProjectionResult,
} from "@/lib/semesterProjection";
import type { AttendanceSubject, TcbrMode, TimetableResponse } from "@/lib/types";

interface SubjectSemPlannerProps {
  subject: AttendanceSubject;
  timetable: TimetableResponse | null;
  calendarConfig: AcademicCalendarConfig;
  tcbrMode: TcbrMode;
  /** Classes left per component type, from the semester forecast. */
  forecastRemaining?: Partial<Record<LtpsType, number>>;
  onOpenGuide?: () => void;
}

const LTPS_NAMES: Record<string, string> = {
  L: "Lecture",
  T: "Tutorial",
  P: "Practical",
  S: "Skilling",
};

const DAY_SHORT: { key: string; label: string }[] = [
  { key: "MON", label: "M" },
  { key: "TUE", label: "T" },
  { key: "WED", label: "W" },
  { key: "THU", label: "Th" },
  { key: "FRI", label: "F" },
  { key: "SAT", label: "Sa" },
];

const GUIDE_DISMISSED_KEY = "easyklerp_calc_guide_dismissed_v1";

export const SubjectSemPlanner: React.FC<SubjectSemPlannerProps> = ({
  subject,
  timetable,
  calendarConfig,
  tcbrMode,
  forecastRemaining,
  onOpenGuide,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [guideDismissed, setGuideDismissed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(GUIDE_DISMISSED_KEY) === "1";
    } catch {
      return false;
    }
  });

  const dismissQuickGuide = () => {
    setGuideDismissed(true);
    try {
      localStorage.setItem(GUIDE_DISMISSED_KEY, "1");
    } catch {
      // Ignore
    }
  };
  const termKey = calendarConfig.termKey;
  const courseCode = subject.course_code;

  // Local overrides stored per course and term
  const [overrides, setOverrides] = useState<SubjectProjectionOverrides>(() =>
    getSubjectOverrides(termKey, courseCode)
  );

  // Reload overrides if termKey changes
  React.useEffect(() => {
    setOverrides(getSubjectOverrides(termKey, courseCode));
  }, [termKey, courseCode]);

  // Compute live projection on every change
  const projection: SubjectProjectionResult = useMemo(() => {
    return buildSubjectProjection(
      subject,
      timetable,
      calendarConfig,
      overrides,
      tcbrMode,
      undefined,
      forecastRemaining
    );
  }, [subject, timetable, calendarConfig, overrides, tcbrMode, forecastRemaining]);

  const updateComponentField = (
    cType: string,
    field: "conducted" | "attended" | "weeklyHours" | "remaining" | "plannedBunks",
    value: number
  ) => {
    const val = Math.max(0, isNaN(value) ? 0 : value);
    const prevComp = overrides.components?.[cType] || {};
    const nextComp = {
      ...prevComp,
      [field]: val,
    };
    // When user edits Weekly Hrs, clear explicit remaining override so Est. Rem recalculates automatically
    if (field === "weeklyHours") {
      delete nextComp.remaining;
    }
    const updated: SubjectProjectionOverrides = {
      ...overrides,
      components: {
        ...(overrides.components || {}),
        [cType]: nextComp,
      },
    };
    setOverrides(updated);
    saveSubjectOverrides(termKey, courseCode, updated);
  };

  const handleTotalChange = (cType: string, newTotal: number, conducted: number) => {
    const tot = Math.max(0, isNaN(newTotal) ? 0 : newTotal);
    const newRemaining = Math.max(0, tot - conducted);
    updateComponentField(cType, "remaining", newRemaining);
  };

  const handleReset = () => {
    clearSubjectOverrides(termKey, courseCode);
    setOverrides({});
  };

  // Preview pill text for collapsed bar — strictly uses ONLY the subject's own components
  const previewPill = useMemo(() => {
    if (projection.projectedWeightedDenom === 0) return "No classes to project yet";
    if (projection.totalRemainingClasses === 0) {
      return projection.termEnded
        ? `Term ended · Final: ${projection.projectedCeilPct}%`
        : `Final: ${projection.projectedCeilPct}%`;
    }
    const target85Left = projection.bunkBudget85Points;
    if (target85Left > 0) {
      const budgetParts = projection.components
        .map((c) => {
          const maxC = Math.min(
            Math.max(0, c.remaining - c.plannedBunks),
            Math.floor(target85Left / c.weight)
          );
          return maxC > 0 ? `${maxC} ${c.component_type}` : null;
        })
        .filter(Boolean);
      const budgetText =
        budgetParts.length > 0 ? ` · Budget: ${budgetParts.join(" / ")} for 85%` : "";
      return `Est. ~${projection.totalRemainingClasses}h left${budgetText}`;
    }
    if (projection.is85Reachable) {
      return `Est. ~${projection.totalRemainingClasses}h left · Attend remaining to hit 85%`;
    }
    return `Est. ~${projection.totalRemainingClasses}h left · Aiming for 75% Condonation`;
  }, [projection]);

  const formatWeeklyBreakdown = (breakdown: Record<string, number>) => {
    const parts = DAY_SHORT.filter((d) => (breakdown[d.key] || 0) > 0).map(
      (d) => `${d.label} ${breakdown[d.key]}`
    );
    return parts.length > 0 ? parts.join(" · ") : "Not in timetable";
  };

  const wd = projection.remainingWorkingDays;
  const projectedLabel = projection.status === "none" ? "—" : `${projection.projectedCeilPct}%`;
  const statusText = {
    safe: "text-status-safe",
    warn: "text-status-warn",
    danger: "text-status-danger",
    none: "text-ink-muted",
  }[projection.status];

  return (
    <div className="w-full rounded-xl border border-hairline bg-surface-1 overflow-hidden transition-all">
      {/* Toggle Bar */}
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        className="flex w-full items-center justify-between gap-3 p-3.5 text-left hover:bg-surface-2/60 transition-colors"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-6 w-6 items-center justify-center rounded-md bg-emerald/15 text-emerald shrink-0">
            <Compass className="h-3.5 w-3.5" />
          </div>
          <div className="flex items-center gap-2 truncate">
            <span className="font-display text-xs font-semibold text-ink-primary">
              Full-Sem Projection &amp; Self-Check
            </span>
            <span className="hidden sm:inline-block rounded-md border border-hairline bg-surface-2 px-2 py-0.5 font-mono text-[11px] text-ink-secondary truncate">
              {previewPill}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {onOpenGuide && (
            <span
              role="button"
              tabIndex={0}
              onClick={(e) => {
                e.stopPropagation();
                onOpenGuide();
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  e.stopPropagation();
                  onOpenGuide();
                }
              }}
              title="How this calculator works"
              className="rounded-full p-1 text-ink-muted hover:text-emerald hover:bg-surface-2 transition-colors"
            >
              <HelpCircle className="h-3.5 w-3.5" />
            </span>
          )}
          {projection.hasAnyOverrides && (
            <span
              className="rounded-md border border-brass/40 bg-brass/10 px-1.5 py-0.5 font-mono text-[10px] text-brass"
              title="This projection uses numbers you typed in. Open it and choose Reset to Auto to go back to live data."
            >
              Edited
            </span>
          )}
          <span className={`font-mono text-xs font-bold tabular-nums ${statusText}`}>
            {projectedLabel}
          </span>
          {isOpen ? (
            <ChevronUp className="h-4 w-4 text-ink-secondary" />
          ) : (
            <ChevronDown className="h-4 w-4 text-ink-secondary" />
          )}
        </div>
      </button>

      {/* Expanded Full-Width Panel */}
      {isOpen && (
        <div className="border-t border-hairline bg-canvas p-4 lg:p-5 space-y-4">
          {/* First-Visit Dismissible 3-Step Quick-Start Strip */}
          {!guideDismissed && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-xl border border-emerald/30 bg-emerald/10 px-3.5 py-2.5 text-[11px] text-ink-primary">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span>
                  <strong className="font-mono text-emerald">1.</strong> Est. Rem auto-fills from your Timetable &amp; Calendar
                </span>
                <span className="text-ink-muted hidden sm:inline">→</span>
                <span>
                  <strong className="font-mono text-emerald">2.</strong> Tap <span className="font-mono">+ / -</span> on Planned Bunks to simulate
                </span>
                <span className="text-ink-muted hidden sm:inline">→</span>
                <span>
                  <strong className="font-mono text-emerald">3.</strong> Click any number box to self-check manually
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                {onOpenGuide && (
                  <button
                    type="button"
                    onClick={onOpenGuide}
                    className="rounded-md border border-emerald/40 bg-surface-1 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald hover:bg-surface-2 transition-colors"
                  >
                    Full Guide
                  </button>
                )}
                <button
                  type="button"
                  onClick={dismissQuickGuide}
                  className="rounded-md bg-emerald px-2 py-0.5 font-mono text-[10px] font-semibold text-canvas hover:bg-emerald/90 transition-colors"
                >
                  Got it
                </button>
              </div>
            </div>
          )}

          {/* Top Compact Summary Strip */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-md border border-hairline bg-surface-1 px-2.5 py-1 font-mono text-[11px] text-ink-primary">
                <CalendarClock className="h-3.5 w-3.5 text-emerald shrink-0" />
                <span>
                  {calendarConfig.shortLabel || "Academic"} · {calendarConfig.semesterLabel || "Term"} ({calendarConfig.classworkStart} → {calendarConfig.lastInstructionDay})
                </span>
              </span>

              {projection.termEnded ? (
                <span className="inline-flex items-center gap-1.5 rounded-md border border-brass/40 bg-brass/10 px-2.5 py-1 font-mono text-[11px] text-brass">
                  Term instruction ended on {calendarConfig.lastInstructionDay} (0 working days left)
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded-md border border-hairline bg-surface-1 px-2.5 py-1 font-mono text-[11px] text-ink-secondary tabular-nums">
                  <strong className="text-ink-primary">{wd.totalDays}</strong> working days left
                  <span className="hidden xl:inline text-ink-muted">
                    (M {wd.MON} · T {wd.TUE} · W {wd.WED} · Th {wd.THU} · F {wd.FRI} · Sa {wd.SAT})
                  </span>
                </span>
              )}
            </div>

            <div className="flex items-center gap-2 self-start lg:self-auto">
              <span className="text-[11px] text-ink-muted hidden xl:inline">
                All fields editable
              </span>
              {projection.hasAnyOverrides && (
                <button
                  type="button"
                  onClick={handleReset}
                  className="inline-flex items-center gap-1 rounded-lg border border-brass/40 bg-brass/10 px-2.5 py-1 text-[11px] font-mono text-brass hover:bg-brass/20 transition-colors shrink-0"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Reset to Auto</span>
                </button>
              )}
            </div>
          </div>

          {/* Per-Component Grid (Desktop >= md, zero horizontal scrollbar) */}
          <div className="hidden md:block">
            <table className="w-full table-auto text-left text-xs">
              <thead>
                <tr className="border-b border-hairline text-ink-muted font-mono uppercase text-[10px]">
                  <th className="py-2 pr-2 font-medium">Component</th>
                  <th className="py-2 px-1.5 font-medium text-center">
                    <InfoTooltip text="KL credit weight per hour: L=100, T=100, P=50, S=25.">
                      <span>Weight</span>
                    </InfoTooltip>
                  </th>
                  <th className="py-2 px-1.5 font-medium text-right">
                    <InfoTooltip text="Hours per week detected from your Time Table. Click to edit if a slot is missing.">
                      <span>Weekly Hrs</span>
                    </InfoTooltip>
                  </th>
                  <th className="py-2 px-1.5 font-medium text-right">Attended</th>
                  <th className="py-2 px-1.5 font-medium text-right">Conducted</th>
                  <th className="py-2 px-1.5 font-medium text-right">
                    <InfoTooltip text="Approx. classes left until Last Instruction Day: timetable hours, without Sundays, exam weeks and holidays, scaled by how many scheduled classes have really been held so far. Click to edit.">
                      <span>Est. Rem</span>
                    </InfoTooltip>
                  </th>
                  <th className="py-2 px-1.5 font-medium text-right">Sem Total</th>
                  <th className="py-2 px-1.5 font-medium text-center">
                    <InfoTooltip text="Simulate skipping upcoming classes (up to Est. Rem) to see your projected final %.">
                      <span>Planned Bunks</span>
                    </InfoTooltip>
                  </th>
                  <th className="py-2 px-1.5 font-medium text-right">
                    <InfoTooltip align="right" text="Minimum remaining classes you must attend out of Est. Rem to finish ≥85%.">
                      <span>Min Attend</span>
                    </InfoTooltip>
                  </th>
                  <th className="py-2 pl-1.5 font-medium text-right">
                    <InfoTooltip align="right" text="Max remaining classes of this component you can still skip while finishing ≥85%.">
                      <span>Can Bunk</span>
                    </InfoTooltip>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline font-mono tabular-nums">
                {projection.components.map((c) => {
                  const semTotal = c.conducted + c.remaining;
                  const breakdownText = formatWeeklyBreakdown(c.weeklyBreakdown || {});

                  return (
                    <tr key={c.component_type} className="hover:bg-surface-2/40 transition-colors">
                      {/* Component Label */}
                      <td className="py-2.5 pr-2">
                        <div className="flex items-center gap-1.5">
                          <span className="font-bold text-brass">{c.component_type}</span>
                          <span className="text-[11px] text-ink-secondary font-sans">
                            {LTPS_NAMES[c.component_type] || c.component_type}
                          </span>
                        </div>
                      </td>

                      {/* Weight */}
                      <td className="py-2.5 px-1.5 text-center text-ink-muted text-[11px]">
                        {c.weight}
                      </td>

                      {/* Weekly Hrs (Timetable, Editable) */}
                      <td className="py-2.5 px-1.5 text-right">
                        <div className="flex flex-col items-end">
                          <div className="inline-flex items-center gap-1">
                            <input
                              type="number"
                              min={0}
                              max={30}
                              value={c.weeklyHours ?? 0}
                              onChange={(e) =>
                                updateComponentField(
                                  c.component_type,
                                  "weeklyHours",
                                  parseInt(e.target.value, 10)
                                )
                              }
                              title={`Timetable schedule: ${breakdownText}`}
                              className={`w-12 rounded border px-1.5 py-1 text-right text-xs font-mono font-medium focus:border-emerald focus:outline-none ${
                                c.isWeeklyHoursOverridden
                                  ? "border-brass/70 bg-brass/10 text-brass font-bold"
                                  : "border-hairline bg-surface-1 text-ink-primary"
                              }`}
                            />
                            <span className="text-[10px] text-ink-muted">h/wk</span>
                          </div>
                          <span className="text-[9px] text-ink-muted mt-0.5 truncate max-w-[115px]" title={breakdownText}>
                            {breakdownText}
                          </span>
                        </div>
                      </td>

                      {/* Attended (Editable) */}
                      <td className="py-2.5 px-1.5 text-right">
                        <input
                          type="number"
                          min={0}
                          value={c.attended}
                          onChange={(e) =>
                            updateComponentField(
                              c.component_type,
                              "attended",
                              parseInt(e.target.value, 10)
                            )
                          }
                          className={`w-14 rounded border px-1.5 py-1 text-right text-xs font-mono font-medium focus:border-emerald focus:outline-none ${
                            c.isAttendedOverridden
                              ? "border-brass/70 bg-brass/10 text-brass font-bold"
                              : "border-hairline bg-surface-1 text-status-safe"
                          }`}
                        />
                      </td>

                      {/* Conducted (Editable) */}
                      <td className="py-2.5 px-1.5 text-right">
                        <input
                          type="number"
                          min={0}
                          value={c.conducted}
                          onChange={(e) =>
                            updateComponentField(
                              c.component_type,
                              "conducted",
                              parseInt(e.target.value, 10)
                            )
                          }
                          className={`w-14 rounded border px-1.5 py-1 text-right text-xs font-mono font-medium focus:border-emerald focus:outline-none ${
                            c.isConductedOverridden
                              ? "border-brass/70 bg-brass/10 text-brass font-bold"
                              : "border-hairline bg-surface-1 text-ink-primary"
                          }`}
                        />
                      </td>

                      {/* Est. Remaining (Editable) */}
                      <td className="py-2.5 px-1.5 text-right">
                        <input
                          type="number"
                          min={0}
                          value={c.remaining}
                          onChange={(e) =>
                            updateComponentField(
                              c.component_type,
                              "remaining",
                              parseInt(e.target.value, 10)
                            )
                          }
                          className={`w-14 rounded border px-1.5 py-1 text-right text-xs font-mono font-medium focus:border-emerald focus:outline-none ${
                            c.isRemainingOverridden
                              ? "border-brass/70 bg-brass/10 text-brass font-bold"
                              : "border-hairline bg-surface-1 text-ink-primary"
                          }`}
                          title={`Auto-estimated from timetable: ${c.autoRemaining} classes`}
                        />
                      </td>

                      {/* Sem Total (Editable -> updates remaining) */}
                      <td className="py-2.5 px-1.5 text-right">
                        <input
                          type="number"
                          min={c.conducted}
                          value={semTotal}
                          onChange={(e) =>
                            handleTotalChange(
                              c.component_type,
                              parseInt(e.target.value, 10),
                              c.conducted
                            )
                          }
                          className="w-14 rounded border border-hairline bg-surface-1 px-1.5 py-1 text-right text-xs font-mono font-medium text-ink-secondary focus:border-emerald focus:outline-none"
                          title="Total expected classes in the semester"
                        />
                      </td>

                      {/* Planned Bunks (- / + Stepper) */}
                      <td className="py-2.5 px-1.5 text-center">
                        <div className="inline-flex items-center gap-0.5 rounded-lg border border-hairline bg-surface-1 px-1 py-0.5">
                          <button
                            type="button"
                            disabled={c.plannedBunks <= 0}
                            onClick={() =>
                              updateComponentField(
                                c.component_type,
                                "plannedBunks",
                                c.plannedBunks - 1
                              )
                            }
                            className="p-1 rounded text-ink-muted hover:text-ink-primary disabled:opacity-30"
                          >
                            <Minus className="h-3 w-3" />
                          </button>
                          <span
                            className={`w-5 text-center text-xs font-bold tabular-nums ${
                              c.plannedBunks > 0 ? "text-status-danger" : "text-ink-secondary"
                            }`}
                          >
                            {c.plannedBunks}
                          </span>
                          <button
                            type="button"
                            disabled={c.plannedBunks >= c.remaining}
                            title={
                              c.remaining === 0
                                ? "0 classes remaining — increase Est. Rem or Sem Total to simulate bunks."
                                : "Simulate skipping 1 more class"
                            }
                            onClick={() =>
                              updateComponentField(
                                c.component_type,
                                "plannedBunks",
                                c.plannedBunks + 1
                              )
                            }
                            className="p-1 rounded text-ink-muted hover:text-ink-primary disabled:opacity-30"
                          >
                            <Plus className="h-3 w-3" />
                          </button>
                        </div>
                      </td>

                      {/* Min Attend for 85% */}
                      <td className="py-2.5 px-1.5 text-right">
                        <span className="text-[11px] text-ink-secondary">
                          {c.minMustAttend85} / {c.remaining}
                        </span>
                      </td>

                      {/* Can Bunk for 85% */}
                      <td className="py-2.5 pl-1.5 text-right">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${
                            c.canBunkMore85 > 0
                              ? "bg-status-safe/15 text-status-safe"
                              : "bg-surface-2 text-ink-muted"
                          }`}
                        >
                          {c.canBunkMore85 > 0 ? `+${c.canBunkMore85}` : "0"}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Per-Component Cards (Mobile View < md) */}
          <div className="block md:hidden space-y-3">
            {projection.components.map((c) => {
              const semTotal = c.conducted + c.remaining;
              const breakdownText = formatWeeklyBreakdown(c.weeklyBreakdown || {});
              return (
                <div
                  key={c.component_type}
                  className="rounded-lg border border-hairline bg-surface-1 p-3 space-y-2.5 text-xs font-mono"
                >
                  <div className="flex items-center justify-between border-b border-hairline pb-2">
                    <span className="font-bold text-brass">
                      {c.component_type} · {LTPS_NAMES[c.component_type] || c.component_type}
                    </span>
                    <span className="text-[11px] text-ink-muted">Wt: {c.weight} · {breakdownText}</span>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    <div>
                      <span className="text-ink-muted block">Weekly Hrs:</span>
                      <input
                        type="number"
                        min={0}
                        max={30}
                        value={c.weeklyHours ?? 0}
                        onChange={(e) =>
                          updateComponentField(
                            c.component_type,
                            "weeklyHours",
                            parseInt(e.target.value, 10)
                          )
                        }
                        className="w-full rounded border border-hairline bg-canvas px-2 py-1 text-ink-primary"
                      />
                    </div>
                    <div>
                      <span className="text-ink-muted block">Est. Remaining:</span>
                      <input
                        type="number"
                        min={0}
                        value={c.remaining}
                        onChange={(e) =>
                          updateComponentField(
                            c.component_type,
                            "remaining",
                            parseInt(e.target.value, 10)
                          )
                        }
                        className="w-full rounded border border-hairline bg-canvas px-2 py-1 text-ink-primary"
                      />
                    </div>
                    <div>
                      <span className="text-ink-muted block">Attended:</span>
                      <input
                        type="number"
                        min={0}
                        value={c.attended}
                        onChange={(e) =>
                          updateComponentField(
                            c.component_type,
                            "attended",
                            parseInt(e.target.value, 10)
                          )
                        }
                        className="w-full rounded border border-hairline bg-canvas px-2 py-1 text-status-safe font-bold"
                      />
                    </div>
                    <div>
                      <span className="text-ink-muted block">Conducted:</span>
                      <input
                        type="number"
                        min={0}
                        value={c.conducted}
                        onChange={(e) =>
                          updateComponentField(
                            c.component_type,
                            "conducted",
                            parseInt(e.target.value, 10)
                          )
                        }
                        className="w-full rounded border border-hairline bg-canvas px-2 py-1 text-ink-primary"
                      />
                    </div>
                    <div>
                      <span className="text-ink-muted block">Sem Total:</span>
                      <input
                        type="number"
                        min={c.conducted}
                        value={semTotal}
                        onChange={(e) =>
                          handleTotalChange(
                            c.component_type,
                            parseInt(e.target.value, 10),
                            c.conducted
                          )
                        }
                        className="w-full rounded border border-hairline bg-canvas px-2 py-1 text-ink-secondary"
                      />
                    </div>
                    <div className="flex flex-col justify-end">
                      <span className="text-ink-muted block">85% Margin:</span>
                      <div className="rounded border border-hairline bg-canvas px-2 py-1 text-ink-primary flex justify-between">
                        <span>Min {c.minMustAttend85}/{c.remaining}</span>
                        <span className={c.canBunkMore85 > 0 ? "text-status-safe font-bold" : ""}>
                          +{c.canBunkMore85}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-1.5 border-t border-hairline">
                    <span className="text-ink-muted">Planned Bunks:</span>
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        disabled={c.plannedBunks <= 0}
                        onClick={() =>
                          updateComponentField(
                            c.component_type,
                            "plannedBunks",
                            c.plannedBunks - 1
                          )
                        }
                        className="p-1 rounded bg-canvas border border-hairline disabled:opacity-30"
                      >
                        <Minus className="h-3 w-3" />
                      </button>
                      <span className="font-bold text-status-danger">{c.plannedBunks}</span>
                      <button
                        type="button"
                        disabled={c.plannedBunks >= c.remaining}
                        onClick={() =>
                          updateComponentField(
                            c.component_type,
                            "plannedBunks",
                            c.plannedBunks + 1
                          )
                        }
                        className="p-1 rounded bg-canvas border border-hairline disabled:opacity-30"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Live End-of-Semester Readout Bar (Full-Width 2-Part) */}
          <div className="rounded-xl border border-hairline bg-surface-1 p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
            {/* Left: Projected Score & Status */}
            <div className="flex items-center gap-3">
              <div
                className={`font-mono text-3xl font-extrabold tabular-nums tracking-tight ${statusText}`}
              >
                {projectedLabel}
              </div>

              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-display font-semibold text-ink-primary text-xs">
                    Projected Final Attendance
                  </span>
                  <StatusBadge
                    status={projection.status}
                    label={
                      projection.status === "safe"
                        ? "Safe (≥85%)"
                        : projection.status === "warn"
                          ? "Condonation (75–84%)"
                          : projection.status === "danger"
                            ? "Detention Risk (<75%)"
                            : "No classes yet"
                    }
                  />
                </div>
                <div className="mt-0.5 font-mono text-[11px] text-ink-muted tabular-nums">
                  Raw: {projection.projectedRawPct.toFixed(2)}% · Weighted:{" "}
                  {projection.projectedWeightedNum} / {projection.projectedWeightedDenom}
                </div>
              </div>
            </div>

            {/* Right: Weighted Bunk Trade-Off Line */}
            <div className="md:max-w-lg text-xs font-mono text-ink-secondary leading-relaxed bg-canvas border border-hairline rounded-lg p-2.5">
              {projection.status === "none" ? (
                <span>Enter Est. Rem or Sem Total above to project this subject.</span>
              ) : projection.projectedCeilPct >= 85 ? (
                <div className="flex items-start gap-1.5 text-status-safe">
                  <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{projection.tradeoffSummary85}</span>
                </div>
              ) : projection.is85Reachable ? (
                <div className="flex items-start gap-1.5 text-status-warn">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>
                    Below 85%! Reduce planned bunks or attend remaining classes to recover safe status. (75% Condonation: {projection.tradeoffSummary75})
                  </span>
                </div>
              ) : (
                <div className="flex items-start gap-1.5 text-status-danger">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>
                    85% mathematically unreachable. Switching to 75% Condonation threshold:{" "}
                    {projection.tradeoffSummary75}
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
