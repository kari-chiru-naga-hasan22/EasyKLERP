import React, { useState, useMemo, useEffect } from "react";
import { motion } from "framer-motion";
import { Calculator, Calendar, ChevronDown, ChevronUp, HelpCircle, Info, Minus, Plus, RotateCcw, SlidersHorizontal } from "lucide-react";
import { RadialGauge } from "@/components/RadialGauge";
import { StatusBadge } from "@/components/StatusBadge";
import type { AttendanceDiffRecord } from "@/lib/attendanceDiff";
import { calculateBunkAndRecovery, getComponentWeight, simulateAttendance } from "@/lib/attendanceMath";
import { AcademicCalendarModal } from "@/components/AcademicCalendarModal";
import { CalculatorGuideModal } from "@/components/CalculatorGuideModal";
import { EmptyTermCard } from "@/components/EmptyTermCard";
import { SubjectSemPlanner } from "@/components/SubjectSemPlanner";
import {
  getAcademicCalendarConfig,
  saveAcademicCalendarConfig,
  type AcademicCalendarConfig,
} from "@/lib/academicCalendar";
import {
  deriveDynamicSemesterBoundaries,
  forecastSemesterAttendance,
} from "@/lib/semesterEngine";
import type { AttendanceSubject, TcbrMode, TimetableResponse, TermDefaults } from "@/lib/types";

interface AttendancePageProps {
  subjects: AttendanceSubject[];
  timetable?: TimetableResponse | null;
  tcbrMode: TcbrMode;
  onModeChange: (mode: TcbrMode) => void;
  termDefaults?: TermDefaults;
  selectedYearLabel?: string;
  selectedSemLabel?: string;
  onSwitchToPrevTerm?: () => void;
  attendanceDiff?: AttendanceDiffRecord | null;
  onDismissDiff?: () => void;
}

function formatShortDate(isoDate: string): string {
  if (!isoDate) return "";
  const parts = isoDate.split("-");
  if (parts.length !== 3) return isoDate;
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const mIdx = parseInt(parts[1], 10) - 1;
  const day = parseInt(parts[2], 10);
  return `${day} ${months[mIdx] || parts[1]}`;
}

const MODE_TABS: { id: TcbrMode; label: string; desc: string }[] = [
  { id: "official", label: "Official Portal", desc: "Subtracts TCBR only when Fr Date = Y" },
  { id: "all_tcbr", label: "All TCBR Included", desc: "Subtracts TCBR for all components" },
  { id: "raw", label: "Raw (No TCBR)", desc: "Uses raw conducted hours for all" },
];

const LTPS_COLORS: Record<string, string> = {
  L: "bg-emerald",
  T: "bg-brass",
  P: "bg-status-safe/70",
  S: "bg-ink-secondary",
};

