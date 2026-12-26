import React, { useEffect, useMemo, useState } from "react";
import { ChevronRight } from "lucide-react";
import { EmptyTermCard } from "@/components/EmptyTermCard";
import { IdCard } from "@/components/IdCard";
import { MorningTriageCard } from "@/components/MorningTriageCard";
import { SkipChips } from "@/components/SkipChips";
import { Button, Meter, Notice, PageTitle, Panel, STATUS_TEXT } from "@/components/ui";
import { usePrivacy } from "@/context/PrivacyContext";
import type { AcademicCalendarConfig } from "@/lib/academicCalendar";
import { hasClasses } from "@/lib/attendanceMath";
import { getSeatDateText, pickNextSeat } from "@/lib/examSeating";
import { detectExamWeek } from "@/lib/examWeekDetector";
import { sumSuccessfulPayments } from "@/lib/fees";
import { getIstTodayIso } from "@/lib/semesterEngine";
import { computeStudentMetrics, FLAT_CONDONATION_FEE_INR } from "@/lib/studentMetrics";
import { longDate, plural, readableName } from "@/lib/text";
import { copyToClipboard, formatSeatingWhatsApp } from "@/lib/whatsappCopy";
import type {
  AttendanceSubject,
  CgpaResponse,
  CounsellingResponse,
  ExamsResponse,
  FeesResponse,
  NavRoute,
  ProfileSummary,
  TcbrMode,
  TimetableSlot,
  TodayAttendanceStatusResponse,
} from "@/lib/types";

interface DashboardPageProps {
  profile?: ProfileSummary | null;
  subjects: AttendanceSubject[];
  tcbrMode: TcbrMode;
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
  onOpenWrapped?: () => void;
  examModeOverride?: boolean | null;
  onToggleExamMode?: () => void;
  todayStatus?: TodayAttendanceStatusResponse | null;
  checkingTodayStatus?: boolean;
  onRecheckTodayStatus?: () => void;
  /** Keeps the all-safe streak separate per student. Leave out to not record one (demo). */
  streakScope?: string;
}

const ORDER = { danger: 0, warn: 1, safe: 2, none: 3 };

