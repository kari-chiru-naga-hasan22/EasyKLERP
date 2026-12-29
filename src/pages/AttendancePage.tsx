import React, { useEffect, useMemo, useState } from "react";
import { ChevronDown, Minus, Plus } from "lucide-react";
import { AcademicCalendarModal } from "@/components/AcademicCalendarModal";
import { CalculatorGuideModal } from "@/components/CalculatorGuideModal";
import { CrtAttendanceStrip } from "@/components/CrtAttendanceStrip";
import { EmptyTermCard } from "@/components/EmptyTermCard";
import { SkipChips } from "@/components/SkipChips";
import { SubjectSemPlanner } from "@/components/SubjectSemPlanner";
import { Button, Field, Figure, IconButton, Meter, PageTitle, Panel, Segmented, STATUS_TEXT } from "@/components/ui";
import { resolveCalendarConfig, saveAcademicCalendarConfig, type AcademicCalendarConfig } from "@/lib/academicCalendar";
import type { AttendanceDiffRecord } from "@/lib/attendanceDiff";
import { calculateBunkAndRecovery, getComponentWeight, hasClasses, simulateAttendance } from "@/lib/attendanceMath";
import { inferSlotLtps } from "@/lib/morningTriage";
import { withTimetableSubjects } from "@/lib/registeredSubjects";
import { deriveDynamicSemesterBoundaries } from "@/lib/semesterEngine";
import { forecastSemesterAttendance } from "@/lib/semesterForecast";
import { classTypeName, plural, readableName, shortDate } from "@/lib/text";
import {
  detectCrtSchedule,
  isCrtDay,
  readManualCrtCluster,
  saveManualCrtCluster,
  type CrtCluster,
} from "@/lib/crtSchedule";
import { useIstToday } from "@/hooks/useIstToday";
import type { AttendanceSubject, BunkRecovery, CrtAttendanceResponse, TcbrMode, TermDefaults, TimetableResponse } from "@/lib/types";

interface AttendancePageProps {
  subjects: AttendanceSubject[];
  timetable?: TimetableResponse | null;
  tcbrMode: TcbrMode;
  onModeChange: (mode: TcbrMode) => void;
  termDefaults?: TermDefaults;
  selectedYearLabel?: string;
  selectedSemLabel?: string;
  onSwitchToPrevTerm?: () => void;
  prevTermLabel?: string;
  attendanceDiff?: AttendanceDiffRecord | null;
  crtAttendance?: CrtAttendanceResponse | null;
  userKey?: string;
}

const MODES: { id: TcbrMode; label: string }[] = [
  { id: "official", label: "ERP Live" },
  { id: "all_tcbr", label: "TCBRs added" },
  { id: "raw", label: "No TCBRs" },
];

const Stepper: React.FC<{ label: string; value: number; onChange: (delta: number) => void }> = ({ label, value, onChange }) => (
  <div className="flex items-center" role="group" aria-label={label}>
    <IconButton label={`${label}: one less`} disabled={value === 0} onClick={() => onChange(-1)}>
      <Minus className="h-4 w-4" />
    </IconButton>
    <span className="w-7 text-center font-semibold tabular-nums">{value}</span>
    <IconButton label={`${label}: one more`} onClick={() => onChange(1)}>
      <Plus className="h-4 w-4" />
    </IconButton>
  </div>
);

const limitText = (b: BunkRecovery) => (b.recover > 0 ? `attend ${b.recover}` : `can miss ${b.skippable}`);
const signed = (n: number) => (n > 0 ? `+${n}` : String(n));

