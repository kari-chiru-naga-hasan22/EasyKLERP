import React from "react";
import { MessageSquare, UserCheck } from "lucide-react";
import type { CounsellingResponse } from "@/lib/types";

interface CounsellingPageProps {
  data: CounsellingResponse | null;
  loading: boolean;
}

export const CounsellingPage: React.FC<CounsellingPageProps> = ({ data, loading }) => {
  if (loading && !data) {
    return <div className="text-sm text-[#9B968E]">Loading counselling diary...</div>;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-[#F3F1EC]">
          Student Counselling Diary
        </h1>
        <p className="mt-1 text-xs text-[#9B968E]">
          Faculty mentor details and chronological counselling remarks.
        </p>
      </div>

      {data?.counselor && (
        <div className="rounded-xl border border-[#262523] bg-[#141413] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="rounded-lg bg-[#D97736]/15 border border-[#D97736]/35 p-2.5 text-[#D97736]">
              <UserCheck className="h-5 w-5" />
            </div>
            <div>
              <div className="font-display text-base font-semibold text-[#F3F1EC]">
                {data.counselor.name}
              </div>
              <div className="text-xs text-[#9B968E]">{data.counselor.department}</div>
            </div>
          </div>
          <div className="text-xs font-mono text-[#9B968E] space-y-0.5 sm:text-right">
            <div>{data.counselor.cabin}</div>
            <div className="text-[#D97736]">{data.counselor.email}</div>
          </div>
        </div>
      )}

      <div className="space-y-3">
        {(data?.entries || []).length === 0 ? (
          <div className="rounded-xl border border-[#262523] bg-[#141413] p-8 text-center text-xs text-[#9B968E]">
            No counselling diary entries recorded.
          </div>
        ) : (
          data!.entries.map((entry, idx) => (
            <div
              key={idx}
              className="rounded-xl border border-[#262523] bg-[#141413] p-5 space-y-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <MessageSquare className="h-4 w-4 text-[#D97736]" />
                  <span className="font-display text-sm font-semibold text-[#F3F1EC]">
                    {entry.Category || entry.Topic || `Counselling Entry #${idx + 1}`}
                  </span>
                </div>
                <div className="flex items-center gap-2 text-xs font-mono text-[#9B968E]">
                  {entry.Term && <span>{entry.Term}</span>}
                  {entry.Date && <span className="text-[#D97736]">{entry.Date}</span>}
                </div>
              </div>
              <p className="text-xs leading-relaxed text-[#9B968E]">
                {entry.Remarks || Object.values(entry).join(" · ")}
              </p>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