export const AttendancePage: React.FC<AttendancePageProps> = ({
  subjects,
  timetable,
  tcbrMode,
  onModeChange,
  termDefaults,
  selectedYearLabel,
  selectedSemLabel,
  onSwitchToPrevTerm,
  attendanceDiff,
  onDismissDiff,
}) => {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [simDeltas, setSimDeltas] = useState<
    Record<string, Record<string, { attend: number; skip: number }>>
  >({});
  const [showCalendarModal, setShowCalendarModal] = useState<boolean>(false);
  const [showGuideModal, setShowGuideModal] = useState<boolean>(false);
  const [calendarConfig, setCalendarConfig] = useState<AcademicCalendarConfig>(() => {
    const trackId = termDefaults?.track_id || "ug_sem_y3_y4";
    const yearLbl = selectedYearLabel || termDefaults?.academic_year_label || "2026-2027";
    const semLbl = selectedSemLabel || termDefaults?.semester_label || "Even Sem";
    if (
      termDefaults?.active_calendar &&
      termDefaults.active_calendar.semesterLabel?.toLowerCase() === semLbl.toLowerCase()
    ) {
      return termDefaults.active_calendar;
    }
    return getAcademicCalendarConfig(`${yearLbl}|${semLbl}`, trackId);
  });

  useEffect(() => {
    const trackId = termDefaults?.track_id || "ug_sem_y3_y4";
    const yearLbl = selectedYearLabel || termDefaults?.academic_year_label || "2026-2027";
    const semLbl = selectedSemLabel || termDefaults?.semester_label || "Even Sem";
    if (
      termDefaults?.active_calendar &&
      termDefaults.active_calendar.semesterLabel?.toLowerCase() === semLbl.toLowerCase()
    ) {
      setCalendarConfig(termDefaults.active_calendar);
    } else {
      setCalendarConfig(getAcademicCalendarConfig(`${yearLbl}|${semLbl}`, trackId));
    }
  }, [
    selectedYearLabel,
    selectedSemLabel,
    termDefaults?.track_id,
    termDefaults?.semester_label,
    termDefaults?.academic_year_label,
    termDefaults?.active_calendar,
  ]);

  const handleSaveCalendarConfig = (newCfg: AcademicCalendarConfig) => {
    saveAcademicCalendarConfig(newCfg);
    setCalendarConfig(newCfg);
  };

  // Support Early Registration: if registered courses are in Timetable but not in Attendance,
  // synthesize empty subject entries with 100% initial projection so students can plan early
  const displaySubjects = useMemo(() => {
    const list = [...subjects];
    const registeredCodes = new Set(subjects.map((s) => s.course_code.toUpperCase()));
    if (timetable?.weekly) {
      Object.values(timetable.weekly).forEach((slots) => {
        slots.forEach((slot) => {
          const code = (slot.course_code || "").trim().toUpperCase();
          if (code && !registeredCodes.has(code)) {
            registeredCodes.add(code);
            const emptyMetrics = {
              weighted_attended: 0,
              weighted_conducted: 0,
              effective_conducted: 0,
              attended: 0,
              absent: 0,
              tcbr: 0,
              percentage: 100,
              raw_percentage: 100,
              status: "safe" as const,
              bunk_85: {},
              bunk_75: {},
            };
            list.push({
              course_code: code,
              course_name: slot.course_name || code,
              academic_year: "",
              semester: "",
              components: [],
              modes: {
                official: emptyMetrics,
                all_tcbr: emptyMetrics,
                raw: emptyMetrics,
              },
            });
          }
        });
      });
    }
    return list;
  }, [subjects, timetable]);

  const toggleExpand = (code: string) =>
    setExpanded((prev) => ({ ...prev, [code]: !prev[code] }));

  const updateDelta = (code: string, ltps: string, field: "attend" | "skip", delta: number) => {
    setSimDeltas((prev) => {
      const subj = prev[code] || {};
      const cur = subj[ltps] || { attend: 0, skip: 0 };
      const nextVal = Math.max(0, cur[field] + delta);
      return {
        ...prev,
        [code]: {
          ...subj,
          [ltps]: { ...cur, [field]: nextVal },
        },
      };
    });
  };

  const resetSim = (code: string) =>
    setSimDeltas((prev) => {
      const copy = { ...prev };
      delete copy[code];
      return copy;
    });

  const safeCount = displaySubjects.filter((s) => s.modes[tcbrMode].percentage >= 85).length;
  const warnCount = displaySubjects.filter(
    (s) => s.modes[tcbrMode].percentage >= 75 && s.modes[tcbrMode].percentage < 85
  ).length;
  const dangerCount = displaySubjects.filter((s) => s.modes[tcbrMode].percentage < 75).length;

  const tcbrImprovedCount = displaySubjects.filter(
    (s) => s.modes.all_tcbr.percentage > s.modes.official.percentage
  ).length;

  const [customLastWorkingDay, setCustomLastWorkingDay] = useState<string>("");
  const [extraHolidaysCount, setExtraHolidaysCount] = useState<number>(0);
  const [showForecastAdjust, setShowForecastAdjust] = useState(false);
  const [showToolsPanel, setShowToolsPanel] = useState(false);

  const dynamicBoundaries = useMemo(
    () =>
      deriveDynamicSemesterBoundaries({
        yearLabel: selectedYearLabel || calendarConfig.academicYear || "",
        semLabel: selectedSemLabel || calendarConfig.semesterLabel || "",
        calendarConfig,
      }),
    [selectedYearLabel, selectedSemLabel, calendarConfig]
  );

  const semesterForecast = useMemo(
    () =>
      forecastSemesterAttendance({
        subjects: displaySubjects,
        weeklyTimetable: timetable?.weekly,
        boundaries: dynamicBoundaries,
        holidays: calendarConfig.holidays || [],
        tcbrMode,
        customLastWorkingDay: customLastWorkingDay || undefined,
        extraHolidaysCount,
      }),
    [displaySubjects, timetable?.weekly, dynamicBoundaries, calendarConfig.holidays, tcbrMode, customLastWorkingDay, extraHolidaysCount]
  );

  const forecastByCode = useMemo(
    () => new Map(semesterForecast.subjects.map((f) => [f.course_code.trim().toUpperCase(), f])),
    [semesterForecast.subjects]
  );

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Header & Collapsible Simulate & Forecast Toggle */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pb-3.5 border-b border-hairline">
        <div>
          <div className="font-mono text-[10px] uppercase tracking-widest text-ink-muted">
            Weighted Engine · L=100 · T=100 · P=50 · S=25
          </div>
          <h1 className="mt-1 font-display text-2xl lg:text-3xl font-bold tracking-tight text-ink-primary">
            Attendance Register
          </h1>
        </div>

        <button
          type="button"
          onClick={() => setShowToolsPanel((v) => !v)}
          aria-expanded={showToolsPanel}
          className={`inline-flex items-center justify-between sm:justify-center gap-2 rounded-xl border px-3.5 py-2.5 min-h-[44px] text-xs font-mono transition-colors ${
            showToolsPanel
              ? "border-emerald/50 bg-emerald/10 text-emerald"
              : "border-hairline bg-surface-1 text-ink-primary hover:border-emerald/40"
          }`}
        >
          <span className="inline-flex items-center gap-2">
            <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
            <span className="font-semibold">Simulate &amp; Forecast</span>
            <span className="hidden sm:inline text-ink-muted">
              · {MODE_TABS.find((m) => m.id === tcbrMode)?.label}
              {displaySubjects.length > 0 ? ` · ${semesterForecast.estimatedRemainingWorkingDays}d left` : ""}
            </span>
          </span>
          {showToolsPanel ? (
            <ChevronUp className="h-4 w-4 shrink-0" />
          ) : (
            <ChevronDown className="h-4 w-4 shrink-0" />
          )}
        </button>
      </div>

      {/* Collapsible Simulate & Forecast Drawer (Calendar, Guide, TCBR Mode, Semester Forecast) */}
      {showToolsPanel && (
        <div className="rounded-xl border border-hairline bg-surface-1 p-3.5 sm:p-4 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowCalendarModal(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-hairline bg-canvas px-3 py-2 min-h-[44px] text-xs font-mono text-ink-secondary hover:text-ink-primary hover:border-emerald/40 transition-colors"
                title="Configure Academic Calendar, Semester Window & Declared Holidays"
              >
                <Calendar className="h-3.5 w-3.5 text-emerald shrink-0" />
                <span>
                  {calendarConfig.shortLabel || "Y23/Y24"} · {calendarConfig.semesterLabel || "Even Sem"} ({formatShortDate(calendarConfig.classworkStart)} – {formatShortDate(calendarConfig.lastInstructionDay)})
                </span>
              </button>

              <button
                type="button"
                onClick={() => setShowGuideModal(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-hairline bg-canvas px-3 py-2 min-h-[44px] text-xs font-mono text-ink-secondary hover:text-ink-primary hover:border-emerald/40 transition-colors"
                title="How KL Attendance Weights, TCBR & Bunk Planner Work"
              >
                <HelpCircle className="h-3.5 w-3.5 text-brass shrink-0" />
                <span>Guide</span>
              </button>
            </div>

            <div className="inline-flex w-full sm:w-auto rounded-xl border border-hairline bg-canvas p-1 overflow-x-auto">
              {MODE_TABS.map((t) => {
                const active = tcbrMode === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => onModeChange(t.id)}
                    title={t.desc}
                    className={`relative flex-1 sm:flex-initial whitespace-nowrap rounded-lg px-3 py-2 min-h-[40px] text-xs font-medium transition-colors ${
                      active ? "text-canvas font-semibold" : "text-ink-secondary hover:text-ink-primary"
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="tcbr-mode-pill"
                        transition={{ type: "spring", stiffness: 420, damping: 34 }}
                        className="absolute inset-0 rounded-lg bg-emerald"
                      />
                    )}
                    <span className="relative z-10">{t.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {displaySubjects.length > 0 && (
            <div className="rounded-xl border border-hairline bg-canvas px-3.5 py-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono tabular-nums">
                  <span className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-emerald">
                    <Calendar className="h-3.5 w-3.5" />
                    <span>Auto Semester Forecast</span>
                  </span>
                  <span className="text-ink-secondary">
                    Working Days Left:{" "}
                    <strong className="text-ink-primary">{semesterForecast.estimatedRemainingWorkingDays}</strong>
                  </span>
                  <span className="text-ink-secondary">
                    Est. Holidays:{" "}
                    <strong className="text-brass">{semesterForecast.estimatedHolidaysLeft}</strong>
                  </span>
                  <span className="text-ink-secondary">
                    Factor:{" "}
                    <strong className="text-ink-primary">
                      {Math.round(semesterForecast.empiricalWorkingFactor * 100)}%
                    </strong>
                  </span>
                  <span className="text-ink-secondary">
                    Last Day:{" "}
                    <strong className="text-ink-primary">
                      {formatShortDate(customLastWorkingDay || dynamicBoundaries.lastWorkingDay)}
                    </strong>
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowForecastAdjust((v) => !v)}
                  className="rounded-lg border border-hairline bg-surface-1 px-3 py-1.5 min-h-[38px] font-mono text-[11px] text-ink-secondary hover:text-ink-primary transition-colors"
                >
                  {showForecastAdjust ? "Hide Adjust" : "Adjust Last Day / Holidays"}
                </button>
              </div>
              {showForecastAdjust && (
                <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-hairline text-xs font-mono">
                  <label className="flex items-center gap-2 text-ink-secondary">
                    <span>Last Working Day:</span>
                    <input
                      type="date"
                      value={customLastWorkingDay || dynamicBoundaries.lastWorkingDay}
                      onChange={(e) => setCustomLastWorkingDay(e.target.value)}
                      className="rounded-lg border border-hairline bg-surface-1 px-2.5 py-1.5 min-h-[44px] sm:min-h-0 text-base sm:text-xs text-ink-primary"
                    />
                  </label>
                  <label className="flex items-center gap-2 text-ink-secondary">
                    <span>Extra Holidays:</span>
                    <input
                      type="number"
                      min={0}
                      max={30}
                      value={extraHolidaysCount}
                      onChange={(e) => setExtraHolidaysCount(Math.max(0, Number(e.target.value) || 0))}
                      className="w-20 rounded-lg border border-hairline bg-surface-1 px-2.5 py-1.5 min-h-[44px] sm:min-h-0 text-center text-base sm:text-xs text-ink-primary"
                    />
                  </label>
                  {(customLastWorkingDay || extraHolidaysCount > 0) && (
                    <button
                      type="button"
                      onClick={() => {
                        setCustomLastWorkingDay("");
                        setExtraHolidaysCount(0);
                      }}
                      className="min-h-[38px] px-2 text-xs text-brass underline"
                    >
                      Reset
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* TCBR Delta Notice */}
      {tcbrImprovedCount > 0 && (
        <div className="flex items-center gap-2.5 rounded-lg border border-emerald/30 bg-emerald/10 px-3.5 py-2 text-xs text-ink-primary">
          <Info className="h-4 w-4 text-emerald shrink-0" />
          <span>
            <strong className="font-mono text-emerald">{tcbrImprovedCount}</strong>{" "}
            {tcbrImprovedCount === 1 ? "subject improves" : "subjects improve"} under{" "}
            <strong>All TCBR Included</strong> compared to Official Portal Fr-Date filtering.
          </span>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
        <div className="rounded-xl border border-hairline bg-surface-1 p-3 sm:p-4">
          <div className="font-mono text-[10px] sm:text-[11px] uppercase tracking-wider text-ink-secondary">
            Total Subjects
          </div>
          <div className="mt-1 font-mono text-xl sm:text-2xl font-bold tabular-nums text-ink-primary">
            {displaySubjects.length}
          </div>
        </div>
        <div className="rounded-xl border border-status-safe/30 bg-surface-1 p-3 sm:p-4">
          <div className="font-mono text-[10px] sm:text-[11px] uppercase tracking-wider text-status-safe">
            Safe (≥85%)
          </div>
          <div className="mt-1 font-mono text-xl sm:text-2xl font-bold tabular-nums text-status-safe">
            {safeCount}
          </div>
        </div>
        <div className="rounded-xl border border-status-warn/30 bg-surface-1 p-3 sm:p-4">
          <div className="font-mono text-[10px] sm:text-[11px] uppercase tracking-wider text-status-warn">
            Condonation (75–84%)
          </div>
          <div className="mt-1 font-mono text-xl sm:text-2xl font-bold tabular-nums text-status-warn">
            {warnCount}
          </div>
        </div>
        <div className="rounded-xl border border-status-danger/30 bg-surface-1 p-3 sm:p-4">
          <div className="font-mono text-[10px] sm:text-[11px] uppercase tracking-wider text-status-danger">
            Detention Risk (&lt;75%)
          </div>
          <div className="mt-1 font-mono text-xl sm:text-2xl font-bold tabular-nums text-status-danger">
            {dangerCount}
          </div>
        </div>
      </div>

      {/* Subject Master-Detail Inspector List */}
      <div className="space-y-3">
        {displaySubjects.map((subj) => {
          const m = subj.modes[tcbrMode];
          const officialPct = subj.modes.official.percentage;
          const allTcbrPct = subj.modes.all_tcbr.percentage;
          const isOpen = !!expanded[subj.course_code];
          const deltas = simDeltas[subj.course_code] || {};
          const hasSim = Object.values(deltas).some((d) => d.attend > 0 || d.skip > 0);
          const simResult = hasSim ? simulateAttendance(m, deltas) : null;

          // Visual LTPS Weight Contribution
          const compWeights = subj.components.map((c) => {
            const w = getComponentWeight(c.ltps);
            const eff =
              tcbrMode === "raw"
                ? c.conducted
                : tcbrMode === "all_tcbr"
                  ? Math.max(0, c.conducted - c.tcbr)
                  : Math.max(0, c.conducted - (c.fr_date === "Y" ? c.tcbr : 0));
            return { ltps: c.ltps, weightedCon: eff * w };
          });
          const totalWeightCon = compWeights.reduce((acc, x) => acc + x.weightedCon, 0);

          return (
            <div
              key={subj.course_code}
              className="rounded-xl border border-hairline bg-surface-1 overflow-hidden"
            >
              {/* Summary Row */}
              <button
                onClick={() => toggleExpand(subj.course_code)}
                className="flex w-full flex-col lg:flex-row lg:items-center justify-between gap-4 p-4 lg:p-5 text-left hover:bg-surface-2/50 transition-colors"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded bg-canvas border border-hairline px-2 py-0.5 font-mono text-xs font-semibold text-brass">
                      {subj.course_code}
                    </span>
                    <span className="font-display text-sm lg:text-base font-semibold text-ink-primary">
                      {subj.course_name}
                    </span>
                    {allTcbrPct > officialPct && tcbrMode === "official" && (
                      <span className="rounded border border-status-safe/35 bg-status-safe/10 px-2 py-0.5 text-[11px] font-mono text-status-safe">
                        All-TCBR: {allTcbrPct}%
                      </span>
                    )}
                  </div>

                  {/* Visual LTPS Weight Bar */}
                  {totalWeightCon > 0 && (
                    <div className="mt-2.5 flex items-center gap-2 max-w-md">
                      <div className="flex h-1.5 flex-1 overflow-hidden rounded-full bg-surface-2">
                        {compWeights.map((cw, idx) => {
                          const share = (cw.weightedCon / totalWeightCon) * 100;
                          if (share <= 0) return null;
                          return (
                            <div
                              key={`${cw.ltps}-${idx}`}
                              style={{ width: `${share}%` }}
                              title={`${cw.ltps}: ${Math.round(share)}% of subject weight`}
                              className={`${LTPS_COLORS[cw.ltps] || "bg-emerald"} border-r border-canvas last:border-r-0`}
                            />
                          );
                        })}
                      </div>
                      <span className="font-mono text-[10px] text-ink-muted">
                        {compWeights.map((c) => c.ltps).join("+")}
                      </span>
                    </div>
                  )}

                  <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-ink-secondary font-mono tabular-nums">
                    <span>
                      Weighted: {m.weighted_attended} / {m.weighted_conducted}
                    </span>
                    <span>·</span>
                    <span>Raw: {m.raw_percentage.toFixed(2)}%</span>
                    <span>·</span>
                    <span>TCBR: {m.tcbr}h</span>
                    {(() => {
                      const fc = forecastByCode.get(subj.course_code.trim().toUpperCase());
                      if (!fc || fc.estimatedRemainingWeightedDenom <= 0) return null;
                      return (
                        <>
                          <span>·</span>
                          <span className="text-emerald">
                            Max Final: {fc.maxPossibleFinalPct}% · {fc.maxSafeBunks85} Safe Bunks
                          </span>
                        </>
                      );
                    })()}
                  </div>
                </div>

                {/* Quick Bunk / Recovery Chips + Status Badge */}
                <div className="flex items-center justify-between lg:justify-end gap-4 shrink-0">
                  <div className="flex flex-wrap gap-1.5">
                    {Object.entries(m.bunk_85).map(([ltps, br]) => (
                      <span
                        key={ltps}
                        className={`rounded-md border px-2 py-1 text-[11px] font-mono tabular-nums ${
                          br.recover > 0
                            ? "border-status-danger/35 bg-status-danger/10 text-status-danger"
                            : "border-hairline bg-canvas text-ink-secondary"
                        }`}
                      >
                        {br.recover > 0
                          ? `Need +${br.recover} ${ltps} (85%)`
                          : `Skip ${br.skippable} ${ltps} (≥85%)`}
                      </span>
                    ))}
                  </div>

                  <div className="flex items-center gap-3">
                    <StatusBadge status={m.status} label={`${m.percentage}%`} />
                    {isOpen ? (
                      <ChevronUp className="h-4 w-4 text-ink-secondary" />
                    ) : (
                      <ChevronDown className="h-4 w-4 text-ink-secondary" />
                    )}
                  </div>
                </div>
              </button>

              {/* Expanded Inspector + Tactile Simulator */}
              {isOpen && (
                <div className="border-t border-hairline bg-canvas p-3.5 sm:p-5 space-y-5">
                  {/* Mobile Stacked Component Cards (< 768px) */}
                  <div className="md:hidden space-y-2.5">
                    {subj.components.map((c, idx) => {
                      const diffItem = attendanceDiff?.items.find(
                        (d) =>
                          d.course_code.toUpperCase() === subj.course_code.toUpperCase() &&
                          d.ltps.toUpperCase() === c.ltps.toUpperCase()
                      );
                      return (
                        <div
                          key={`${c.ltps}-mob-${idx}`}
                          className="rounded-xl border border-hairline bg-surface-1 p-3 font-mono tabular-nums"
                        >
                          <div className="flex items-center justify-between gap-2 pb-2 border-b border-hairline">
                            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs min-w-0">
                              <span className="font-bold text-brass whitespace-nowrap">Type {c.ltps}</span>
                              <span className="text-ink-muted whitespace-nowrap">· W{getComponentWeight(c.ltps)}</span>
                              <span className="text-ink-secondary truncate">· Sec {c.section}</span>
                            </div>
                            <div className="flex items-center gap-2 shrink-0 whitespace-nowrap">
                              <span
                                className={`rounded px-1.5 py-0.5 text-[10px] whitespace-nowrap ${
                                  c.fr_date === "Y"
                                    ? "bg-status-safe/15 text-status-safe"
                                    : "bg-surface-2 text-ink-muted"
                                }`}
                              >
                                Fr {c.fr_date}
                              </span>
                              <span className="text-xs font-bold text-ink-primary">
                                {c.portal_component_pct}%
                              </span>
                            </div>
                          </div>
                          <div className="mt-2 grid grid-cols-4 gap-2 text-[11px]">
                            <div>
                              <div className="text-[10px] uppercase text-ink-muted">Cond</div>
                              <div className="font-semibold text-ink-primary">{c.conducted}</div>
                            </div>
                            <div>
                              <div className="text-[10px] uppercase text-ink-muted">Att</div>
                              <div className="font-semibold text-status-safe">
                                {c.attended}
                                {diffItem && diffItem.deltaAttended !== 0 && (
                                  <span className="ml-1 rounded bg-status-safe/15 px-1 text-[10px]">
                                    {diffItem.deltaAttended > 0
                                      ? `+${diffItem.deltaAttended}`
                                      : diffItem.deltaAttended}
                                  </span>
                                )}
                              </div>
                            </div>
                            <div>
                              <div className="text-[10px] uppercase text-ink-muted">Abs</div>
                              <div className="font-semibold text-status-danger">
                                {c.absent}
                                {diffItem && diffItem.deltaAbsent !== 0 && (
                                  <span className="ml-1 rounded bg-status-danger/15 px-1 text-[10px]">
                                    {diffItem.deltaAbsent > 0
                                      ? `+${diffItem.deltaAbsent}`
                                      : diffItem.deltaAbsent}
                                  </span>
                                )}
                              </div>
                            </div>
                            <div className="text-right">
                              <div className="text-[10px] uppercase text-ink-muted">TCBR</div>
                              <div className="font-semibold text-brass">{c.tcbr}</div>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Desktop Component Table (>= 768px) */}
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-hairline text-ink-muted font-mono uppercase text-[10px]">
                          <th className="py-2 pr-3 font-medium">Component</th>
                          <th className="py-2 px-3 font-medium">Weight</th>
                          <th className="py-2 px-3 font-medium">Section</th>
                          <th className="py-2 px-3 font-medium">Fr Date</th>
                          <th className="py-2 px-3 font-medium text-right">Conducted</th>
                          <th className="py-2 px-3 font-medium text-right">Attended</th>
                          <th className="py-2 px-3 font-medium text-right">Absent</th>
                          <th className="py-2 px-3 font-medium text-right">TCBR</th>
                          <th className="py-2 pl-3 font-medium text-right">Portal %</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-hairline font-mono tabular-nums">
                        {subj.components.map((c, idx) => (
                          <tr key={`${c.ltps}-${idx}`}>
                            <td className="py-2.5 pr-3 font-semibold text-brass">{c.ltps}</td>
                            <td className="py-2.5 px-3 text-ink-secondary">
                              {getComponentWeight(c.ltps)}
                            </td>
                            <td className="py-2.5 px-3 text-ink-primary">{c.section}</td>
                            <td className="py-2.5 px-3">
                              <span
                                className={`rounded px-1.5 py-0.5 text-[10px] ${
                                  c.fr_date === "Y"
                                    ? "bg-status-safe/15 text-status-safe"
                                    : "bg-surface-2 text-ink-muted"
                                }`}
                              >
                                {c.fr_date}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 text-right text-ink-primary">
                              {c.conducted}
                            </td>
                            <td className="py-2.5 px-3 text-right text-status-safe">
                              <span>{c.attended}</span>
                              {(() => {
                                const diffItem = attendanceDiff?.items.find(
                                  (d) =>
                                    d.course_code.toUpperCase() === subj.course_code.toUpperCase() &&
                                    d.ltps.toUpperCase() === c.ltps.toUpperCase()
                                );
                                if (!diffItem || diffItem.deltaAttended === 0) return null;
                                return (
                                  <span className="ml-1.5 rounded bg-status-safe/15 px-1 py-0.5 text-[10px] font-bold text-status-safe">
                                    {diffItem.deltaAttended > 0 ? `+${diffItem.deltaAttended}` : diffItem.deltaAttended}
                                  </span>
                                );
                              })()}
                            </td>
                            <td className="py-2.5 px-3 text-right text-status-danger">
                              <span>{c.absent}</span>
                              {(() => {
                                const diffItem = attendanceDiff?.items.find(
                                  (d) =>
                                    d.course_code.toUpperCase() === subj.course_code.toUpperCase() &&
                                    d.ltps.toUpperCase() === c.ltps.toUpperCase()
                                );
                                if (!diffItem || diffItem.deltaAbsent === 0) return null;
                                return (
                                  <span className="ml-1.5 rounded bg-status-danger/15 px-1 py-0.5 text-[10px] font-bold text-status-danger">
                                    {diffItem.deltaAbsent > 0 ? `+${diffItem.deltaAbsent}` : diffItem.deltaAbsent}
                                  </span>
                                );
                              })()}
                            </td>
                            <td className="py-2.5 px-3 text-right text-brass">{c.tcbr}</td>
                            <td className="py-2.5 pl-3 text-right text-ink-primary">
                              {c.portal_component_pct}%
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Bunk & Recovery Thresholds + Tactile What-If Simulator */}
                  {(() => {
                    const ttTypes = timetable?.weekly
                      ? Array.from(
                          new Set(
                            Object.values(timetable.weekly)
                              .flat()
                              .filter(
                                (slot) =>
                                  (slot.course_code || "").trim().toUpperCase() ===
                                  subj.course_code.trim().toUpperCase()
                              )
                              .map((slot) => (slot.ltps || "L").trim().toUpperCase().slice(0, 1))
                          )
                        )
                      : [];
                    const compTypes = Array.from(
                      new Set(subj.components.map((c) => c.ltps).filter(Boolean))
                    );
                    const bunkKeys = Object.keys(m.bunk_85 || {});
                    const activeTypes =
                      bunkKeys.length > 0
                        ? bunkKeys
                        : compTypes.length > 0
                          ? compTypes
                          : ttTypes.length > 0
                            ? ttTypes
                            : ["L"];

                    return (
                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                        <div className="rounded-xl border border-hairline bg-surface-1 p-4">
                          <div className="text-xs font-semibold text-ink-primary mb-3">
                            Bunk &amp; Recovery Thresholds (85% Safe vs 75% Detention)
                          </div>
                          {m.weighted_conducted <= 0 ? (
                            <div className="rounded-lg border border-hairline bg-canvas px-3 py-3 text-xs font-mono text-ink-secondary leading-relaxed">
                              No classes conducted yet — thresholds will appear once attendance is posted.
                            </div>
                          ) : (
                            <div className="space-y-2 text-xs font-mono tabular-nums">
                              {activeTypes.map((ltps) => {
                                const w = getComponentWeight(ltps);
                                const b85 =
                                  m.bunk_85?.[ltps] ||
                                  calculateBunkAndRecovery(m.weighted_attended, m.weighted_conducted, w, 85);
                                const b75 =
                                  m.bunk_75?.[ltps] ||
                                  calculateBunkAndRecovery(m.weighted_attended, m.weighted_conducted, w, 75);
                                return (
                                  <div
                                    key={ltps}
                                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-hairline bg-canvas px-3 py-2"
                                  >
                                    <span className="font-semibold text-brass">Type {ltps}</span>
                                    <span className="text-ink-secondary">
                                      85%:{" "}
                                      <strong className={b85.recover > 0 ? "text-status-warn" : "text-status-safe"}>
                                        {b85.recover > 0
                                          ? `Attend +${b85.recover}`
                                          : `Can miss ${b85.skippable}`}
                                      </strong>
                                    </span>
                                    <span className="text-ink-secondary">
                                      75%:{" "}
                                      <strong className={b75.recover > 0 ? "text-status-danger" : "text-ink-primary"}>
                                        {b75.recover > 0
                                          ? `Attend +${b75.recover}`
                                          : `Can miss ${b75.skippable}`}
                                      </strong>
                                    </span>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>

                        <div className="rounded-xl border border-hairline bg-surface-1 p-4">
                          <div className="flex items-center justify-between mb-3">
                            <div className="flex items-center gap-1.5 text-xs font-semibold text-ink-primary">
                              <Calculator className="h-3.5 w-3.5 text-emerald" />
                              <span>What-If Class Simulator</span>
                            </div>
                            {hasSim && (
                              <button
                                type="button"
                                onClick={() => resetSim(subj.course_code)}
                                className="inline-flex items-center gap-1 font-mono text-[11px] text-ink-secondary hover:text-ink-primary"
                              >
                                <RotateCcw className="h-3 w-3" /> Reset
                              </button>
                            )}
                          </div>

                          <div className="flex flex-col sm:flex-row items-center gap-4">
                            <div className="flex-1 w-full space-y-2">
                              {activeTypes.map((ltps) => {
                                const cur = deltas[ltps] || { attend: 0, skip: 0 };
                                return (
                                  <div
                                    key={ltps}
                                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-hairline bg-canvas px-3 py-2 text-xs font-mono"
                                  >
                                    <span className="font-semibold text-brass w-8">{ltps}</span>
                                    <div className="flex items-center gap-1.5">
                                      <span className="text-[11px] text-status-safe">Attend</span>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          updateDelta(subj.course_code, ltps, "attend", -1)
                                        }
                                        aria-label={`Decrease attend simulation for ${ltps}`}
                                        className="inline-flex items-center justify-center rounded-lg border border-hairline bg-surface-1 min-h-[40px] min-w-[40px] sm:min-h-[30px] sm:min-w-[30px] text-ink-primary hover:bg-surface-2"
                                      >
                                        <Minus className="h-3.5 w-3.5" />
                                      </button>
                                      <span className="w-5 text-center tabular-nums text-ink-primary">
                                        {cur.attend}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          updateDelta(subj.course_code, ltps, "attend", 1)
                                        }
                                        aria-label={`Increase attend simulation for ${ltps}`}
                                        className="inline-flex items-center justify-center rounded-lg border border-hairline bg-surface-1 min-h-[40px] min-w-[40px] sm:min-h-[30px] sm:min-w-[30px] text-ink-primary hover:bg-surface-2"
                                      >
                                        <Plus className="h-3.5 w-3.5" />
                                      </button>
                                    </div>

                                    <div className="flex items-center gap-1.5">
                                      <span className="text-[11px] text-status-danger">Skip</span>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          updateDelta(subj.course_code, ltps, "skip", -1)
                                        }
                                        aria-label={`Decrease skip simulation for ${ltps}`}
                                        className="inline-flex items-center justify-center rounded-lg border border-hairline bg-surface-1 min-h-[40px] min-w-[40px] sm:min-h-[30px] sm:min-w-[30px] text-ink-primary hover:bg-surface-2"
                                      >
                                        <Minus className="h-3.5 w-3.5" />
                                      </button>
                                      <span className="w-5 text-center tabular-nums text-ink-primary">
                                        {cur.skip}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => updateDelta(subj.course_code, ltps, "skip", 1)}
                                        aria-label={`Increase skip simulation for ${ltps}`}
                                        className="inline-flex items-center justify-center rounded-lg border border-hairline bg-surface-1 min-h-[40px] min-w-[40px] sm:min-h-[30px] sm:min-w-[30px] text-ink-primary hover:bg-surface-2"
                                      >
                                        <Plus className="h-3.5 w-3.5" />
                                      </button>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>

                            {/* Live Radial Projection */}
                            <div className="flex flex-col items-center justify-center rounded-xl border border-hairline bg-canvas p-3 shrink-0 min-w-[120px]">
                              <RadialGauge
                                value={simResult ? simResult.percentage : m.percentage}
                                size={76}
                                strokeWidth={6}
                                status={simResult ? simResult.status : m.status}
                                label={`${simResult ? simResult.percentage : m.percentage}%`}
                                sublabel={simResult ? "PROJ" : "NOW"}
                              />
                              <div className="mt-2">
                                <StatusBadge
                                  status={simResult ? simResult.status : m.status}
                                  label={
                                    simResult
                                      ? `${simResult.rawPercentage.toFixed(1)}% raw`
                                      : `${m.raw_percentage.toFixed(1)}% raw`
                                  }
                                />
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })()}

                  {/* Full-Semester Projection & Self-Check Planner (Full Width) */}
                  <div className="pt-1">
                    <SubjectSemPlanner
                      subject={subj}
                      timetable={timetable || null}
                      calendarConfig={calendarConfig}
                      tcbrMode={tcbrMode}
                      onOpenGuide={() => setShowGuideModal(true)}
                    />
                  </div>
                </div>
              )}
            </div>
          );
        })}

        {displaySubjects.length === 0 && (
          <EmptyTermCard
            yearLabel={selectedYearLabel || termDefaults?.academic_year_label || "2026-2027"}
            semLabel={selectedSemLabel || termDefaults?.semester_label || "Even Sem"}
            classworkStart={calendarConfig.classworkStart}
            onSwitchToFallback={
              (selectedSemLabel || "").toLowerCase().includes("odd")
                ? undefined
                : onSwitchToPrevTerm
            }
          />
        )}
      </div>

      {/* Academic Calendar & Working Days Modal */}
      {showCalendarModal && (
        <AcademicCalendarModal
          isOpen={showCalendarModal}
          onClose={() => setShowCalendarModal(false)}
          config={calendarConfig}
          onSave={handleSaveCalendarConfig}
        />
      )}

      {/* Interactive Calculator Guide Modal */}
      <CalculatorGuideModal
        isOpen={showGuideModal}
        onClose={() => setShowGuideModal(false)}
      />
    </div>
  );
};
