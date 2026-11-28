import React from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  Award,
  CheckCircle2,
  Clock,
  CreditCard,
  FileText,
  MessageSquare,
} from "lucide-react";
import { StatusBadge } from "@/components/StatusBadge";
import type {
  AttendanceSubject,
  CgpaResponse,
  CounsellingResponse,
  ExamsResponse,
  FeesResponse,
  NavRoute,
  TcbrMode,
  TimetableSlot,
} from "@/lib/types";

interface DashboardPageProps {
  subjects: AttendanceSubject[];
  tcbrMode: TcbrMode;
  todaySlots: TimetableSlot[];
  todayDay: string;
  cgpa: CgpaResponse | null;
  exams: ExamsResponse | null;
  fees: FeesResponse | null;
  counselling: CounsellingResponse | null;
  onNavigate: (r: NavRoute) => void;
}

export const DashboardPage: React.FC<DashboardPageProps> = ({
  subjects,
  tcbrMode,
  todaySlots,
  todayDay,
  cgpa,
  exams,
  fees,
  counselling,
  onNavigate,
}) => {
  const avgAttendance =
    subjects.length > 0
      ? Math.round(
          subjects.reduce((acc, s) => acc + s.modes[tcbrMode].percentage, 0) / subjects.length
        )
      : 0;
  const riskSubjects = subjects.filter((s) => s.modes[tcbrMode].percentage < 75);
  const warnSubjects = subjects.filter(
    (s) => s.modes[tcbrMode].percentage >= 75 && s.modes[tcbrMode].percentage < 85
  );

  const attendanceByCode = new Map(
    subjects.map((s) => [s.course_code, s.modes[tcbrMode]])
  );

  const nextExam = exams?.seating?.[0];
  const latestNote = counselling?.entries?.[0];

  return (
    <div className="space-y-6">
      {/* Top KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <button
          onClick={() => onNavigate("attendance")}
          className="text-left rounded-xl border border-[#262523] bg-[#141413] p-5 hover:bg-[#1C1B1A] hover:border-[#353330] transition-colors"
        >
          <div className="flex items-center justify-between text-xs text-[#9B968E]">
            <span>Avg Attendance ({tcbrMode === "official" ? "Official" : tcbrMode === "all_tcbr" ? "All TCBR" : "Raw"})</span>
            <CheckCircle2 className="h-4 w-4 text-[#2F9E66]" />
          </div>
          <div className="mt-2 font-mono text-3xl font-bold tabular-nums text-[#F3F1EC]">
            {avgAttendance}%
          </div>
          <div className="mt-1 text-xs text-[#9B968E]">
            {riskSubjects.length > 0 ? (
              <span className="text-[#EC756C]">{riskSubjects.length} below 75% condonation risk</span>
            ) : warnSubjects.length > 0 ? (
              <span className="text-[#EAB64D]">{warnSubjects.length} borderline (75–84%)</span>
            ) : (
              <span className="text-[#4CC38A]">All {subjects.length} subjects ≥85% safe</span>
            )}
          </div>
        </button>

        <button
          onClick={() => onNavigate("cgpa")}
          className="text-left rounded-xl border border-[#262523] bg-[#141413] p-5 hover:bg-[#1C1B1A] hover:border-[#353330] transition-colors"
        >
          <div className="flex items-center justify-between text-xs text-[#9B968E]">
            <span>Cumulative CGPA</span>
            <Award className="h-4 w-4 text-[#D97736]" />
          </div>
          <div className="mt-2 font-mono text-3xl font-bold tabular-nums text-[#F3F1EC]">
            {cgpa ? cgpa.overall_cgpa.toFixed(2) : "—"}
          </div>
          <div className="mt-1 text-xs text-[#9B968E] font-mono">
            {cgpa ? `${cgpa.total_credits} credits earned` : "Open CGPA simulator"}
          </div>
        </button>

        <button
          onClick={() => onNavigate("exams")}
          className="text-left rounded-xl border border-[#262523] bg-[#141413] p-5 hover:bg-[#1C1B1A] hover:border-[#353330] transition-colors"
        >
          <div className="flex items-center justify-between text-xs text-[#9B968E]">
            <span>Next Exam Room</span>
            <FileText className="h-4 w-4 text-[#D99B26]" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-[#F3F1EC] truncate">
            {nextExam ? `${nextExam.Room || "TBD"} · ${nextExam.Seat || ""}` : "No Exam Listed"}
          </div>
          <div className="mt-1 text-xs text-[#9B968E] truncate">
            {nextExam ? `${nextExam["Course Code"]} — ${nextExam.Date}` : "Check Exam Section"}
          </div>
        </button>

        <button
          onClick={() => onNavigate("fees")}
          className="text-left rounded-xl border border-[#262523] bg-[#141413] p-5 hover:bg-[#1C1B1A] hover:border-[#353330] transition-colors"
        >
          <div className="flex items-center justify-between text-xs text-[#9B968E]">
            <span>Fee Payments & Catalog</span>
            <CreditCard className="h-4 w-4 text-[#D97736]" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-[#F3F1EC]">
            {fees ? `${fees.payments.length} Receipts` : "Catalog Ready"}
          </div>
          <div className="mt-1 text-xs text-[#9B968E]">
            Search Condonation, Revaluation & Coursera fees
          </div>
        </button>
      </div>

      {/* Main Desktop Bento Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Attendance Snapshot (7 cols) */}
        <section className="xl:col-span-7 rounded-xl border border-[#262523] bg-[#141413] p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="font-display text-base font-semibold text-[#F3F1EC]">
                Subject Attendance Health
              </h2>
              <p className="text-xs text-[#9B968E]">
                Weighted L(100) · T(100) · P(50) · S(25) with ceiling rounding
              </p>
            </div>
            <button
              onClick={() => onNavigate("attendance")}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#D97736] hover:text-[#E68748]"
            >
              Full Register <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="space-y-3">
            {subjects.map((subj) => {
              const m = subj.modes[tcbrMode];
              const barColor =
                m.status === "safe"
                  ? "bg-[#2F9E66]"
                  : m.status === "warn"
                    ? "bg-[#D99B26]"
                    : "bg-[#D1493F]";
              return (
                <div
                  key={subj.course_code}
                  className="rounded-lg border border-[#262523] bg-[#0C0C0B] p-3.5"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs text-[#D97736]">{subj.course_code}</span>
                        <span className="text-sm font-medium text-[#F3F1EC] truncate">
                          {subj.course_name}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2.5 shrink-0">
                      <span className="font-mono text-xs text-[#9B968E] tabular-nums">
                        ({m.raw_percentage.toFixed(1)}%)
                      </span>
                      <StatusBadge status={m.status} label={`${m.percentage}%`} />
                    </div>
                  </div>
                  <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-[#1C1B1A]">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${barColor}`}
                      style={{ width: `${Math.min(100, m.percentage)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Right Column (5 cols): Today's Live Timeline + Counselling Note */}
        <div className="xl:col-span-5 space-y-6">
          <section className="rounded-xl border border-[#262523] bg-[#141413] p-5">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <Clock className="h-4 w-4 text-[#D97736]" />
                <h2 className="font-display text-base font-semibold text-[#F3F1EC]">
                  Today&apos;s Classes ({todayDay})
                </h2>
              </div>
              <button
                onClick={() => onNavigate("timetable")}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#D97736] hover:text-[#E68748]"
              >
                Weekly Grid <ArrowUpRight className="h-3.5 w-3.5" />
              </button>
            </div>

            {todaySlots.length === 0 ? (
              <div className="rounded-lg border border-[#262523] bg-[#0C0C0B] p-4 text-xs text-[#9B968E]">
                No classes scheduled for today.
              </div>
            ) : (
              <div className="space-y-2.5">
                {todaySlots.map((slot, idx) => {
                  const att = attendanceByCode.get(slot.course_code);
                  return (
                    <div
                      key={`${slot.course_code}-${idx}`}
                      className="flex items-center justify-between gap-3 rounded-lg border border-[#262523] bg-[#0C0C0B] p-3"
                    >
                      <div className="min-w-0">
                        <div className="font-mono text-xs text-[#D97736] tabular-nums">
                          {slot.start_time} – {slot.end_time}
                        </div>
                        <div className="mt-0.5 text-sm font-medium text-[#F3F1EC] truncate">
                          {slot.course_name || slot.label}
                        </div>
                        <div className="text-xs text-[#9B968E] font-mono">
                          {slot.course_code} {slot.room ? `· Room ${slot.room}` : ""}
                        </div>
                      </div>
                      {att && <StatusBadge status={att.status} label={`${att.percentage}%`} />}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Latest Counselling / Risk Alert */}
          <section className="rounded-xl border border-[#262523] bg-[#141413] p-5">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <MessageSquare className="h-4 w-4 text-[#D97736]" />
                <h2 className="font-display text-base font-semibold text-[#F3F1EC]">
                  Latest Counselling Remark
                </h2>
              </div>
              <button
                onClick={() => onNavigate("counselling")}
                className="text-xs font-medium text-[#D97736] hover:text-[#E68748]"
              >
                View All
              </button>
            </div>
            {latestNote ? (
              <div className="rounded-lg border border-[#262523] bg-[#0C0C0B] p-3.5 space-y-1.5">
                <div className="flex items-center justify-between text-xs text-[#9B968E]">
                  <span className="font-medium text-[#F3F1EC]">{latestNote.Category || "Session"}</span>
                  <span className="font-mono">{latestNote.Date}</span>
                </div>
                <p className="text-xs leading-relaxed text-[#9B968E]">{latestNote.Remarks}</p>
              </div>
            ) : (
              <div className="text-xs text-[#9B968E]">No recent counselling diary remarks.</div>
            )}

            {riskSubjects.length > 0 && (
              <div className="mt-3 flex items-start gap-2.5 rounded-lg border border-[#D1493F]/40 bg-[#D1493F]/10 p-3 text-xs text-[#EC756C]">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                <div>
                  <strong>Condonation Alert:</strong>{" "}
                  {riskSubjects.map((s) => `${s.course_code} (${s.modes[tcbrMode].percentage}%)`).join(", ")}.
                  Check the Attendance Register recovery calculator.
                </div>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
