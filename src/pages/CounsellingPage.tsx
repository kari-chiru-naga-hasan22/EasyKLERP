import React from "react";
import { MessageSquare, UserCheck } from "lucide-react";
import type { CounsellingResponse } from "@/lib/types";

interface CounsellingPageProps {
  data: CounsellingResponse | null;
  loading: boolean;
}

export const CounsellingPage: React.FC<CounsellingPageProps> = ({ data, loading }) => {
  if (loading && !data) {
    return (
      <div className="rounded-xl border border-hairline bg-surface-1 p-8 text-xs tabular-nums text-ink-secondary">
        Loading counselling diary...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 pb-4 border-b border-hairline">
        <div>
          <h1 className="text-2xl font-semibold text-ink-primary md:text-3xl">Counselling</h1>
        </div>
        <span className="tabular-nums text-xs text-ink-secondary">
          {data?.entries?.length || 0} Recorded Sessions
        </span>
      </div>

      {data?.counselor && (
        <div className="rounded-xl border border-hairline bg-surface-1 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="rounded-lg bg-accent/15 border border-accent/35 p-2.5 text-accent">
              <UserCheck className="h-5 w-5" />
            </div>
            <div>
              <div className="tabular-nums text-xs text-ink-muted">
                Faculty Counselor
              </div>
              <div className="text-base font-semibold text-ink-primary">
                {data.counselor.name}
              </div>
              <div className="text-xs text-ink-secondary">{data.counselor.department}</div>
            </div>
          </div>
          <div className="text-xs tabular-nums text-ink-secondary space-y-0.5 sm:text-right">
            <div>{data.counselor.cabin}</div>
            <div className="text-status-warn">{data.counselor.email}</div>
          </div>
        </div>
      )}

      {(data?.entries || []).length === 0 ? (
        <div className="rounded-xl border border-hairline bg-surface-1 p-8 text-center text-xs text-ink-muted">
          No counselling diary entries recorded.
        </div>
      ) : (
        <div className="relative pl-5 border-l border-hairline-strong space-y-4">
          {data!.entries.map((entry, idx) => (
            <div
              key={idx}
              className="relative rounded-xl border border-hairline bg-surface-1 p-5 space-y-2"
            >
              <span className="absolute -left-[25px] top-6 h-2.5 w-2.5 rounded-full border-2 border-canvas bg-accent" />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <MessageSquare className="h-4 w-4 text-accent" />
                  <span className="text-sm font-semibold text-ink-primary">
                    {entry.Category || entry.Topic || `Counselling Entry #${idx + 1}`}
                  </span>
                </div>
                <div className="flex items-center gap-2 text-xs tabular-nums text-ink-secondary">
                  {entry.Term && <span>{entry.Term}</span>}
                  {entry.Date && <span className="text-status-warn">{entry.Date}</span>}
                </div>
              </div>
              <p className="text-xs leading-relaxed text-ink-secondary">
                {entry.Remarks || Object.values(entry).join(", ")}
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
