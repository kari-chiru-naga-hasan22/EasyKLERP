import React, { useState } from "react";
import { MapPin } from "lucide-react";
import type { ExamsResponse } from "@/lib/types";

interface ExamsPageProps {
  exams: ExamsResponse | null;
  loading: boolean;
}

type ExamTab = "seating" | "results" | "scripts" | "online";

export const ExamsPage: React.FC<ExamsPageProps> = ({ exams, loading }) => {
  const [tab, setTab] = useState<ExamTab>("seating");

  if (loading && !exams) {
    return <div className="text-sm text-[#9B968E]">Loading exam section data...</div>;
  }

  const tabs: { id: ExamTab; label: string; count: number }[] = [
    { id: "seating", label: "Exam Seating Room", count: exams?.seating.length || 0 },
    { id: "results", label: "End Exam Results", count: exams?.end_results.length || 0 },
    { id: "scripts", label: "In-Sem Answer Scripts", count: exams?.answer_scripts.length || 0 },
    { id: "online", label: "Take an Exam", count: exams?.online_exams.length || 0 },
  ];

  const rows =
    tab === "seating"
      ? exams?.seating || []
      : tab === "results"
        ? exams?.end_results || []
        : tab === "scripts"
          ? exams?.answer_scripts || []
          : exams?.online_exams || [];

  const columns = rows.length > 0 ? Object.keys(rows[0]).filter((k) => !k.endsWith("_href")) : [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-[#F3F1EC]">
          Exam Section
        </h1>
        <p className="mt-1 text-xs text-[#9B968E]">
          Seating plan, end-semester results, evaluated in-sem answer scripts, and scheduled online
          exams.
        </p>
      </div>

      {/* Highlighted Upcoming Exam Seating Banner */}
      {exams?.seating && exams.seating.length > 0 && (() => {
        const first = exams.seating[0];
        const code = first["Course Code"] || first["course_code"] || first["col_6"] || "";
        const name = first["Course Name"] || first["course_name"] || "";
        const date = first["Exam Date"] || first["Date"] || first["col_2"] || "";
        const slot = (first["Exam Slot"] || first["Session"] || first["col_4"] || "").toUpperCase();
        const type = first["Exam Type"] || first["col_3"] || "";
        const room = first["Room No"] || first["Room"] || first["col_7"] || "";
        return (
          <div className="rounded-xl border border-[#D97736]/40 bg-[#D97736]/10 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="rounded-lg bg-[#D97736] p-2.5 text-[#0C0C0B]">
                <MapPin className="h-5 w-5" />
              </div>
              <div>
                <div className="text-xs font-mono text-[#E68748]">UPCOMING EXAM SEATING</div>
                <div className="mt-0.5 font-display text-lg font-bold text-[#F3F1EC]">
                  {code} {name ? `— ${name}` : ""}
                </div>
                <div className="mt-0.5 text-xs text-[#9B968E]">
                  {date} {slot ? `· Slot: ${slot}` : ""} {type ? `(${type})` : ""}
                </div>
              </div>
            </div>
            <div className="rounded-lg border border-[#D97736]/40 bg-[#0C0C0B] px-4 py-2.5 text-right font-mono">
              <div className="text-xs text-[#9B968E]">{type || "Allotted Room"}</div>
              <div className="text-lg font-bold text-[#F3F1EC]">
                Room {room}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Tabs */}
      <div className="flex flex-wrap gap-2">
        {tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`rounded-lg border px-3.5 py-2 text-xs font-medium transition-colors ${
              tab === t.id
                ? "border-[#D97736] bg-[#D97736]/15 text-[#F3F1EC]"
                : "border-[#262523] bg-[#141413] text-[#9B968E] hover:text-[#F3F1EC]"
            }`}
          >
            {t.label} <span className="ml-1 font-mono opacity-75">({t.count})</span>
          </button>
        ))}
      </div>

      {/* Data Table */}
      <div className="rounded-xl border border-[#262523] bg-[#141413] overflow-hidden">
        {rows.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#9B968E]">
            No records found for this exam section tab.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#262523] bg-[#0C0C0B] text-[#9B968E]">
                  {columns.map((col) => (
                    <th key={col} className="px-4 py-3 font-medium">
                      {col}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#262523]">
                {rows.map((row, rIdx) => (
                  <tr key={rIdx} className="hover:bg-[#1C1B1A]">
                    {columns.map((col) => (
                      <td key={col} className="px-4 py-3 font-mono text-[#F3F1EC] tabular-nums">
                        {row[col]}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