export const DashboardPage: React.FC<DashboardPageProps> = ({
  profile,
  subjects,
  tcbrMode,
  weeklyTimetable,
  cgpa,
  exams,
  fees,
  counselling,
  loadingModules,
  onNavigate,
  fallbackNotice,
  onDismissFallbackNotice,
  yearLabel = "",
  semLabel = "",
  classworkStart,
  calendarConfig,
  onSwitchToPrevTerm,
  prevTermLabel,
  onOpenWrapped,
  examModeOverride,
  onToggleExamMode,
  todayStatus,
  checkingTodayStatus = false,
  onRecheckTodayStatus,
  streakScope,
}) => {
  const [now, setNow] = useState(() => new Date());
  const [copied, setCopied] = useState(false);
  const { privacyBlur } = usePrivacy();
  const blur = privacyBlur ? "privacy-blur" : "";

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(timer);
  }, []);

  const metrics = useMemo(
    () => computeStudentMetrics(subjects, tcbrMode, { updateStreak: true, streakScope }),
    [subjects, tcbrMode, streakScope]
  );
  const sorted = useMemo(
    () =>
      subjects
        .map((s) => ({ ...s, m: s.modes[tcbrMode], started: hasClasses(s.modes[tcbrMode]) }))
        .sort(
          (a, b) =>
            ORDER[a.started ? a.m.status : "none"] - ORDER[b.started ? b.m.status : "none"] ||
            a.m.percentage - b.m.percentage
        ),
    [subjects, tcbrMode]
  );

  const todayIso = getIstTodayIso(now);
  const { row: seat, isUpcoming } = pickNextSeat(exams?.seating || [], todayIso);
  const examWeek = detectExamWeek(calendarConfig, now);
  const examMode = examModeOverride ?? examWeek.isExamWeek;
  const paid = sumSuccessfulPayments(fees?.payments);
  const note = counselling?.entries?.[0];

  const low = metrics.detainedRiskCount;
  const middle = metrics.condonationRiskCount;
  const summary =
    metrics.totalSubjects === 0
      ? "No class counted yet"
      : low + middle === 0
        ? `All ${metrics.totalSubjects} subjects with classes are at 85% or more${
            metrics.safeStreakDays > 1 ? `, for ${metrics.safeStreakDays} days in a row` : ""
          }.`
        : [
            low > 0 && `${plural(low, "subject")} below 75%, where you can be detained`,
            middle > 0 &&
              `${plural(middle, "subject")} between 75 and 84%, where a ₹${FLAT_CONDONATION_FEE_INR} condonation fee applies`,
          ]
            .filter(Boolean)
            .join(". ") + ".";

  const glance: { id: NavRoute; label: string; value: React.ReactNode; note?: React.ReactNode; private?: boolean }[] = [
    {
      id: "cgpa",
      label: "CGPA",
      value: cgpa ? cgpa.overall_cgpa.toFixed(2) : loadingModules?.cgpa ? "Loading" : "Open",
      note: cgpa && `${cgpa.total_credits} credits, about ${Math.max(0, 10 * cgpa.overall_cgpa - 7.5).toFixed(1)}%`,
      private: Boolean(cgpa),
    },
    {
      id: "exams",
      label: isUpcoming || !seat ? "Next exam" : "Last exam",
      value: seat
        ? seat.room_no
          ? `Room ${seat.room_no}`
          : seat.course_code
        : loadingModules?.exams
          ? "Loading"
          : "No seat yet",
      note: seat && [readableName(seat.course_name) || seat.course_code, getSeatDateText(seat)].filter(Boolean).join(", "),
    },
    {
      id: "fees",
      label: "Fees paid",
      value: fees ? `₹${paid.total.toLocaleString("en-IN")}` : loadingModules?.fees ? "Loading" : "Open",
      note: fees && plural(paid.count, "payment"),
      private: Boolean(fees),
    },
  ];

  const facts = cgpa ? [{ label: "CGPA", value: cgpa.overall_cgpa.toFixed(2) }] : [];
  const examToggle = (
    <Button className="w-full sm:w-auto" look={examMode ? "quiet" : "secondary"} onClick={onToggleExamMode}>
      {examMode ? "Hide exam shortcuts" : "Show exam shortcuts"}
    </Button>
  );

  return (
    <div className="space-y-5 md:space-y-8">
      <PageTitle title={longDate(todayIso)}>
        {onToggleExamMode && (
          <div className="hidden sm:block">{examToggle}</div>
        )}
      </PageTitle>

      {fallbackNotice && <Notice onDismiss={onDismissFallbackNotice}>{fallbackNotice}</Notice>}

      {/* On laptops the card hangs beside today's classes */}
      {profile && (
        <IdCard
          wide
          profile={profile}
          facts={facts}
          onOpen={() => onNavigate("profile")}
          className={`max-w-md ${subjects.length > 0 ? "lg:hidden" : ""}`}
        />
      )}

      {examMode && (
        <Panel
          title={
            examWeek.eventName
              ? examWeek.status === "imminent"
                ? `${examWeek.eventName} starts in ${plural(examWeek.daysUntilStart || 0, "day")}`
                : examWeek.eventName
              : "Exams"
          }
        >
          {seat && isUpcoming ? (
            <p>
              <strong>{readableName(seat.course_name) || seat.course_code}</strong> on {getSeatDateText(seat)}
              {seat.room_no && `, room ${seat.room_no}`}
              {seat.seat_no && `, seat ${seat.seat_no}`}
            </p>
          ) : (
            <p className="text-sm text-ink-secondary">Your seat appears here once the ERP has published it.</p>
          )}
          <div className="mt-4 flex flex-wrap gap-2">
            <Button look="primary" onClick={() => onNavigate("hallticket")}>
              Hall ticket
            </Button>
            <Button onClick={() => onNavigate("exams")}>Seats and question papers</Button>
            <Button onClick={() => onNavigate("courses")}>Marks predictor</Button>
            {seat && isUpcoming && (
              <Button onClick={async () => setCopied(await copyToClipboard(formatSeatingWhatsApp(seat)))}>
                {copied ? "Copied" : "Copy seat for WhatsApp"}
              </Button>
            )}
          </div>
        </Panel>
      )}

      {subjects.length === 0 ? (
        <EmptyTermCard
          yearLabel={yearLabel}
          semLabel={semLabel}
          classworkStart={classworkStart}
          fallbackSemLabel={prevTermLabel}
          onSwitchToFallback={onSwitchToPrevTerm}
        />
      ) : (
        <>
          <MorningTriageCard
            weekly={weeklyTimetable}
            subjects={subjects}
            tcbrMode={tcbrMode}
            calendar={calendarConfig}
            now={now}
            todayStatuses={todayStatus?.statuses}
            checking={checkingTodayStatus}
            onRecheck={onRecheckTodayStatus}
            aside={
              profile && (
                <IdCard
                  className="-mt-2 mr-3"
                  profile={profile}
                  facts={facts}
                />
              )
            }
          />

          <section className="pt-4">
            <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
              <div>
                <h2 className="section-title">Attendance</h2>
                <p className="mt-1.5 max-w-[65ch] text-ink-secondary">{summary}</p>
              </div>
              <Button onClick={() => onNavigate("attendance")}>Plan and details</Button>
            </div>
            <ul className="mt-5 divide-y divide-hairline max-sm:panel sm:grid sm:grid-cols-2 sm:gap-3 sm:divide-y-0 lg:grid-cols-3">
              {sorted.map((s) => {
                const status = s.started ? s.m.status : "none";
                return (
                  <li key={s.course_code} className="p-4 sm:panel sm:p-5">
                    <div className="flex items-start justify-between gap-4 sm:min-h-[2.75rem]">
                      <p className="line-clamp-2 font-medium leading-snug">{readableName(s.course_name) || s.course_code}</p>
                      <p className={`figure shrink-0 text-2xl leading-none ${STATUS_TEXT[status]}`}>
                        {s.started ? `${s.m.percentage}%` : "New"}
                      </p>
                    </div>
                    <Meter className="mt-3" value={s.started ? s.m.percentage : null} status={status} />
                    <SkipChips metrics={s.m} className="mt-3" />
                  </li>
                );
              })}
            </ul>
          </section>
        </>
      )}

      <section className="pt-4">
        <h2 className="section-title">At a glance</h2>
        <ul className="panel mt-4 overflow-hidden lg:grid lg:grid-cols-3">
          {glance.map((g) => (
            <li key={g.id} className="border-t border-hairline first:border-t-0 lg:border-l lg:border-t-0 lg:first:border-l-0">
              <button
                type="button"
                onClick={() => onNavigate(g.id)}
                className="relative flex min-h-[56px] w-full items-center gap-4 px-4 py-4 text-left hover:text-accent lg:h-full lg:flex-col lg:items-stretch lg:gap-2 lg:p-5"
              >
                <span className="w-20 shrink-0 text-sm text-ink-secondary md:w-48">{g.label}</span>
                <span className={`min-w-0 flex-1 ${g.private ? blur : ""}`}>
                  <span className="figure text-xl lg:text-2xl">{g.value}</span>
                  {g.note && <span className="block truncate text-sm text-ink-secondary">{g.note}</span>}
                </span>
                <ChevronRight className="h-5 w-5 shrink-0 text-ink-muted lg:absolute lg:right-4 lg:top-5" aria-hidden />
              </button>
            </li>
          ))}
          {note && (
            <li className="border-t border-hairline lg:col-span-3">
              <button
                type="button"
                onClick={() => onNavigate("counselling")}
                className="flex w-full items-center gap-4 px-4 py-4 text-left hover:text-accent lg:px-5"
              >
                <span className="w-20 shrink-0 text-sm text-ink-secondary md:w-48">Counselling</span>
                <span className="min-w-0 flex-1 text-sm">
                  <span className="line-clamp-2">{note.Remarks || note.Category}</span>
                  <span className="text-ink-secondary">{note.Date}</span>
                </span>
                <ChevronRight className="h-5 w-5 shrink-0 text-ink-muted" aria-hidden />
              </button>
            </li>
          )}
        </ul>
      </section>

      {onToggleExamMode && <div className="sm:hidden">{examToggle}</div>}
      {onOpenWrapped && subjects.length > 0 && (
        <Button className="w-full sm:w-auto" onClick={onOpenWrapped}>
          Make a semester recap to share
        </Button>
      )}
    </div>
  );
};
