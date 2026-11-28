import React, { useState } from "react";
import { Printer, Ticket } from "lucide-react";
import type { HallticketResponse } from "@/lib/types";

interface HallticketPageProps {
  data: HallticketResponse | null;
  loading: boolean;
  onRegularityChange?: (reg: string) => void;
}

export const HallticketPage: React.FC<HallticketPageProps> = ({
  data,
  loading,
  onRegularityChange,
}) => {
  const [regularity, setRegularity] = useState("Regular");

  const handleRegChange = (val: string) => {
    setRegularity(val);
    onRegularityChange?.(val);
  };

  return (
    <div className="space-y-6">
      <div className="no-print flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#F3F1EC]">
            Hallticket
          </h1>
          <p className="mt-1 text-xs text-[#9B968E]">
            Preview eligibility and print your end-semester examination hallticket.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <select
            value={regularity}
            onChange={(e) => handleRegChange(e.target.value)}
            className="rounded-lg border border-[#262523] bg-[#141413] px-3 py-2 text-xs text-[#F3F1EC] focus:border-[#D97736] focus:outline-none"
          >
            <option value="Regular">Regular</option>
            <option value="Supplementary">Supplementary</option>
          </select>

          {data?.published && (
            <button
              onClick={() => window.print()}
              className="inline-flex items-center gap-2 rounded-lg bg-[#D97736] px-4 py-2 text-xs font-semibold text-[#0C0C0B] hover:bg-[#E68748]"
            >
              <Printer className="h-3.5 w-3.5" />
              Print / Save PDF
            </button>
          )}
        </div>
      </div>

      {loading && !data ? (
        <div className="text-sm text-[#9B968E]">Checking hallticket publication status...</div>
      ) : !data?.published ? (
        <div className="rounded-xl border border-[#D99B26]/35 bg-[#D99B26]/10 p-6 flex items-center gap-3 text-xs text-[#EAB64D]">
          <Ticket className="h-5 w-5 shrink-0" />
          <div>
            <div className="font-semibold">Not Yet Published</div>
            <div className="mt-0.5 text-[#9B968E]">
              {data?.message || "Hallticket has not been published for the selected term yet."}
            </div>
          </div>
        </div>
      ) : (
        <div className="print-card rounded-xl border border-[#262523] bg-[#141413] p-6 space-y-5">
          <div className="border-b border-[#262523] pb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <div className="font-mono text-xs text-[#D97736]">KL UNIVERSITY — EXAMINATION HALLTICKET</div>
              <div className="mt-1 font-display text-lg font-bold">{data.student_info}</div>
            </div>
            <span className="rounded-md border border-[#2F9E66]/40 bg-[#2F9E66]/15 px-2.5 py-1 text-xs font-mono text-[#4CC38A]">
              {regularity.toUpperCase()}
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#262523] text-[#9B968E]">
                  {data.exams.length > 0 &&
                    Object.keys(data.exams[0])
                      .filter((k) => !k.endsWith("_href"))
                      .map((h) => (
                        <th key={h} className="px-3 py-2.5 font-medium">
                          {h}
                        </th>
                      ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#262523] font-mono tabular-nums">
                {data.exams.map((row, idx) => (
                  <tr key={idx}>
                    {Object.keys(data.exams[0])
                      .filter((k) => !k.endsWith("_href"))
                      .map((h) => (
                        <td key={h} className="px-3 py-2.5">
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
