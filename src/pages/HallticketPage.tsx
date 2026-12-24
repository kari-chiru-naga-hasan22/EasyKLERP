import React from "react";
import { Printer, Ticket } from "lucide-react";
import type { HallticketResponse } from "@/lib/types";

interface HallticketPageProps {
  data: HallticketResponse | null;
  loading: boolean;
  regularity: string;
  yearId: string;
  semId: string;
  onRegularityChange?: (reg: string) => void;
}

export const HallticketPage: React.FC<HallticketPageProps> = ({
  data,
  loading,
  regularity,
  yearId,
  semId,
  onRegularityChange,
}) => {
  const exams = data?.exams || [];
  // A column can be missing in the first row, so all rows are looked at
  const columns = Array.from(new Set(exams.flatMap((row) => Object.keys(row)))).filter(
    (k) => !k.endsWith("_href")
  );
  const fileUrl = `/api/hallticket/file?${new URLSearchParams({
    year_id: yearId,
    sem_id: semId,
    regularity,
  })}`;

  return (
    <div className="space-y-6">
      <div className="no-print flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-4 border-b border-hairline">
        <div>
          <div className="font-mono text-[10px] uppercase tracking-widest text-ink-muted">
            Examination Permit
          </div>
          <h1 className="mt-1 font-display text-2xl lg:text-3xl font-bold tracking-tight text-ink-primary">
            Hallticket
          </h1>
        </div>

        <div className="flex items-center gap-2.5">
          <select
            value={regularity}
            onChange={(e) => onRegularityChange?.(e.target.value)}
            aria-label="Exam type"
            className="rounded-lg border border-hairline-strong bg-surface-1 px-3 py-2 text-xs text-ink-primary focus:border-emerald focus:outline-none"
          >
            <option value="Regular">Regular</option>
            <option value="Supplementary">Supplementary</option>
          </select>

          {data?.has_file && (
            <a
              href={fileUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 rounded-lg bg-emerald px-4 py-2 text-xs font-semibold text-canvas"
            >
              Open hall ticket PDF
            </a>
          )}
          {data?.published && exams.length > 0 && (
            <button
              onClick={() => window.print()}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald px-4 py-2 text-xs font-semibold text-canvas hover:opacity-90 transition-opacity"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>Print / Save PDF</span>
            </button>
          )}
        </div>
      </div>

      {loading && !data ? (
        <div className="rounded-xl border border-hairline bg-surface-1 p-8 text-xs font-mono text-ink-secondary">
          Checking hallticket publication status...
        </div>
      ) : !data?.published ? (
        <div className="rounded-xl border border-status-warn/35 bg-status-warn/10 p-6 flex items-center gap-3 text-xs text-status-warn">
          <Ticket className="h-5 w-5 shrink-0" />
          <div>
            <div className="font-semibold">Not Yet Published</div>
            <div className="mt-0.5 text-ink-secondary">
              {data?.message || "Hallticket has not been published for the selected term yet."}
            </div>
          </div>
        </div>
      ) : (
        <div className="print-card rounded-xl border border-hairline bg-surface-1 p-6 lg:p-8 space-y-6">
          <div className="border-b border-hairline pb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="font-mono text-[11px] uppercase tracking-widest text-brass">
                KL University — Official Examination Hallticket
              </div>
              <div className="mt-1 font-serif text-2xl text-ink-primary">{data.student_info}</div>
            </div>
            <span className="self-start sm:self-auto rounded-md border border-status-safe/40 bg-status-safe/15 px-3 py-1 text-xs font-mono font-semibold text-status-safe">
              {regularity.toUpperCase()}
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-hairline text-ink-muted font-mono uppercase text-[10px]">
                  {columns.map((h) => (
                    <th key={h} className="px-3 py-2.5 font-medium whitespace-nowrap">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline font-mono tabular-nums">
                {exams.map((row, idx) => (
                  <tr key={idx}>
                    {columns.map((h) => (
                      <td key={h} className="px-3 py-2.5 text-ink-primary">
                        {row[h]}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
