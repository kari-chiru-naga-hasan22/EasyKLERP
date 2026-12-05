import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  Award,
  BookOpen,
  CalendarClock,
  Check,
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
import { RadialGauge } from "@/components/RadialGauge";
import { StatusBadge } from "@/components/StatusBadge";
import { usePrivacy } from "@/context/PrivacyContext";
import type { AcademicCalendarConfig } from "@/lib/academicCalendar";
import type { AttendanceDiffRecord } from "@/lib/attendanceDiff";
import { getAttendanceStatus } from "@/lib/attendanceMath";
import { detectExamWeek } from "@/lib/examWeekDetector";
import { resolveLiveOrNextClass } from "@/lib/periodTimings";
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
  attendanceDiff?: AttendanceDiffRecord | null;
  onDismissDiff?: () => void;
  onOpenWrapped?: () => void;
  examModeOverride?: boolean | null;
  onToggleExamMode?: () => void;
  todayStatus?: TodayAttendanceStatusResponse | null;
  checkingTodayStatus?: boolean;
  onRecheckTodayStatus?: () => void;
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
  attendanceDiff,
  onDismissDiff,
  onOpenWrapped,
  examModeOverride,
  onToggleExamMode,
  todayStatus,
  checkingTodayStatus = false,
  onRecheckTodayStatus,
}) => {
  const [nowTick, setNowTick] = useState<Date>(() => new Date());
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const { privacyBlur } = usePrivacy();

  useEffect(() => {
    const timer = setInterval(() => setNowTick(new Date()), 30000);
    return () => clearInterval(timer);
  }, []);

  const effectiveWeekly =
    weeklyTimetable ||
    (todayDay && todaySlots.length > 0 ? { [todayDay]: todaySlots } : {});
  const liveStatus = resolveLiveOrNextClass(effectiveWeekly, nowTick);
  const avgAttendance =
    subjects.length > 0
      ? Math.round(
          subjects.reduce((acc, s) => acc + s.modes[tcbrMode].percentage, 0) / subjects.length
        )
      : 0;
  const avgStatus = getAttendanceStatus(avgAttendance);

  const riskSubjects = subjects.filter((s) => s.modes[tcbrMode].percentage < 75);
  const warnSubjects = subjects.filter(
    (s) => s.modes[tcbrMode].percentage >= 75 && s.modes[tcbrMode].percentage < 85
  );
  const seatingList = exams?.seating || [];
  const parseSeatDateMs = (raw?: string): number => {
    if (!raw) return 0;
    const s = String(raw).trim().split(/\s+/)[0];
    const dmy = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})$/);
    if (dmy) {
      const y = dmy[3].length === 2 ? 2000 + Number(dmy[3]) : Number(dmy[3]);
      const t = new Date(y, Number(dmy[2]) - 1, Number(dmy[1])).getTime();
      return Number.isNaN(t) ? 0 : t;
    }
    const ymd = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
    if (ymd) {
      const t = new Date(Number(ymd[1]), Number(ymd[2]) - 1, Number(ymd[3])).getTime();
      return Number.isNaN(t) ? 0 : t;
    }
    const parsed = Date.parse(String(raw).trim());
    return Number.isNaN(parsed) ? 0 : parsed;
  };
  const sortedSeating = [...seatingList].sort(
    (a, b) =>
      parseSeatDateMs(b.exam_date || b["Exam Date"] || b["Date"] || b["col_2"]) -
      parseSeatDateMs(a.exam_date || a["Exam Date"] || a["Date"] || a["col_2"])
  );
  const todayStartMs = (() => {
    const d = new Date(nowTick);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  })();
  const upcomingSeat = sortedSeating.find(
    (r) => parseSeatDateMs(r.exam_date || r["Exam Date"] || r["Date"] || r["col_2"]) >= todayStartMs
  );
  const lastSeat = !upcomingSeat ? sortedSeating[0] : undefined;
  const nextExam = upcomingSeat || lastSeat;
  const latestNote = counselling?.entries?.[0];

  const examWeek = detectExamWeek(calendarConfig, nowTick);
  const isExamModeActive =
    examModeOverride !== null && examModeOverride !== undefined
      ? examModeOverride
      : examWeek.isExamWeek;
  const studentMetrics = computeStudentMetrics(subjects, tcbrMode, { updateStreak: true });

  const handleCopy = async (key: string, text: string) => {
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2000);
    }
  };

  const totalPaid =
    fees?.payments?.reduce((sum, p) => {
      const raw = String(p["Amount"] ?? p["Amount Paid"] ?? "0").replace(/[^0-9.]/g, "");
      return sum + (Number(raw) || 0);
    }, 0) || 0;

  return (
    <div className="space-y-6">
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

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 pb-4 border-b border-hairline">
        <div>
          <div className="font-mono text-[10px] uppercase tracking-widest text-ink-muted">
            Academic Telemetry
          </div>
          <h1 className="mt-1 font-display text-2xl lg:text-3xl font-bold tracking-tight text-ink-primary">
            Command Overview
          </h1>
        </div>
        <div className="flex items-center gap-2 flex-wrap text-xs font-mono text-ink-secondary">
          {onToggleExamMode && (
            <button
              type="button"
              onClick={onToggleExamMode}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 transition-all active:scale-95 ${
                isExamModeActive
                  ? "border-brass/50 bg-brass/15 text-brass font-semibold"
                  : "border-hairline bg-surface-1 text-ink-secondary hover:text-ink-primary"
              }`}
              title="Preview or toggle Exam Week Dashboard Mode"
            >
              <Ticket className="h-3.5 w-3.5" />
              <span>Exam Mode: {isExamModeActive ? "ON" : "OFF"}</span>
            </button>
          )}
          {onOpenWrapped && (
            <button
              type="button"
              onClick={onOpenWrapped}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald/40 bg-emerald/10 px-2.5 py-1 text-emerald font-semibold hover:bg-emerald/20 active:scale-95 transition-all"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>KL Wrapped</span>
            </button>
          )}
          <span className="rounded border border-hairline bg-surface-1 px-2.5 py-1">
            Mode:{" "}
            <strong className="text-ink-primary">
              {tcbrMode === "official" ? "Official" : tcbrMode === "all_tcbr" ? "All TCBR" : "Raw"}
            </strong>
          </span>
          <span className="rounded border border-hairline bg-surface-1 px-2.5 py-1 tabular-nums">
            {subjects.length} Subjects
          </span>
        </div>
      </div>

      {/* Recent Attendance Updates (Live Diff) */}
      {attendanceDiff && attendanceDiff.items.length > 0 && (
        <div className="rounded-xl border border-hairline bg-surface-1 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-ink-muted mr-1">
              Recent Updates
            </span>
            {attendanceDiff.items.map((item) => (
              <span
                key={item.key}
                className={`inline-flex items-center rounded-full border px-2.5 py-0.5 font-mono text-[11px] tabular-nums ${
                  item.sentiment === "positive"
                    ? "border-status-safe/40 bg-status-safe/15 text-status-safe"
                    : item.sentiment === "negative"
                    ? "border-status-danger/40 bg-status-danger/15 text-status-danger"
                    : "border-hairline bg-surface-2 text-ink-primary"
                }`}
              >
                {item.summaryText}
              </span>
            ))}
          </div>
          {onDismissDiff && (
            <button
              type="button"
              onClick={onDismissDiff}
              className="inline-flex items-center gap-1 self-end sm:self-auto rounded-md border border-hairline bg-surface-2 px-2 py-1 font-mono text-[10px] text-ink-muted hover:text-ink-primary"
            >
              <X className="h-3 w-3" />
              <span>Dismiss</span>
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

      {/* Hero Bento KPI Strip (12-column) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-12 gap-4">
        {/* Hero Attendance Gauge Card */}
        <button
          onClick={() => onNavigate("attendance")}
          className="xl:col-span-4 text-left rounded-xl border border-hairline bg-surface-1 p-5 hover:border-hairline-strong hover:bg-surface-2/40 transition-colors flex items-center justify-between gap-4"
        >
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-wider text-ink-secondary">
              <span>Weighted Attendance</span>
              <ArrowUpRight className="h-3.5 w-3.5 text-emerald" />
            </div>
            <div className="mt-2 font-display text-lg font-bold text-ink-primary">
              {subjects.length === 0 ? (
                <span className="text-ink-secondary">No subjects published yet</span>
              ) : riskSubjects.length > 0 ? (
                <span className="text-status-danger">
                  {riskSubjects.length} below 75% detention risk
                </span>
              ) : warnSubjects.length > 0 ? (
                <span className="text-status-warn">
                  {warnSubjects.length} condonation (75–84%)
                </span>
              ) : (
                <span className="text-status-safe">All {subjects.length} subjects ≥85% safe</span>
              )}
            </div>
            <div className="mt-1.5 font-mono text-[11px] text-ink-muted">
              Click for LTPS weights &amp; What-If simulator
            </div>
          </div>
          <RadialGauge
            value={avgAttendance}
            size={84}
            strokeWidth={6}
            status={avgStatus}
            label={`${avgAttendance}%`}
            sublabel="AVG"
          />
        </button>

        {/* Cumulative CGPA */}
        <button
          onClick={() => onNavigate("cgpa")}
          className="xl:col-span-3 text-left rounded-xl border border-hairline bg-surface-1 p-5 hover:border-hairline-strong hover:bg-surface-2/40 transition-colors flex flex-col justify-between"
        >
          <div className="flex items-center justify-between font-mono text-[11px] uppercase tracking-wider text-ink-secondary">
            <span>Cumulative CGPA</span>
            <Award className="h-4 w-4 text-brass" />
          </div>
          {!cgpa && loadingModules?.cgpa ? (
            <div className="mt-3 space-y-2.5 animate-pulse">
              <div className="h-8 w-24 rounded-md bg-surface-2" />
              <div className="h-3.5 w-36 rounded bg-surface-2" />
            </div>
          ) : (
            <>
              <div className={`mt-3 flex items-baseline gap-2.5 ${privacyBlur ? "privacy-blur" : ""}`}>
                <span className="font-mono text-3xl font-bold tabular-nums text-ink-primary">
                  {cgpa ? <AnimatedNumber value={cgpa.overall_cgpa} decimals={2} /> : "—"}
                </span>
                <span className="font-mono text-xs text-emerald tabular-nums">
                  {cgpa ? `${cgpa.total_credits} cr` : ""}
                </span>
              </div>
              <div className={`mt-2 text-xs text-ink-muted truncate tabular-nums ${privacyBlur ? "privacy-blur" : ""}`}>
                {cgpa
                  ? `Eq ${Math.max(0, 10 * cgpa.overall_cgpa - 7.5).toFixed(1)}%${
                      cgpa.trend?.length
                        ? ` · SGPA ${cgpa.trend[cgpa.trend.length - 1].sgpa.toFixed(2)}`
                        : ""
                    }`
                  : "Tap to simulate semester SGPA"}
              </div>
            </>
          )}
        </button>

        {/* Next / Last Exam Seating */}
        <button
          onClick={() => onNavigate("exams")}
          className="xl:col-span-3 text-left rounded-xl border border-hairline bg-surface-1 p-5 hover:border-hairline-strong hover:bg-surface-2/40 transition-colors flex flex-col justify-between"
        >
          <div className="flex items-center justify-between font-mono text-[11px] uppercase tracking-wider text-ink-secondary">
            <span>{upcomingSeat ? "Next Exam Seat" : lastSeat ? "Last Exam Seat" : "Next Exam Seat"}</span>
            <MapPin className="h-4 w-4 text-emerald" />
          </div>
          {!exams && loadingModules?.exams ? (
            <div className="mt-3 space-y-2.5 animate-pulse">
              <div className="h-6 w-32 rounded-md bg-surface-2" />
              <div className="h-3.5 w-40 rounded bg-surface-2" />
            </div>
          ) : (
            <>
              <div className="mt-3 font-display text-lg font-bold text-ink-primary truncate">
                {nextExam
                  ? `${
                      nextExam.room_no || nextExam["Room No"] || nextExam["Room"]
                        ? `Room ${nextExam.room_no || nextExam["Room No"] || nextExam["Room"]}`
                        : nextExam.course_code || nextExam["Course Code"] || "Allotted"
                    }`
                  : exams
                  ? "No Seating Published"
                  : "Seating Unavailable"}
              </div>
              <div className="mt-2 font-mono text-xs text-ink-secondary truncate tabular-nums">
                {nextExam
                  ? `${nextExam.course_code || nextExam["Course Code"] || ""}${
                      nextExam.exam_date || nextExam["Exam Date"]
                        ? ` · ${nextExam.exam_date || nextExam["Exam Date"]}`
                        : ""
                    }${
                      !upcomingSeat && sortedSeating.length > 1
                        ? ` · ${sortedSeating.length} total`
                        : ""
                    }`
                  : "Seating, results & scripts"}
              </div>
            </>
          )}
        </button>

        {/* Financial Ledger */}
        <button
          onClick={() => onNavigate("fees")}
          className="xl:col-span-2 text-left rounded-xl border border-hairline bg-surface-1 p-5 hover:border-hairline-strong hover:bg-surface-2/40 transition-colors flex flex-col justify-between"
        >
          <div className="flex items-center justify-between font-mono text-[11px] uppercase tracking-wider text-ink-secondary">
            <span>Fees Paid</span>
            <CreditCard className="h-4 w-4 text-brass" />
          </div>
          {!fees && loadingModules?.fees ? (
            <div className="mt-3 space-y-2.5 animate-pulse">
              <div className="h-7 w-28 rounded-md bg-surface-2" />
              <div className="h-3.5 w-32 rounded bg-surface-2" />
            </div>
          ) : (
            <>
              <div className={`mt-3 font-mono text-2xl font-bold tabular-nums text-brass ${privacyBlur ? "privacy-blur" : ""}`}>
                {fees ? `₹${totalPaid.toLocaleString("en-IN")}` : "—"}
              </div>
              <div className="mt-2 text-xs text-ink-muted truncate tabular-nums">
                {fees?.payments?.length || 0} receipts · Ctrl+K catalog
              </div>
            </>
          )}
        </button>
      </div>

      {/* Condonation Saved & Safe-Zone Metrics Strip */}
      {subjects.length > 0 && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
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
              Safe-Zone Ratio
            </div>
            <div className="mt-1 font-mono text-lg font-bold text-ink-primary tabular-nums flex items-center gap-1.5">
              <ShieldCheck className="h-4 w-4 text-emerald shrink-0" />
              <span>
                {studentMetrics.safeCount} / {studentMetrics.totalSubjects} Safe
              </span>
            </div>
            <div className="mt-0.5 font-mono text-[10px] text-ink-muted">
              Subjects currently ≥85%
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
              Bunk Buffer Avg
            </div>
            <div className="mt-1 font-mono text-lg font-bold text-emerald tabular-nums">
              +<AnimatedNumber value={studentMetrics.avgBufferPct} decimals={1} suffix="%" />
            </div>
            <div className="mt-0.5 font-mono text-[10px] text-ink-muted">
              Avg cushion above 85%
            </div>
          </div>
        </div>
      )}

      {/* Can I Skip Today? Morning Triage Card */}
      <MorningTriageCard
        weekly={effectiveWeekly}
        subjects={subjects}
        tcbrMode={tcbrMode}
        todayStatuses={todayStatus?.statuses}
        collapsedByDefault={isExamModeActive}
      />

      {/* Main Asymmetric 12-Col Bento Workspace */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Attendance Health Matrix (8 Cols) */}
        <section className="xl:col-span-8 rounded-xl border border-hairline bg-surface-1 p-5 lg:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-hairline">
            <div className="flex items-center gap-2">
              <BookOpen className="h-4 w-4 text-emerald" />
              <h2 className="font-display text-base font-semibold text-ink-primary">
                Attendance Health Matrix
              </h2>
            </div>
            <div className="flex items-center gap-4 text-[11px] font-mono text-ink-muted">
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-0.5 bg-status-danger" /> 75% Detention
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-0.5 bg-status-safe" /> 85% Safe
              </span>
              <button
                onClick={() => onNavigate("attendance")}
                className="text-emerald hover:underline font-medium"
              >
                Open Register →
              </button>
            </div>
          </div>

          {subjects.length === 0 ? (
            <div className="mt-4">
              <EmptyTermCard
                yearLabel={yearLabel}
                semLabel={semLabel}
                classworkStart={classworkStart}
                onSwitchToFallback={
                  semLabel.toLowerCase().includes("odd") ? undefined : onSwitchToPrevTerm
                }
              />
            </div>
          ) : (
            <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-3">
            {subjects.map((subj) => {
              const m = subj.modes[tcbrMode];
              const fillColor =
                m.status === "safe"
                  ? "bg-status-safe"
                  : m.status === "warn"
                    ? "bg-status-warn"
                    : "bg-status-danger";
              const riskTag =
                m.percentage >= 85
                  ? "Safe"
                  : m.percentage >= 75
                    ? "Condonation"
                    : "Detention Risk";

              return (
                <button
                  key={subj.course_code}
                  onClick={() => onNavigate("attendance")}
                  className="text-left rounded-lg border border-hairline bg-canvas p-3.5 hover:border-hairline-strong transition-colors"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-semibold text-brass">
                          {subj.course_code}
                        </span>
                        <span className="font-mono text-[10px] uppercase tracking-wider text-ink-muted">
                          {riskTag}
                        </span>
                      </div>
                      <div className="mt-0.5 text-xs font-medium text-ink-primary truncate">
                        {subj.course_name}
                      </div>
                    </div>
                    <StatusBadge status={m.status} label={`${m.percentage}%`} />
                  </div>

                  {/* Proportional Bar with 75% & 85% Vertical Markers */}
                  <div className="relative mt-3 h-2 w-full rounded-full bg-surface-2 overflow-visible">
                    <div
                      className={`h-full rounded-full transition-all ${fillColor}`}
                      style={{ width: `${Math.min(100, m.percentage)}%` }}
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
                    <span>Raw {m.raw_percentage.toFixed(1)}%</span>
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

        {/* Right Rail: Today's Live Class Timeline + Counselling / Detention Alert (4 Cols) */}
        <div className="xl:col-span-4 space-y-6">
          <section className="rounded-xl border border-hairline bg-surface-1 p-5">
            <div className="flex items-center justify-between pb-3 border-b border-hairline">
              <div className="flex items-center gap-2">
                <CalendarClock className="h-4 w-4 text-emerald" />
                <h2 className="font-display text-base font-semibold text-ink-primary">
                  Today ({todayDay})
                </h2>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    handleCopy(
                      "dash-tt",
                      formatTodayTimetableWhatsApp(todayDay, todaySlots)
                    )
                  }
                  title="Copy Today's Timetable for WhatsApp"
                  className="inline-flex items-center gap-1 rounded-md border border-hairline bg-surface-2 px-2 py-1 font-mono text-[10px] text-ink-secondary hover:text-ink-primary active:scale-95 transition-all"
                >
                  {copiedKey === "dash-tt" ? (
                    <Check className="h-3 w-3 text-emerald" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                  <span>{copiedKey === "dash-tt" ? "Copied!" : "WhatsApp"}</span>
                </button>
                <button
                  onClick={() => onNavigate("timetable")}
                  className="font-mono text-xs text-emerald hover:underline"
                >
                  Weekly →
                </button>
              </div>
            </div>

            {todaySlots.length === 0 ? (
              <div className="py-8 text-center text-xs text-ink-muted">
                No scheduled classes for {todayDay}.
              </div>
            ) : (
              <div className="mt-4 relative pl-4 border-l border-hairline-strong space-y-3">
                {todaySlots.map((slot, idx) => {
                  const att = subjects.find((s) => s.course_code === slot.course_code)?.modes[
                    tcbrMode
                  ];
                  const slotType =
                    slot.label.match(/\(([LTPS])\)|\b([LTPS])\b/i)?.[1]?.toUpperCase() ||
                    slot.label.match(/\(([LTPS])\)|\b([LTPS])\b/i)?.[2]?.toUpperCase() ||
                    `P${slot.period_start}`;
                  return (
                    <div
                      key={`${slot.start_time}-${idx}`}
                      className="relative rounded-lg border border-hairline bg-canvas p-3"
                    >
                      <span className="absolute -left-[21px] top-4 h-2.5 w-2.5 rounded-full border-2 border-surface-1 bg-emerald" />
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[11px] font-semibold text-brass tabular-nums">
                          {slot.start_time} – {slot.end_time}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <span className="rounded border border-hairline bg-surface-2 px-1.5 py-0.5 font-mono text-[10px] text-ink-secondary">
                            {slotType}
                          </span>
                          {att && <StatusBadge status={att.status} label={`${att.percentage}%`} />}
                        </div>
                      </div>
                      <div className="mt-1 text-xs font-medium text-ink-primary">
                        {slot.course_code} · {slot.course_name}
                      </div>
                      {slot.room && (
                        <div className="mt-1 font-mono text-[10px] text-ink-muted">
                          Room: {slot.room}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="rounded-xl border border-hairline bg-surface-1 p-5">
            <div className="flex items-center justify-between pb-3 border-b border-hairline">
              <div className="flex items-center gap-2">
                <MessageSquare className="h-4 w-4 text-brass" />
                <h2 className="font-display text-base font-semibold text-ink-primary">
                  Counselling &amp; Alerts
                </h2>
              </div>
              <button
                onClick={() => onNavigate("counselling")}
                className="font-mono text-xs text-emerald hover:underline"
              >
                Diary →
              </button>
            </div>

            {latestNote ? (
              <div className="mt-3 rounded-lg border border-hairline bg-canvas p-3.5 space-y-1.5">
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
                  . Open Attendance Register to plan recovery.
                </div>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
