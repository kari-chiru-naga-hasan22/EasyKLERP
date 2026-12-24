import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  Award,
  BookOpen,
  CalendarClock,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  CreditCard,
  FileText,
  Flame,
  Info,
  MapPin,
  MessageSquare,
  Radio,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Ticket,
  TrendingUp,
  X,
} from "lucide-react";
import { AnimatedNumber } from "@/components/AnimatedNumber";
import { EmptyTermCard } from "@/components/EmptyTermCard";
import { MorningTriageCard } from "@/components/MorningTriageCard";
import { StatusBadge } from "@/components/StatusBadge";
import { usePrivacy } from "@/context/PrivacyContext";
import type { AcademicCalendarConfig } from "@/lib/academicCalendar";
import type { AttendanceDiffRecord } from "@/lib/attendanceDiff";
import { getAttendanceStatus, hasClasses } from "@/lib/attendanceMath";
import { pickNextSeat } from "@/lib/examSeating";
import { detectExamWeek } from "@/lib/examWeekDetector";
import { sumSuccessfulPayments } from "@/lib/fees";
import { resolveLiveOrNextClass } from "@/lib/periodTimings";
import { getIstTodayIso } from "@/lib/semesterEngine";
import { computeStudentMetrics } from "@/lib/studentMetrics";
import { copyToClipboard, formatSeatingWhatsApp, formatTodayTimetableWhatsApp } from "@/lib/whatsappCopy";
import type {
  AttendanceSubject,
  CgpaResponse,
  CounsellingResponse,
  ExamsResponse,
  FeesResponse,
  NavRoute,
  TcbrMode,
  TimetableSlot,
  TodayAttendanceStatusResponse,
} from "@/lib/types";

interface DashboardPageProps {
  subjects: AttendanceSubject[];
  tcbrMode: TcbrMode;
  todaySlots: TimetableSlot[];
  todayDay: string;
  weeklyTimetable?: Record<string, TimetableSlot[]>;
  cgpa: CgpaResponse | null;
  exams: ExamsResponse | null;
  fees: FeesResponse | null;
  counselling: CounsellingResponse | null;
  loadingModules?: { cgpa: boolean; fees: boolean; exams: boolean };
  onNavigate: (r: NavRoute) => void;
  fallbackNotice?: string | null;
  onDismissFallbackNotice?: () => void;
  yearLabel?: string;
  semLabel?: string;
  classworkStart?: string;
  calendarConfig?: AcademicCalendarConfig | null;
  onSwitchToPrevTerm?: () => void;
  prevTermLabel?: string;
  attendanceDiff?: AttendanceDiffRecord | null;
  onDismissDiff?: () => void;
  onOpenWrapped?: () => void;
  examModeOverride?: boolean | null;
  onToggleExamMode?: () => void;
  todayStatus?: TodayAttendanceStatusResponse | null;
  checkingTodayStatus?: boolean;
  onRecheckTodayStatus?: () => void;
  /** Keeps the all-safe streak separate per student. Leave out to not record one (demo). */
  streakScope?: string;
}

