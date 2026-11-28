import React, { useState } from "react";
import { motion } from "framer-motion";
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
    return (
      <div className="rounded-xl border border-hairline bg-surface-1 p-8 text-xs font-mono text-ink-secondary">
        Loading exam section data...
      </div>
    );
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

  const columns =
    rows.length > 0 ? Object.keys(rows[0]).filter((k) => !k.endsWith("_href")) : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 pb-4 border-b border-hairline">
        <div>
          <div className="font-mono text-[10px] uppercase tracking-widest text-ink-muted">
            Examination Cell
          </div>
          <h1 className="mt-1 font-display text-2xl lg:text-3xl font-bold tracking-tight text-ink-primary">
            Exam Section
          </h1>
        </div>
        <span className="text-xs text-ink-secondary">
          Seating plan, end-semester results, evaluated scripts &amp; online exams
        </span>
      </div>

      {/* Highlighted Upcoming Exam Seating Banner */}
      {exams?.seating &&
        exams.seating.length > 0 &&
        (() => {
          const first = exams.seating[0];
          const code = first["Course Code"] || first["course_code"] || first["col_6"] || "";
          const name = first["Course Name"] || first["course_name"] || "";
          const date = first["Exam Date"] || first["Date"] || first["col_2"] || "";
          const slot = (
            first["Exam Slot"] ||
            first["Session"] ||
            first["col_4"] ||
            ""
          ).toUpperCase();
          const type = first["Exam Type"] || first["col_3"] || "";
          const room = first["Room No"] || first["Room"] || first["col_7"] || "";
          return (
            <div className="rounded-xl border border-brass/40 bg-brass/10 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="rounded-lg bg-brass p-2.5 text-canvas shrink-0">
                  <MapPin className="h-5 w-5" />
                </div>
                <div>
                  <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-brass">
                    Upcoming Exam Seating
                  </div>
                  <div className="mt-0.5 font-display text-lg font-bold text-ink-primary">
                    {code} {name ? `— ${name}` : ""}
                  </div>
                  <div className="mt-0.5 text-xs text-ink-secondary font-mono tabular-nums">
                    {date} {slot ? `· Slot: ${slot}` : ""} {type ? `(${type})` : ""}
                  </div>
                </div>
              </div>
              <div className="rounded-lg border border-brass/40 bg-canvas px-4 py-2.5 text-right font-mono">
                <div className="text-[10px] uppercase tracking-wider text-ink-muted">
                  {type || "Allotted Room"}
                </div>
                <div className="text-lg font-bold text-ink-primary tabular-nums">
                  Room {room}
                </div>
              </div>
            </div>
          );
        })()}

      {/* Animated 4-Tab Switcher */}
      <div className="inline-flex flex-wrap rounded-xl border border-hairline bg-surface-1 p-1 gap-1">
        {tabs.map((t) => {
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`relative rounded-lg px-3.5 py-2 text-xs font-medium transition-colors ${
                active ? "text-canvas font-semibold" : "text-ink-secondary hover:text-ink-primary"
              }`}
            >
              {active && (
                <motion.span
                  layoutId="exam-tab-pill"
                  transition={{ type: "spring", stiffness: 420, damping: 34 }}
                  className="absolute inset-0 rounded-lg bg-emerald"
                />
              )}
              <span className="relative z-10">
                {t.label} <span className="ml-1 font-mono opacity-80">({t.count})</span>
              </span>
            </button>
          );
        })}
      </div>

      {/* Data Table */}
      <div className="rounded-xl border border-hairline bg-surface-1 overflow-hidden">
        {rows.length === 0 ? (
          <div className="p-8 text-center text-xs text-ink-muted">
            No records found for this exam section tab.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-hairline bg-surface-2 text-ink-muted font-mono uppercase text-[10px]">
                  {columns.map((col) => (
                    <th key={col} className="px-4 py-3 font-medium whitespace-nowrap">
                      {col}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline">
                {rows.map((row, rIdx) => (
                  <tr key={rIdx} className="hover:bg-surface-2/60 transition-colors">
                    {columns.map((col) => (
                      <td
                        key={col}
                        className="px-4 py-3 font-mono text-ink-primary tabular-nums"
                      >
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
