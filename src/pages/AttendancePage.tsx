import React, { useState } from "react";
import { Calculator, ChevronDown, ChevronUp, RotateCcw } from "lucide-react";
import { StatusBadge } from "@/components/StatusBadge";
import { simulateAttendance } from "@/lib/attendanceMath";
import type { AttendanceSubject, TcbrMode } from "@/lib/types";

interface AttendancePageProps {
  subjects: AttendanceSubject[];
  tcbrMode: TcbrMode;
  onModeChange: (mode: TcbrMode) => void;
}

const MODE_TABS: { id: TcbrMode; label: string; desc: string }[] = [
  { id: "official", label: "Official Portal", desc: "Subtracts TCBR only when Fr Date = Y" },
  { id: "all_tcbr", label: "All TCBR Included", desc: "Subtracts TCBR for all components" },
  { id: "raw", label: "Raw (No TCBR)", desc: "Uses raw conducted hours for all" },
];

export const AttendancePage: React.FC<AttendancePageProps> = ({
  subjects,
  tcbrMode,
  onModeChange,
}) => {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [simDeltas, setSimDeltas] = useState<
    Record<string, Record<string, { attend: number; skip: number }>>
  >({});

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

  const safeCount = subjects.filter((s) => s.modes[tcbrMode].percentage >= 85).length;
  const warnCount = subjects.filter(
    (s) => s.modes[tcbrMode].percentage >= 75 && s.modes[tcbrMode].percentage < 85
  ).length;
  const dangerCount = subjects.filter((s) => s.modes[tcbrMode].percentage < 75).length;

  return (
    <div className="space-y-6">
      {/* Header & 3-Way TCBR Mode Switcher */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#F3F1EC]">
            Attendance Register
          </h1>
          <p className="mt-1 text-xs text-[#9B968E]">
            Exact KL formula: L=100 · T=100 · P=50 · S=25 with ceiling rounding. TCBR reduces
            conducted hours.
          </p>
        </div>

        <div className="inline-flex rounded-xl border border-[#262523] bg-[#141413] p-1">
          {MODE_TABS.map((t) => (
            <button
              key={t.id}
              onClick={() => onModeChange(t.id)}
              title={t.desc}
              className={`rounded-lg px-3.5 py-2 text-xs font-medium transition-colors ${
                tcbrMode === t.id
                  ? "bg-[#D97736] text-[#0C0C0B] font-semibold"
                  : "text-[#9B968E] hover:text-[#F3F1EC]"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-[#262523] bg-[#141413] p-4">
          <div className="text-xs text-[#9B968E]">Total Subjects</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums">{subjects.length}</div>
        </div>
        <div className="rounded-xl border border-[#2F9E66]/30 bg-[#141413] p-4">
          <div className="text-xs text-[#4CC38A]">Safe (≥85%)</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#4CC38A]">
            {safeCount}
          </div>
        </div>
        <div className="rounded-xl border border-[#D99B26]/30 bg-[#141413] p-4">
          <div className="text-xs text-[#EAB64D]">Condonation (75–84%)</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#EAB64D]">
            {warnCount}
          </div>
        </div>
        <div className="rounded-xl border border-[#D1493F]/30 bg-[#141413] p-4">
          <div className="text-xs text-[#EC756C]">Detention Risk (&lt;75%)</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#EC756C]">
            {dangerCount}
          </div>
        </div>
      </div>

      {/* Subject Expandable List */}
      <div className="space-y-3">
        {subjects.map((subj) => {
          const m = subj.modes[tcbrMode];
          const officialPct = subj.modes.official.percentage;
          const allTcbrPct = subj.modes.all_tcbr.percentage;
          const isOpen = !!expanded[subj.course_code];
          const deltas = simDeltas[subj.course_code] || {};
          const hasSim = Object.values(deltas).some((d) => d.attend > 0 || d.skip > 0);
          const simResult = hasSim ? simulateAttendance(m, deltas) : null;

          return (
            <div
              key={subj.course_code}
              className="rounded-xl border border-[#262523] bg-[#141413] overflow-hidden"
            >
              {/* Summary Row */}
              <button
                onClick={() => toggleExpand(subj.course_code)}
                className="flex w-full flex-col lg:flex-row lg:items-center justify-between gap-4 p-4 lg:p-5 text-left hover:bg-[#1C1B1A] transition-colors"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded bg-[#0C0C0B] border border-[#262523] px-2 py-0.5 font-mono text-xs text-[#D97736]">
                      {subj.course_code}
                    </span>
                    <span className="font-display text-sm lg:text-base font-semibold text-[#F3F1EC]">
                      {subj.course_name}
                    </span>
                    {allTcbrPct > officialPct && tcbrMode === "official" && (
                      <span className="rounded border border-[#2F9E66]/35 bg-[#2F9E66]/10 px-2 py-0.5 text-[11px] font-mono text-[#4CC38A]">
                        All-TCBR: {allTcbrPct}%
                      </span>
                    )}
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-[#9B968E] font-mono tabular-nums">
                    <span>
                      Weighted: {m.weighted_attended} / {m.weighted_conducted}
                    </span>
                    <span>·</span>
                    <span>Raw: {m.raw_percentage.toFixed(2)}%</span>
                    <span>·</span>
                    <span>TCBR hrs: {m.tcbr}</span>
                  </div>
                </div>

                {/* Quick Bunk / Recovery Pill + Percentage */}
                <div className="flex items-center justify-between lg:justify-end gap-4 shrink-0">
                  <div className="flex flex-wrap gap-1.5">
                    {Object.entries(m.bunk_85).map(([ltps, br]) => (
                      <span
                        key={ltps}
                        className={`rounded-md border px-2 py-1 text-[11px] font-mono tabular-nums ${
                          br.recover > 0
                            ? "border-[#D1493F]/35 bg-[#D1493F]/10 text-[#EC756C]"
                            : "border-[#262523] bg-[#0C0C0B] text-[#9B968E]"
                        }`}
                      >
                        {br.recover > 0
                          ? `Need +${br.recover} ${ltps} for 85%`
                          : `Skip ${br.skippable} ${ltps} (≥85%)`}
                      </span>
                    ))}
                  </div>

                  <div className="flex items-center gap-3">
                    <StatusBadge status={m.status} label={`${m.percentage}%`} />
                    {isOpen ? (
                      <ChevronUp className="h-4 w-4 text-[#9B968E]" />
                    ) : (
                      <ChevronDown className="h-4 w-4 text-[#9B968E]" />
                    )}
                  </div>
                </div>
              </button>

              {/* Expanded Breakdown + What-If Simulator */}
              {isOpen && (
                <div className="border-t border-[#262523] bg-[#0C0C0B] p-4 lg:p-5 space-y-5">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-[#262523] text-[#9B968E]">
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
                      <tbody className="divide-y divide-[#262523]/70 font-mono tabular-nums">
                        {subj.components.map((c, idx) => (
                          <tr key={`${c.ltps}-${idx}`}>
                            <td className="py-2.5 pr-3 font-semibold text-[#F3F1EC]">{c.ltps}</td>
                            <td className="py-2.5 px-3 text-[#D97736]">{c.weight}</td>
                            <td className="py-2.5 px-3 text-[#9B968E]">{c.section}</td>
                            <td className="py-2.5 px-3">
                              <span
                                className={`rounded px-1.5 py-0.5 text-[11px] ${
                                  c.fr_date === "Y"
                                    ? "bg-[#2F9E66]/15 text-[#4CC38A]"
                                    : "bg-[#D99B26]/15 text-[#EAB64D]"
                                }`}
                              >
                                {c.fr_date}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 text-right">{c.conducted}</td>
                            <td className="py-2.5 px-3 text-right text-[#4CC38A]">{c.attended}</td>
                            <td className="py-2.5 px-3 text-right text-[#EC756C]">{c.absent}</td>
                            <td className="py-2.5 px-3 text-right text-[#EAB64D]">{c.tcbr}</td>
                            <td className="py-2.5 pl-3 text-right">{c.portal_component_pct}%</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Bunk & Recovery Thresholds + Interactive Simulator */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <div className="rounded-lg border border-[#262523] bg-[#141413] p-4">
                      <div className="text-xs font-semibold text-[#F3F1EC] mb-2.5">
                        Bunk & Recovery Thresholds (85% Safe vs 75% Detention Threshold)
                      </div>
                      <div className="space-y-2 text-xs font-mono tabular-nums">
                        {Object.keys(m.bunk_85).map((ltps) => {
                          const b85 = m.bunk_85[ltps];
                          const b75 = m.bunk_75[ltps];
                          return (
                            <div
                              key={ltps}
                              className="flex items-center justify-between rounded border border-[#262523] bg-[#0C0C0B] px-3 py-2"
                            >
                              <span className="font-semibold text-[#D97736]">Type {ltps}</span>
                              <span className="text-[#9B968E]">
                                85%:{" "}
                                <strong className="text-[#F3F1EC]">
                                  {b85.recover > 0 ? `+${b85.recover} attend` : `${b85.skippable} skip`}
                                </strong>
                              </span>
                              <span className="text-[#9B968E]">
                                75%:{" "}
                                <strong className="text-[#F3F1EC]">
                                  {b75.recover > 0 ? `+${b75.recover} attend` : `${b75.skippable} skip`}
                                </strong>
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    <div className="rounded-lg border border-[#262523] bg-[#141413] p-4">
                      <div className="flex items-center justify-between mb-2.5">
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-[#F3F1EC]">
                          <Calculator className="h-3.5 w-3.5 text-[#D97736]" />
                          What-If Class Simulator
                        </div>
                        {hasSim && (
                          <button
                            onClick={() => resetSim(subj.course_code)}
                            className="inline-flex items-center gap-1 text-[11px] text-[#9B968E] hover:text-[#F3F1EC]"
                          >
                            <RotateCcw className="h-3 w-3" /> Reset
                          </button>
                        )}
                      </div>

                      <div className="space-y-2">
                        {Object.keys(m.bunk_85).map((ltps) => {
                          const d = deltas[ltps] || { attend: 0, skip: 0 };
                          return (
                            <div
                              key={ltps}
                              className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#262523] bg-[#0C0C0B] px-3 py-2 text-xs"
                            >
                              <span className="font-mono font-semibold text-[#D97736] w-8">
                                {ltps}
                              </span>
                              <div className="flex items-center gap-1.5 font-mono">
                                <span className="text-[#4CC38A]">Attend</span>
                                <button
                                  onClick={() => updateDelta(subj.course_code, ltps, "attend", -1)}
                                  className="h-6 w-6 rounded border border-[#262523] bg-[#141413] hover:bg-[#1C1B1A]"
                                >
                                  -
                                </button>
                                <span className="w-5 text-center tabular-nums">{d.attend}</span>
                                <button
                                  onClick={() => updateDelta(subj.course_code, ltps, "attend", 1)}
                                  className="h-6 w-6 rounded border border-[#262523] bg-[#141413] hover:bg-[#1C1B1A]"
                                >
                                  +
                                </button>
                              </div>
                              <div className="flex items-center gap-1.5 font-mono">
                                <span className="text-[#EC756C]">Skip</span>
                                <button
                                  onClick={() => updateDelta(subj.course_code, ltps, "skip", -1)}
                                  className="h-6 w-6 rounded border border-[#262523] bg-[#141413] hover:bg-[#1C1B1A]"
                                >
                                  -
                                </button>
                                <span className="w-5 text-center tabular-nums">{d.skip}</span>
                                <button
                                  onClick={() => updateDelta(subj.course_code, ltps, "skip", 1)}
                                  className="h-6 w-6 rounded border border-[#262523] bg-[#141413] hover:bg-[#1C1B1A]"
                                >
                                  +
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {simResult && (
                        <div className="mt-3 flex items-center justify-between rounded-lg border border-[#D97736]/40 bg-[#D97736]/10 px-3 py-2 text-xs">
                          <span className="text-[#F3F1EC]">Projected Attendance</span>
                          <div className="flex items-center gap-2 font-mono">
                            <span className="text-[#9B968E] tabular-nums">
                              ({simResult.rawPercentage.toFixed(2)}%)
                            </span>
                            <StatusBadge
                              status={simResult.status}
                              label={`${simResult.percentage}%`}
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