export const DashboardPage: React.FC<DashboardPageProps> = ({
  subjects,
  tcbrMode,
  todaySlots,
  todayDay,
  weeklyTimetable,
  cgpa,
  exams,
  fees,
  counselling,
  loadingModules,
  onNavigate,
  fallbackNotice,
  onDismissFallbackNotice,
  yearLabel = "2026-2027",
  semLabel = "Even Sem",
  classworkStart,
  calendarConfig,
  onSwitchToPrevTerm,
  prevTermLabel,
  attendanceDiff,
  onDismissDiff,
  onOpenWrapped,
  examModeOverride,
  onToggleExamMode,
  todayStatus,
  checkingTodayStatus = false,
  onRecheckTodayStatus,
  streakScope,
}) => {
  const [nowTick, setNowTick] = useState<Date>(() => new Date());
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [moreInsightsOpen, setMoreInsightsOpen] = useState(false);
  const { privacyBlur } = usePrivacy();

  useEffect(() => {
    const timer = setInterval(() => setNowTick(new Date()), 30000);
    return () => clearInterval(timer);
  }, []);

  const effectiveWeekly =
    weeklyTimetable ||
    (todayDay && todaySlots.length > 0 ? { [todayDay]: todaySlots } : {});
  const liveStatus = resolveLiveOrNextClass(effectiveWeekly, nowTick);
  // Only subjects that have had classes count; the rest have no percentage yet
  const startedSubjects = subjects.filter((s) => hasClasses(s.modes[tcbrMode]));
  const avgAttendance =
    startedSubjects.length > 0
      ? Math.round(
          startedSubjects.reduce((acc, s) => acc + s.modes[tcbrMode].percentage, 0) /
            startedSubjects.length
        )
      : null;

  const riskSubjects = startedSubjects.filter((s) => s.modes[tcbrMode].percentage < 75);
  const warnSubjects = startedSubjects.filter(
    (s) => s.modes[tcbrMode].percentage >= 75 && s.modes[tcbrMode].percentage < 85
  );
  const { row: nextExam, isUpcoming: hasUpcomingExam } = pickNextSeat(
    exams?.seating || [],
    getIstTodayIso(nowTick)
  );
  const latestNote = counselling?.entries?.[0];

  const examWeek = detectExamWeek(calendarConfig, nowTick);
  const isExamModeActive =
    examModeOverride !== null && examModeOverride !== undefined
      ? examModeOverride
      : examWeek.isExamWeek;
  const studentMetrics = useMemo(
    () => computeStudentMetrics(subjects, tcbrMode, { updateStreak: true, streakScope }),
    [subjects, tcbrMode, streakScope]
  );

  const handleCopy = async (key: string, text: string) => {
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2000);
    }
  };

  const paid = sumSuccessfulPayments(fees?.payments);

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Smart Empty-Term Fallback Notice */}
      {fallbackNotice && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald/30 bg-emerald/10 px-4 py-2.5 text-xs text-ink-primary">
          <div className="flex items-center gap-2">
            <Info className="h-4 w-4 text-emerald shrink-0" />
            <span>{fallbackNotice}</span>
          </div>
          {onDismissFallbackNotice && (
            <button
              type="button"
              onClick={onDismissFallbackNotice}
              aria-label="Dismiss notice"
              className="rounded p-1 text-ink-muted hover:text-ink-primary hover:bg-surface-2 transition-colors"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}

      {/* Exam Focus Deck (Promoted to top during Exam Week or Exam Mode preview) */}
      {isExamModeActive && (
        <div className="rounded-xl border border-brass/40 bg-brass/10 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="rounded-md bg-brass px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-canvas">
                Exam Focus Deck
              </span>
              <span className="font-display text-sm font-bold text-ink-primary">
                {examWeek.eventName
                  ? examWeek.status === "imminent"
                    ? `${examWeek.eventName} starts in ${examWeek.daysUntilStart}d`
                    : `${examWeek.eventName} · Active`
                  : "Exam Preparation Mode"}
              </span>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => onNavigate("hallticket")}
                className="inline-flex items-center gap-1.5 rounded-lg bg-brass px-3 py-1.5 font-mono text-xs font-bold text-canvas hover:opacity-90 active:scale-95 transition-all"
              >
                <Ticket className="h-3.5 w-3.5" />
                <span>Open Hallticket</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate("exams")}
                className="inline-flex items-center gap-1.5 rounded-lg border border-hairline-strong bg-surface-1 px-3 py-1.5 font-mono text-xs text-ink-primary hover:bg-surface-2 active:scale-95 transition-all"
              >
                <FileText className="h-3.5 w-3.5" />
                <span>Question Papers</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate("courses")}
                className="inline-flex items-center gap-1.5 rounded-lg border border-hairline-strong bg-surface-1 px-3 py-1.5 font-mono text-xs text-ink-primary hover:bg-surface-2 active:scale-95 transition-all"
              >
                <TrendingUp className="h-3.5 w-3.5" />
                <span>Marks Predictor</span>
              </button>
            </div>
          </div>

          {nextExam && (
            <div className="rounded-lg border border-hairline bg-surface-1 px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="font-mono text-xs text-ink-primary tabular-nums">
                <strong className="text-brass">
                  {nextExam.course_code || nextExam["Course Code"]}
                </strong>{" "}
                {nextExam.course_name || nextExam["Course Name"] ? `— ${nextExam.course_name || nextExam["Course Name"]}` : ""}
                <span className="text-ink-muted ml-2">
                  {nextExam.exam_date || nextExam["Exam Date"]} · Room{" "}
                  <strong className="text-ink-primary">
                    {nextExam.room_no || nextExam["Room No"] || "—"}
                  </strong>
                </span>
              </div>
              <button
                type="button"
                onClick={() => handleCopy("exam-deck-seat", formatSeatingWhatsApp(nextExam))}
                className="inline-flex items-center gap-1.5 rounded-md border border-hairline bg-surface-2 px-2.5 py-1 font-mono text-[11px] text-ink-primary hover:border-emerald/50 active:scale-95 transition-all self-start sm:self-auto"
              >
                {copiedKey === "exam-deck-seat" ? (
                  <Check className="h-3 w-3 text-emerald" />
                ) : (
                  <Copy className="h-3 w-3" />
                )}
                <span>{copiedKey === "exam-deck-seat" ? "Copied!" : "Copy for WhatsApp"}</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Live Now / Next Class Hero Strip (IST) */}
      <div className="rounded-xl border border-hairline bg-surface-1 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        {liveStatus.state === "live" && liveStatus.slot ? (
          <>
            <div className="flex items-center gap-3 min-w-0">
              <span className="inline-flex items-center gap-1.5 rounded-md border border-emerald/40 bg-emerald/15 px-2.5 py-1 font-mono text-[11px] font-bold uppercase tracking-wider text-emerald shrink-0">
                <Radio className="h-3.5 w-3.5 animate-pulse" />
                LIVE NOW
              </span>
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-xs font-mono">
                  <span className="font-bold text-brass">{liveStatus.slot.course_code}</span>
                  <span className="rounded border border-hairline bg-canvas px-1.5 py-0.5 text-[10px] text-ink-secondary">
                    {liveStatus.slot.ltps || "L"}
                  </span>
                  {liveStatus.slot.room && (
                    <span className="text-ink-muted">· Room {liveStatus.slot.room}</span>
                  )}
                </div>
                <div className="text-sm font-semibold text-ink-primary truncate">
                  {liveStatus.slot.course_name || liveStatus.slot.label}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2.5 flex-wrap shrink-0">
              {(() => {
                const slot = liveStatus.slot!;
                const ltps = (
                  slot.ltps ||
                  slot.label.match(/\(([LTPS])\)/i)?.[1] ||
                  "L"
                ).toUpperCase();
                const key = `${slot.course_code.trim().toUpperCase()}:${ltps}`;
                const entries = (todayStatus?.statuses?.[key] || []).filter(
                  (e) => e.hour >= slot.period_start && e.hour <= Math.max(slot.period_start, slot.period_end)
                );
                if (entries.length > 0) {
                  const hasAbsent = entries.some((e) => e.status.toUpperCase() === "A");
                  const hoursTxt = entries.map((e) => `H${e.hour} ${e.status}`).join(" · ");
                  return (
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums ${
                        hasAbsent
                          ? "border-status-danger/40 bg-status-danger/15 text-status-danger"
                          : "border-status-safe/40 bg-status-safe/15 text-status-safe"
                      }`}
                    >
                      <span>{hasAbsent ? "Posted · Absent" : "Posted · Present"}</span>
                      <span className="opacity-80">({hoursTxt})</span>
                    </span>
                  );
                }
                return (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-brass/35 bg-brass/10 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-brass">
                    <span>Not Posted Yet</span>
                    {onRecheckTodayStatus && (
                      <button
                        type="button"
                        onClick={onRecheckTodayStatus}
                        disabled={checkingTodayStatus}
                        title="Re-check KLERP Register for today's attendance"
                        aria-label="Re-check attendance posting status"
                        className="ml-0.5 rounded p-0.5 hover:bg-brass/20 disabled:opacity-50"
                      >
                        <RefreshCw
                          className={`h-3 w-3 ${checkingTodayStatus ? "animate-spin" : ""}`}
                        />
                      </button>
                    )}
                  </span>
                );
              })()}
              <div className="font-mono text-xs text-emerald font-semibold tabular-nums">
                Ends in {liveStatus.minutesRemaining} min{liveStatus.minutesRemaining === 1 ? "" : "s"} ({liveStatus.startTime}–{liveStatus.endTime})
              </div>
            </div>
          </>
        ) : liveStatus.state === "upcoming" && liveStatus.slot ? (
          <>
            <div className="flex items-center gap-3 min-w-0">
              <span className="inline-flex items-center gap-1.5 rounded-md border border-brass/40 bg-brass/15 px-2.5 py-1 font-mono text-[11px] font-bold uppercase tracking-wider text-brass shrink-0">
                <Clock className="h-3.5 w-3.5" />
                UP NEXT IN {liveStatus.minutesUntilStart} MIN{liveStatus.minutesUntilStart === 1 ? "" : "S"}
              </span>
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-xs font-mono">
                  <span className="font-bold text-brass">{liveStatus.slot.course_code}</span>
                  <span className="rounded border border-hairline bg-canvas px-1.5 py-0.5 text-[10px] text-ink-secondary">
                    {liveStatus.slot.ltps || "L"}
                  </span>
                  {liveStatus.slot.room && (
                    <span className="text-ink-muted">· Room {liveStatus.slot.room}</span>
                  )}
                </div>
                <div className="text-sm font-semibold text-ink-primary truncate">
                  {liveStatus.slot.course_name || liveStatus.slot.label}
                </div>
              </div>
            </div>
            <div className="font-mono text-xs text-ink-secondary tabular-nums shrink-0">
              {liveStatus.startTime} – {liveStatus.endTime} IST
            </div>
          </>
        ) : (
          <>
            <div className="flex items-center gap-3 min-w-0">
              <span className="inline-flex items-center gap-1.5 rounded-md border border-hairline bg-canvas px-2.5 py-1 font-mono text-[11px] font-semibold uppercase tracking-wider text-ink-secondary shrink-0">
                <Clock className="h-3.5 w-3.5 text-ink-muted" />
                Classes wrapped for today
              </span>
              {liveStatus.nextDayFirstSlot && (
                <div className="text-xs text-ink-secondary truncate">
                  <span className="font-mono text-ink-muted">{liveStatus.nextDayLabel}:</span>{" "}
                  <strong className="font-mono text-brass">{liveStatus.nextDayFirstSlot.course_code}</strong>{" "}
                  ({liveStatus.nextDayFirstSlot.course_name || liveStatus.nextDayFirstSlot.label}) at{" "}
                  <span className="font-mono text-ink-primary">{liveStatus.nextDayStartTime}</span>
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => onNavigate("timetable")}
              className="font-mono text-xs text-emerald hover:underline shrink-0 text-left sm:text-right"
            >
              Full Schedule →
            </button>
          </>
        )}
      </div>

      {/* Calm 2-Up Primary Summary Cards (Side-by-Side even on 360px phones) */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4">
        {/* Attendance Summary Card */}
        <button
          type="button"
          onClick={() => onNavigate("attendance")}
          className="min-h-[112px] text-left rounded-xl border border-hairline bg-surface-1 p-4 sm:p-5 hover:border-hairline-strong hover:bg-surface-2/40 transition-colors flex flex-col justify-between gap-2"
        >
          <div className="flex items-center justify-between gap-1 font-mono text-[10px] sm:text-[11px] uppercase tracking-wider text-ink-muted">
            <span>Avg attendance</span>
            <ArrowUpRight className="h-3.5 w-3.5 text-emerald shrink-0" />
          </div>
          <div>
            <div
              className={`font-mono text-3xl sm:text-4xl font-extrabold tabular-nums leading-none ${
                avgAttendance === null
                  ? "text-ink-muted"
                  : {
                      safe: "text-status-safe",
                      warn: "text-status-warn",
                      danger: "text-status-danger",
                      none: "text-ink-muted",
                    }[getAttendanceStatus(avgAttendance)]
              }`}
            >
              {avgAttendance === null ? "—" : `${avgAttendance}%`}
            </div>
            <div className="mt-1.5 text-[11px] sm:text-xs text-ink-secondary truncate">
              {subjects.length === 0
                ? "No subjects yet"
                : startedSubjects.length === 0
                  ? "No classes counted yet"
                  : riskSubjects.length > 0
                  ? `${riskSubjects.length} below 75%`
                  : warnSubjects.length > 0
                    ? `${warnSubjects.length} in 75–84% zone`
                    : `All ${startedSubjects.length} at 85% or more`}
            </div>
          </div>
        </button>

        {/* CGPA Summary Card */}
        <button
          type="button"
          onClick={() => onNavigate("cgpa")}
          className="min-h-[112px] text-left rounded-xl border border-hairline bg-surface-1 p-4 sm:p-5 hover:border-hairline-strong hover:bg-surface-2/40 transition-colors flex flex-col justify-between gap-2"
        >
          <div className="flex items-center justify-between gap-1 font-mono text-[10px] sm:text-[11px] uppercase tracking-wider text-ink-muted">
            <span>CGPA</span>
            <Award className="h-3.5 w-3.5 text-brass shrink-0" />
          </div>
          {!cgpa && loadingModules?.cgpa ? (
            <div className="space-y-2 animate-pulse">
              <div className="h-8 w-20 rounded-md bg-surface-2" />
              <div className="h-3.5 w-24 rounded bg-surface-2" />
            </div>
          ) : (
            <div>
              <div
                className={`font-mono text-3xl sm:text-4xl font-extrabold tabular-nums leading-none text-ink-primary ${
                  privacyBlur ? "privacy-blur" : ""
                }`}
              >
                {cgpa ? <AnimatedNumber value={cgpa.overall_cgpa} decimals={2} /> : "—"}
              </div>
              <div
                className={`mt-1.5 font-mono text-[11px] sm:text-xs text-ink-secondary truncate tabular-nums ${
                  privacyBlur ? "privacy-blur" : ""
                }`}
              >
                {cgpa
                  ? `${cgpa.total_credits} cr · ${Math.max(0, 10 * cgpa.overall_cgpa - 7.5).toFixed(1)}%`
                  : "Open grade planner"}
              </div>
            </div>
          )}
        </button>
      </div>

      {/* Can I Skip Today? Morning Triage Card */}
      <MorningTriageCard
        weekly={effectiveWeekly}
        subjects={subjects}
        tcbrMode={tcbrMode}
        todayStatuses={todayStatus?.statuses}
        collapsedByDefault={isExamModeActive}
      />

      {/* Secondary Stats & Full Breakdown Tucked Under Collapsible "More Insights" */}
      <div className="rounded-xl border border-hairline bg-surface-1 overflow-hidden">
        <button
          type="button"
          onClick={() => setMoreInsightsOpen((o) => !o)}
          className="flex min-h-[48px] w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-surface-2/50 transition-colors"
        >
          <div>
            <span className="font-display text-sm font-semibold text-ink-primary">
              More Insights
            </span>
            <span className="ml-2 font-mono text-[11px] text-ink-muted hidden sm:inline">
              Safe skips, condonation, exam seat, fees &amp; subject breakdown
            </span>
          </div>
          <span className="inline-flex items-center gap-1 font-mono text-[11px] text-emerald shrink-0">
            <span>{moreInsightsOpen ? "Hide" : "Show"}</span>
            {moreInsightsOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </span>
        </button>

        {moreInsightsOpen && (
          <div className="border-t border-hairline p-4 sm:p-5 space-y-5 bg-canvas/40">
            {/* Quick Action Strip: KL Wrapped + Exam Mode Toggle */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                {onOpenWrapped && (
                  <button
                    type="button"
                    onClick={onOpenWrapped}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-emerald/40 bg-emerald/10 px-3 py-1.5 text-xs font-mono text-emerald font-semibold hover:bg-emerald/20 transition-all"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>KL Wrapped</span>
                  </button>
                )}
                {onToggleExamMode && (
                  <button
                    type="button"
                    onClick={onToggleExamMode}
                    className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-mono transition-all ${
                      isExamModeActive
                        ? "border-brass/50 bg-brass/15 text-brass font-semibold"
                        : "border-hairline bg-surface-1 text-ink-secondary hover:text-ink-primary"
                    }`}
                  >
                    <Ticket className="h-3.5 w-3.5" />
                    <span>Exam Mode: {isExamModeActive ? "ON" : "OFF"}</span>
                  </button>
                )}
              </div>
              <span className="font-mono text-[11px] text-ink-muted">
                {subjects.length} subjects · {tcbrMode === "official" ? "Official TCBR" : tcbrMode === "all_tcbr" ? "All TCBR" : "Raw"}
              </span>
            </div>

            {/* Secondary Metrics Grid */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              {subjects.length > 0 && (
                <>
                  <div className="rounded-xl border border-hairline bg-surface-1 px-4 py-3">
                    <div className="font-mono text-[10px] uppercase tracking-wider text-ink-muted">
                      Condonation Fee
                    </div>
                    <div
                      className={`mt-1 font-mono text-lg font-bold tabular-nums ${
                        studentMetrics.condonationStatus === "saved"
                          ? "text-status-safe"
                          : studentMetrics.condonationStatus === "at_risk"
                            ? "text-status-warn"
                            : studentMetrics.condonationStatus === "detention"
                              ? "text-status-danger"
                              : "text-ink-primary"
                      }`}
                    >
                      {studentMetrics.condonationStatus === "saved" ? (
                        <>
                          <AnimatedNumber value={studentMetrics.condonationAmountInr} prefix="₹" />
                          <span className="ml-1.5 text-[11px] font-normal text-ink-muted">Saved</span>
                        </>
                      ) : studentMetrics.condonationStatus === "at_risk" ? (
                        <>
                          <AnimatedNumber value={studentMetrics.condonationAmountInr} prefix="₹" />
                          <span className="ml-1.5 text-[11px] font-normal text-status-warn">At Risk</span>
                        </>
                      ) : (
                        <span>{studentMetrics.condonationHeadline}</span>
                      )}
                    </div>
                    <div className="mt-0.5 font-mono text-[10px] text-ink-muted tabular-nums">
                      {studentMetrics.condonationSubtext}
                    </div>
                  </div>

                  <div className="rounded-xl border border-hairline bg-surface-1 px-4 py-3">
                    <div className="font-mono text-[10px] uppercase tracking-wider text-ink-muted">
                      Subjects Safe (≥85%)
                    </div>
                    <div className="mt-1 font-mono text-lg font-bold text-ink-primary tabular-nums flex items-center gap-1.5">
                      <ShieldCheck className="h-4 w-4 text-emerald shrink-0" />
                      <span>
                        {studentMetrics.safeCount} / {studentMetrics.totalSubjects} Safe
                      </span>
                    </div>
                    <div className="mt-0.5 font-mono text-[10px] text-ink-muted">
                      {studentMetrics.notStartedCount > 0
                        ? `${studentMetrics.notStartedCount} with no classes yet`
                        : studentMetrics.safeCount === studentMetrics.totalSubjects
                          ? "On track this semester"
                          : `${studentMetrics.totalSubjects - studentMetrics.safeCount} need attention`}
                    </div>
                  </div>

                  <div className="rounded-xl border border-hairline bg-surface-1 px-4 py-3">
                    <div className="font-mono text-[10px] uppercase tracking-wider text-ink-muted">
                      All-Safe Streak
                    </div>
                    <div className="mt-1 font-mono text-lg font-bold text-brass tabular-nums flex items-center gap-1.5">
                      <Flame className="h-4 w-4 text-brass shrink-0" />
                      <span>
                        <AnimatedNumber value={studentMetrics.safeStreakDays} /> day
                        {studentMetrics.safeStreakDays === 1 ? "" : "s"}
                      </span>
                    </div>
                    <div className="mt-0.5 font-mono text-[10px] text-ink-muted">
                      Consecutive zero-&lt;85% days
                    </div>
                  </div>

                  <div className="rounded-xl border border-hairline bg-surface-1 px-4 py-3">
                    <div className="font-mono text-[10px] uppercase tracking-wider text-ink-muted">
                      Cushion Above 85%
                    </div>
                    <div className="mt-1 font-mono text-lg font-bold text-emerald tabular-nums">
                      +<AnimatedNumber value={studentMetrics.avgBufferPct} decimals={1} suffix="%" />
                    </div>
                    <div className="mt-0.5 font-mono text-[10px] text-ink-muted">
                      Average of your safe subjects
                    </div>
                  </div>
                </>
              )}

              {/* Exam Seat & Fees Paid Compact Cards */}
              <button
                type="button"
                onClick={() => onNavigate("exams")}
                className="text-left rounded-xl border border-hairline bg-surface-1 px-4 py-3 hover:border-hairline-strong"
              >
                <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-wider text-ink-muted">
                  <span>{hasUpcomingExam ? "Next Exam Seat" : "Last Exam Seat"}</span>
                  <MapPin className="h-3.5 w-3.5 text-emerald" />
                </div>
                <div className="mt-1 font-display text-sm font-bold text-ink-primary truncate">
                  {nextExam
                    ? nextExam.room_no || nextExam["Room No"] || nextExam["Room"]
                      ? `Room ${nextExam.room_no || nextExam["Room No"] || nextExam["Room"]}`
                      : nextExam.course_code || nextExam["Course Code"] || "Allotted"
                    : "No Seating"}
                </div>
                <div className="mt-0.5 font-mono text-[10px] text-ink-muted truncate tabular-nums">
                  {nextExam ? nextExam.course_code || nextExam["Course Code"] || "" : "Open Exam Section"}
                </div>
              </button>

              <button
                type="button"
                onClick={() => onNavigate("fees")}
                className="text-left rounded-xl border border-hairline bg-surface-1 px-4 py-3 hover:border-hairline-strong"
              >
                <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-wider text-ink-muted">
                  <span>Fees Paid</span>
                  <CreditCard className="h-3.5 w-3.5 text-brass" />
                </div>
                <div className={`mt-1 font-mono text-base font-bold text-brass tabular-nums ${privacyBlur ? "privacy-blur" : ""}`}>
                  {fees ? `₹${paid.total.toLocaleString("en-IN")}` : "—"}
                </div>
                <div className="mt-0.5 font-mono text-[10px] text-ink-muted tabular-nums">
                  {paid.count} successful payment{paid.count === 1 ? "" : "s"}
                </div>
              </button>
            </div>

            {/* Attendance Health Matrix + Counselling */}
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
              {/* Attendance Health Matrix (8 Cols) */}
              <section className="xl:col-span-8 rounded-xl border border-hairline bg-surface-1 p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-hairline">
                  <div className="flex items-center gap-2">
                    <BookOpen className="h-4 w-4 text-emerald" />
                    <h2 className="font-display text-base font-semibold text-ink-primary">
                      Subject Attendance Summary
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate("attendance")}
                    className="font-mono text-xs text-emerald hover:underline font-medium"
                  >
                    Open Register →
                  </button>
                </div>

                {subjects.length === 0 ? (
                  <div className="mt-4">
                    <EmptyTermCard
                      yearLabel={yearLabel}
                      semLabel={semLabel}
                      classworkStart={classworkStart}
                      fallbackSemLabel={prevTermLabel}
                      onSwitchToFallback={onSwitchToPrevTerm}
                    />
                  </div>
                ) : (
                  <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-3">
                    {subjects.map((subj) => {
                      const m = subj.modes[tcbrMode];
                      const started = hasClasses(m);
                      const fillColor =
                        m.status === "safe"
                          ? "bg-status-safe"
                          : m.status === "warn"
                            ? "bg-status-warn"
                            : "bg-status-danger";
                      return (
                        <button
                          key={subj.course_code}
                          type="button"
                          onClick={() => onNavigate("attendance")}
                          className="text-left rounded-lg border border-hairline bg-canvas p-3.5 hover:border-hairline-strong transition-colors"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <span className="font-mono text-xs font-semibold text-brass">
                                {subj.course_code}
                              </span>
                              <div className="mt-0.5 text-xs font-medium text-ink-primary truncate">
                                {subj.course_name}
                              </div>
                            </div>
                            <StatusBadge
                              status={started ? m.status : "none"}
                              label={started ? `${m.percentage}%` : "No classes yet"}
                            />
                          </div>
                          <div className="relative mt-3 h-2 w-full rounded-full bg-surface-2 overflow-visible">
                            <div
                              className={`h-full rounded-full transition-all ${fillColor}`}
                              style={{ width: `${started ? Math.min(100, m.percentage) : 0}%` }}
                            />
                            <span
                              title="75% Detention Threshold"
                              className="absolute -top-0.5 -bottom-0.5 w-0.5 bg-status-danger/80"
                              style={{ left: "75%" }}
                            />
                            <span
                              title="85% Safe Threshold"
                              className="absolute -top-0.5 -bottom-0.5 w-0.5 bg-status-safe/80"
                              style={{ left: "85%" }}
                            />
                          </div>
                          <div className="mt-2 flex items-center justify-between font-mono text-[11px] text-ink-muted tabular-nums">
                            <span>Raw {started ? `${m.raw_percentage.toFixed(1)}%` : "—"}</span>
                            <span>
                              {m.weighted_attended}/{m.weighted_conducted} wt
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* Right Rail: Counselling & Alerts (4 Cols) */}
              <div className="xl:col-span-4 space-y-4">
                <section className="rounded-xl border border-hairline bg-surface-1 p-4 sm:p-5">
                  <div className="flex items-center justify-between pb-3 border-b border-hairline">
                    <div className="flex items-center gap-2">
                      <CalendarClock className="h-4 w-4 text-emerald" />
                      <h2 className="font-display text-sm font-semibold text-ink-primary">
                        Today ({todayDay})
                      </h2>
                    </div>
                    <button
                      type="button"
                      onClick={() => onNavigate("timetable")}
                      className="font-mono text-xs text-emerald hover:underline"
                    >
                      Timetable →
                    </button>
                  </div>
                  {todaySlots.length === 0 ? (
                    <div className="py-4 text-xs text-ink-muted">No classes for {todayDay}.</div>
                  ) : (
                    <div className="mt-3 space-y-2">
                      {todaySlots.slice(0, 4).map((slot, idx) => (
                        <div key={`${slot.start_time}-${idx}`} className="flex items-center justify-between gap-2 text-xs font-mono">
                          <span className="text-ink-primary truncate">{slot.course_code}</span>
                          <span className="text-ink-muted tabular-nums shrink-0">{slot.start_time}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                <section className="rounded-xl border border-hairline bg-surface-1 p-4 sm:p-5">
                  <div className="flex items-center justify-between pb-3 border-b border-hairline">
                    <div className="flex items-center gap-2">
                      <MessageSquare className="h-4 w-4 text-brass" />
                      <h2 className="font-display text-sm font-semibold text-ink-primary">
                        Counselling &amp; Alerts
                      </h2>
                    </div>
                    <button
                      type="button"
                      onClick={() => onNavigate("counselling")}
                      className="font-mono text-xs text-emerald hover:underline"
                    >
                      Diary →
                    </button>
                  </div>

                  {latestNote ? (
                    <div className="mt-3 rounded-lg border border-hairline bg-canvas p-3 space-y-1">
                      <div className="flex items-center justify-between text-xs text-ink-secondary">
                        <span className="font-medium text-ink-primary">
                          {latestNote.Category || "Session"}
                        </span>
                        <span className="font-mono tabular-nums">{latestNote.Date}</span>
                      </div>
                      <p className="text-xs leading-relaxed text-ink-secondary">{latestNote.Remarks}</p>
                    </div>
                  ) : (
                    <div className="mt-3 text-xs text-ink-muted">No recent counselling diary remarks.</div>
                  )}

                  {riskSubjects.length > 0 && (
                    <div className="mt-3 flex items-start gap-2.5 rounded-lg border border-status-danger/40 bg-status-danger/10 p-3 text-xs text-status-danger">
                      <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                      <div>
                        <strong>Detention Alert:</strong>{" "}
                        {riskSubjects
                          .map((s) => `${s.course_code} (${s.modes[tcbrMode].percentage}%)`)
                          .join(", ")}
                        .
                      </div>
                    </div>
                  )}
                </section>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