export const AttendancePage: React.FC<AttendancePageProps> = ({
  subjects,
  timetable,
  tcbrMode,
  onModeChange,
  termDefaults,
  selectedYearLabel,
  selectedSemLabel,
  onSwitchToPrevTerm,
  prevTermLabel,
  attendanceDiff,
  crtAttendance,
  userKey = "",
}) => {
  const todayIso = useIstToday();
  const [manualCrtCluster, setManualCrtCluster] = useState<CrtCluster | null>(() =>
    readManualCrtCluster(userKey)
  );
  useEffect(() => {
    setManualCrtCluster(readManualCrtCluster(userKey));
  }, [userKey]);
  const crtSchedule = useMemo(
    () => detectCrtSchedule(timetable?.weekly, manualCrtCluster),
    [timetable?.weekly, manualCrtCluster]
  );
  const crtIsToday = useMemo(() => isCrtDay(crtSchedule, todayIso), [crtSchedule, todayIso]);
  const handleSelectCrtCluster = (cluster: CrtCluster) => {
    saveManualCrtCluster(userKey, cluster);
    setManualCrtCluster(cluster);
  };
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [simDeltas, setSimDeltas] = useState<
    Record<string, Record<string, { attend: number; skip: number }>>
  >({});
  const [showCalendarModal, setShowCalendarModal] = useState<boolean>(false);
  const [showGuideModal, setShowGuideModal] = useState<boolean>(false);
  const [calendarConfig, setCalendarConfig] = useState<AcademicCalendarConfig>(() =>
    resolveCalendarConfig(termDefaults, selectedYearLabel, selectedSemLabel)
  );

  useEffect(() => {
    setCalendarConfig(resolveCalendarConfig(termDefaults, selectedYearLabel, selectedSemLabel));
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
  // add empty entries marked "no classes yet" so students can plan early
  const displaySubjects = useMemo(
    () => withTimetableSubjects(subjects, timetable?.weekly),
    [subjects, timetable]
  );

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

  // Subjects without any classes yet are neither safe nor at risk
  const startedSubjects = displaySubjects.filter((s) => hasClasses(s.modes[tcbrMode]));
  const notStartedCount = displaySubjects.length - startedSubjects.length;
  const safeCount = startedSubjects.filter((s) => s.modes[tcbrMode].percentage >= 85).length;
  const warnCount = startedSubjects.filter(
    (s) => s.modes[tcbrMode].percentage >= 75 && s.modes[tcbrMode].percentage < 85
  ).length;
  const dangerCount = startedSubjects.filter((s) => s.modes[tcbrMode].percentage < 75).length;

  const tcbrImprovedCount = displaySubjects.filter(
    (s) => s.modes.all_tcbr.percentage > s.modes.official.percentage
  ).length;

  const [customLastWorkingDay, setCustomLastWorkingDay] = useState<string>("");
  const [extraHolidaysCount, setExtraHolidaysCount] = useState<number>(0);
  const [showForecastAdjust, setShowForecastAdjust] = useState(false);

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
        rules: calendarConfig,
        tcbrMode,
        customLastWorkingDay: customLastWorkingDay || undefined,
        extraHolidaysCount,
      }),
    [displaySubjects, timetable?.weekly, dynamicBoundaries, calendarConfig, tcbrMode, customLastWorkingDay, extraHolidaysCount]
  );

  const forecastByCode = useMemo(
    () => new Map(semesterForecast.subjects.map((f) => [f.course_code.trim().toUpperCase(), f])),
    [semesterForecast.subjects]
  );

  const counts = [
    safeCount > 0 && `${safeCount} safe`,
    warnCount > 0 && `${warnCount} between 75 and 84%`,
    dangerCount > 0 && `${dangerCount} below 75%`,
    notStartedCount > 0 && `${notStartedCount} without a class yet`,
  ].filter(Boolean);

  const typesOf = (subj: AttendanceSubject): string[] => {
    const own = subj.components.map((c) => c.ltps).filter(Boolean);
    if (own.length > 0) return [...new Set(own)];
    const code = subj.course_code.trim().toUpperCase();
    const planned = Object.values(timetable?.weekly || {})
      .flat()
      .filter((slot) => (slot.course_code || "").trim().toUpperCase() === code)
      .map(inferSlotLtps);
    return planned.length > 0 ? [...new Set(planned)] : ["L"];
  };

  return (
    <div className="space-y-6">
      <PageTitle
        title="Attendance"
        note={displaySubjects.length > 0 && `${plural(displaySubjects.length, "subject")}: ${counts.join(", ")}`}
      >
        <Button onClick={() => setShowCalendarModal(true)}>Semester dates and holidays</Button>
        <Button onClick={() => setShowGuideModal(true)}>How it is calculated</Button>
      </PageTitle>

      {displaySubjects.length === 0 ? (
        <EmptyTermCard
          yearLabel={selectedYearLabel || termDefaults?.academic_year_label || ""}
          semLabel={selectedSemLabel || termDefaults?.semester_label || ""}
          classworkStart={calendarConfig.classworkStart}
          fallbackSemLabel={prevTermLabel}
          onSwitchToFallback={onSwitchToPrevTerm}
        />
      ) : (
        <>
          {crtAttendance?.registered === true && (
            <CrtAttendanceStrip
              crt={crtAttendance}
              schedule={crtSchedule}
              isCrtToday={crtIsToday}
              onSelectCluster={handleSelectCrtCluster}
            />
          )}

          <div className="space-y-1.5">
            <Segmented label="TCBR mode" value={tcbrMode} options={MODES} onChange={onModeChange} />
            <p className="text-sm tabular-nums text-ink-secondary">
              {tcbrMode === "official"
                ? tcbrImprovedCount > 0
                  ? `Active FR-Date TCBRs only · ${tcbrImprovedCount} ${tcbrImprovedCount === 1 ? "subject" : "subjects"} ↑ with all TCBRs`
                  : "Active FR-Date TCBRs only · All TCBRs already added"
                : tcbrMode === "all_tcbr"
                  ? tcbrImprovedCount > 0
                    ? `All TCBRs applied · ${tcbrImprovedCount} ${tcbrImprovedCount === 1 ? "subject" : "subjects"} boosted`
                    : "All TCBRs applied (matches ERP Live)"
                  : "Raw attendance · 0 TCBRs applied"}
            </p>
            <p className="text-xs text-ink-muted">L Lecture · T Tutorial · P Practical · S Skill (hrs)</p>
          </div>

          <Panel flush>
            <ul className="divide-y divide-hairline">
              {displaySubjects.map((subj) => {
                const m = subj.modes[tcbrMode];
                const started = hasClasses(m);
                const isOpen = Boolean(expanded[subj.course_code]);
                const deltas = simDeltas[subj.course_code] || {};
                const hasSim = Object.values(deltas).some((d) => d.attend > 0 || d.skip > 0);
                const sim = hasSim ? simulateAttendance(m, deltas) : null;
                const forecast = forecastByCode.get(subj.course_code.trim().toUpperCase());
                const types = typesOf(subj);
                const status = sim ? sim.status : started ? m.status : "none";
                const changeOf = (ltps: string) =>
                  attendanceDiff?.items.find(
                    (d) =>
                      d.course_code.toUpperCase() === subj.course_code.toUpperCase() &&
                      d.ltps.toUpperCase() === ltps.toUpperCase()
                  );

                return (
                  <li key={subj.course_code}>
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() => toggleExpand(subj.course_code)}
                      className="block w-full px-4 py-4 text-left hover:bg-surface-2/40 md:px-5"
                    >
                      <span className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-3 md:grid-cols-[minmax(0,1fr)_auto_auto]">
                        <span className="min-w-0">
                          <span className="block font-medium">{readableName(subj.course_name) || subj.course_code}</span>
                          <span className="block text-sm text-ink-secondary">{subj.course_code}</span>
                        </span>
                        <span className="flex items-center justify-end gap-2 self-start md:order-2 md:min-w-[6rem] md:self-center">
                          <span className={`figure text-[1.625rem] leading-none ${STATUS_TEXT[status]}`}>
                            {sim ? `${sim.percentage}%` : started ? `${m.percentage}%` : "New"}
                          </span>
                          <ChevronDown
                            className={`h-5 w-5 text-ink-muted transition-transform ${isOpen ? "rotate-180" : ""}`}
                            aria-hidden
                          />
                        </span>
                        <Meter
                          className="col-span-full md:order-3"
                          value={sim ? Math.max(sim.percentage, started ? m.percentage : 0) : started ? m.percentage : null}
                          after={sim && started && sim.percentage < m.percentage ? sim.percentage : null}
                          status={status}
                        />
                        {sim ? (
                          <span className="col-span-full text-sm text-ink-secondary md:order-1 md:col-span-1">
                            {started ? `Your plan: ${m.percentage}% to ${sim.percentage}%` : `Your plan: ${sim.percentage}%`}
                          </span>
                        ) : (
                          <SkipChips metrics={m} className="col-span-full md:order-1 md:col-span-1 md:justify-end" />
                        )}
                      </span>
                    </button>

                    {isOpen && (
                      <div className="space-y-6 border-t border-hairline bg-surface-2/30 px-4 py-5 md:px-5">
                        {forecast && forecast.estimatedRemainingWeightedDenom > 0 && (
                          <p className="text-sm text-ink-secondary">
                            {forecast.maxPossibleFinalPct >= 85
                              ? `Until the last day you can miss about ${plural(
                                  forecast.maxSafeBunks85,
                                  `${classTypeName(forecast.skipUnit).toLowerCase()} hour`
                                )} and still finish at 85%.`
                              : `Attending everything from now on gives ${forecast.maxPossibleFinalPct}% at the end.`}
                          </p>
                        )}
                        {subj.components.length > 0 && (
                          <div>
                            <h3 className="font-semibold">Hours counted by the ERP</h3>
                            <ul className="mt-1 divide-y divide-hairline text-sm">
                              {subj.components.map((c, i) => {
                                const change = changeOf(c.ltps);
                                return (
                                  <li key={`${c.ltps}-${i}`} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2.5">
                                    <span>
                                      <strong>{classTypeName(c.ltps)}</strong>
                                      <span className="text-ink-secondary">
                                        {c.section && `, section ${c.section}`}, weight {getComponentWeight(c.ltps)}
                                      </span>
                                    </span>
                                    <span className="tabular-nums text-ink-secondary">
                                      {c.attended} of {c.conducted} attended, {c.absent} missed
                                      {c.tcbr > 0 && `, ${c.tcbr} ${c.tcbr === 1 ? "TCBR" : "TCBRs"}${c.fr_date === "Y" ? " (added)" : " (pending)"}`}
                                      <strong className="ml-3 text-ink-primary">{c.portal_component_pct}%</strong>
                                      {change && (
                                        <span className="block text-right text-ink-primary">
                                          Since last visit: {signed(change.deltaAttended)} attended, {signed(change.deltaAbsent)} missed
                                        </span>
                                      )}
                                    </span>
                                  </li>
                                );
                              })}
                            </ul>
                            {started && (
                              <p className="mt-2 text-sm text-ink-secondary">
                                With weights: {m.weighted_attended} of {m.weighted_conducted}, which is{" "}
                                {m.raw_percentage.toFixed(2)}% and rounds up to {m.percentage}%.
                                {tcbrMode === "official" &&
                                  subj.modes.all_tcbr.percentage > m.percentage &&
                                  ` With all TCBRs added it is ${subj.modes.all_tcbr.percentage}%.`}
                              </p>
                            )}
                          </div>
                        )}

                        <div>
                          <div className="flex min-h-[38px] items-center justify-between gap-3">
                            <h3 className="font-semibold">What if</h3>
                            {hasSim && (
                              <Button look="quiet" onClick={() => resetSim(subj.course_code)}>
                                Start over
                              </Button>
                            )}
                          </div>
                          <ul className="divide-y divide-hairline">
                            {types.map((ltps) => {
                              const cur = deltas[ltps] || { attend: 0, skip: 0 };
                              const weight = getComponentWeight(ltps);
                              const at85 = calculateBunkAndRecovery(m.weighted_attended, m.weighted_conducted, weight, 85);
                              const at75 = calculateBunkAndRecovery(m.weighted_attended, m.weighted_conducted, weight, 75);
                              const name = classTypeName(ltps);
                              return (
                                <li key={ltps} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 py-2">
                                  <span className="text-sm">
                                    <strong>{name} hours</strong>
                                    {started && (
                                      <span className="block tabular-nums text-ink-secondary">
                                        For 85% {limitText(at85)}, for 75% {limitText(at75)}
                                      </span>
                                    )}
                                  </span>
                                  <span className="flex flex-wrap items-center gap-x-5 text-sm">
                                    <span className="flex items-center gap-1">
                                      Attend
                                      <Stepper
                                        label={`Attend ${name}`}
                                        value={cur.attend}
                                        onChange={(d) => updateDelta(subj.course_code, ltps, "attend", d)}
                                      />
                                    </span>
                                    <span className="flex items-center gap-1">
                                      Skip
                                      <Stepper
                                        label={`Skip ${name}`}
                                        value={cur.skip}
                                        onChange={(d) => updateDelta(subj.course_code, ltps, "skip", d)}
                                      />
                                    </span>
                                  </span>
                                </li>
                              );
                            })}
                          </ul>
                        </div>

                        <SubjectSemPlanner
                          subject={subj}
                          timetable={timetable || null}
                          calendarConfig={calendarConfig}
                          tcbrMode={tcbrMode}
                          forecastRemaining={forecast?.estimatedRemainingPeriods}
                          onOpenGuide={() => setShowGuideModal(true)}
                        />
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </Panel>

          <Panel
            title="Rest of the semester"
            note="The numbers for the end of the semester are estimates from these dates."
            action={
              <Button aria-expanded={showForecastAdjust} onClick={() => setShowForecastAdjust((v) => !v)}>
                {showForecastAdjust ? "Close" : "Change"}
              </Button>
            }
          >
            <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <Figure label="Last working day">
                {shortDate(customLastWorkingDay || dynamicBoundaries.lastWorkingDay) || "Not set"}
              </Figure>
              <Figure label="Working days left">{semesterForecast.calendarWorkingDays}</Figure>
              <Figure label="Likely with classes">{semesterForecast.estimatedRemainingWorkingDays}</Figure>
              <Figure label="Classes usually held">{Math.round(semesterForecast.empiricalWorkingFactor * 100)}%</Figure>
            </dl>
            {showForecastAdjust && (
              <div className="mt-5 flex flex-wrap items-end gap-4 border-t border-hairline pt-4">
                <Field label="Last working day" className="w-44">
                  <input
                    type="date"
                    value={customLastWorkingDay || dynamicBoundaries.lastWorkingDay}
                    onChange={(e) => setCustomLastWorkingDay(e.target.value)}
                  />
                </Field>
                <Field label="Extra holidays" className="w-32">
                  <input
                    type="number"
                    min={0}
                    max={30}
                    value={extraHolidaysCount}
                    onChange={(e) => setExtraHolidaysCount(Math.min(30, Math.max(0, Math.floor(Number(e.target.value) || 0))))}
                  />
                </Field>
                {(customLastWorkingDay || extraHolidaysCount > 0) && (
                  <Button
                    look="quiet"
                    onClick={() => {
                      setCustomLastWorkingDay("");
                      setExtraHolidaysCount(0);
                    }}
                  >
                    Use the calendar again
                  </Button>
                )}
              </div>
            )}
          </Panel>
        </>
      )}

      {showCalendarModal && (
        <AcademicCalendarModal
          isOpen
          onClose={() => setShowCalendarModal(false)}
          config={calendarConfig}
          onSave={handleSaveCalendarConfig}
        />
      )}
      <CalculatorGuideModal isOpen={showGuideModal} onClose={() => setShowGuideModal(false)} />
    </div>
  );
};
