import React, { useEffect, useState } from "react";
import { User } from "lucide-react";
import type { ProfileResponse } from "@/lib/types";

interface ProfilePageProps {
  profile: ProfileResponse | null;
  loading: boolean;
}

export const ProfilePage: React.FC<ProfilePageProps> = ({ profile, loading }) => {
  const [activeTab, setActiveTab] = useState<string>("");
  const [pageByTable, setPageByTable] = useState<Record<string, number>>({});
  const [viewAllByTable, setViewAllByTable] = useState<Record<string, boolean>>({});
  const ROWS_PER_PAGE = 20;

  useEffect(() => {
    if (profile && profile.tab_order.length > 0 && !activeTab) {
      setActiveTab(profile.tab_order[0]);
    }
  }, [profile, activeTab]);

  if (loading && !profile) {
    return <div className="text-sm text-[#9B968E]">Loading full multi-tab student profile...</div>;
  }
  if (!profile) {
    return <div className="text-sm text-[#9B968E]">Profile data unavailable.</div>;
  }

  const s = profile.summary;
  const currentSection = profile.tabs[activeTab];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-[#F3F1EC]">
          Student Profile
        </h1>
        <p className="mt-1 text-xs text-[#9B968E]">
          Complete biodata across all {profile.tab_order.length} KLERP profile tabs.
        </p>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left Biodata Summary Card */}
        <aside className="xl:col-span-4 rounded-xl border border-[#262523] bg-[#141413] p-6">
          <div className="flex flex-col items-center text-center border-b border-[#262523] pb-5">
            <div className="flex h-20 w-20 items-center justify-center rounded-full border-2 border-[#D97736]/60 bg-[#0C0C0B] overflow-hidden">
              {s.photo_url ? (
                <img src={s.photo_url} alt={s.name} className="h-full w-full object-cover" />
              ) : (
                <User className="h-9 w-9 text-[#D97736]" />
              )}
            </div>
            <h2 className="mt-3 font-display text-lg font-bold text-[#F3F1EC]">{s.name}</h2>
            <div className="mt-0.5 font-mono text-xs text-[#D97736]">
              University ID: {s.university_id}
            </div>
          </div>

          <dl className="mt-5 space-y-2.5 text-xs">
            {[
              ["Admission Date", s.admission_date],
              ["Date Of Birth", s.dob],
              ["Blood Group", s.blood_group],
              ["E-mail", s.email],
              ["Height", s.height],
              ["Weight", s.weight],
              ["Regulation", s.regulation],
              ["Program", s.program],
            ].map(([label, value]) => (
              <div key={label} className="flex items-center justify-between gap-3">
                <dt className="text-[#9B968E]">{label}</dt>
                <dd className="font-mono text-[#F3F1EC] text-right truncate">{value || "—"}</dd>
              </div>
            ))}
          </dl>
        </aside>

        {/* Right 13-Tab Section Viewer */}
        <section className="xl:col-span-8 rounded-xl border border-[#262523] bg-[#141413] overflow-hidden">
          <div className="flex flex-wrap gap-1.5 border-b border-[#262523] bg-[#0C0C0B] p-3">
            {profile.tab_order.map((tabName) => (
              <button
                key={tabName}
                onClick={() => setActiveTab(tabName)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                  activeTab === tabName
                    ? "bg-[#D97736] text-[#0C0C0B] font-semibold"
                    : "text-[#9B968E] hover:bg-[#1C1B1A] hover:text-[#F3F1EC]"
                }`}
              >
                {tabName}
              </button>
            ))}
          </div>

          <div className="p-5 space-y-5">
            <div className="flex items-center justify-between border-b border-[#262523] pb-3">
              <h3 className="font-display text-base font-semibold text-[#F3F1EC]">{activeTab}</h3>
              {currentSection?.tables && currentSection.tables[0]?.rows && (
                <span className="text-xs font-mono text-[#D97736]">
                  {currentSection.tables[0].rows.length} {currentSection.tables[0].rows.length === 1 ? "Record" : "Records"}
                </span>
              )}
            </div>

            {currentSection && Object.keys(currentSection.fields).length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {Object.entries(currentSection.fields).map(([k, v]) => (
                  <div
                    key={k}
                    className="rounded-lg border border-[#262523] bg-[#0C0C0B] px-3.5 py-2.5"
                  >
                    <div className="text-[11px] text-[#9B968E]">{k}</div>
                    <div className="mt-0.5 text-xs font-medium text-[#F3F1EC]">{v || "—"}</div>
                  </div>
                ))}
              </div>
            )}

            {currentSection?.tables.map((tbl, idx) => {
              const visibleHeaders = tbl.headers.filter((h) => h && h.trim() !== "");
              const tableKey = `${activeTab}-${idx}`;
              const currentPage = pageByTable[tableKey] || 1;
              const isViewAll = !!viewAllByTable[tableKey];
              const totalRows = tbl.rows.length;
              const totalPages = Math.ceil(totalRows / ROWS_PER_PAGE);

              const startIdx = (currentPage - 1) * ROWS_PER_PAGE;
              const endIdx = Math.min(startIdx + ROWS_PER_PAGE, totalRows);
              const displayedRows = isViewAll ? tbl.rows : tbl.rows.slice(startIdx, endIdx);

              return (
                <div key={idx} className="space-y-3">
                  <div className="overflow-x-auto rounded-lg border border-[#262523]">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-[#262523] bg-[#0C0C0B] text-[#9B968E]">
                          {visibleHeaders.map((h) => (
                            <th key={h} className="px-3.5 py-2.5 font-medium whitespace-nowrap">
                              {h}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#262523]">
                        {displayedRows.map((r, rIdx) => (
                          <tr key={rIdx} className="hover:bg-[#1C1B1A]">
                            {visibleHeaders.map((h) => (
                              <td key={h} className="px-3.5 py-2.5 font-mono text-[#F3F1EC]">
                                {r[h] || "—"}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {totalRows > ROWS_PER_PAGE && (
                    <div className="flex flex-wrap items-center justify-between gap-3 px-1 py-1 text-xs">
                      <div className="text-[#9B968E] font-mono text-[11px]">
                        {isViewAll ? (
                          <span>Showing all {totalRows} records</span>
                        ) : (
                          <span>
                            Showing {startIdx + 1}–{endIdx} of {totalRows} records (Page {currentPage} of {totalPages})
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={() =>
                            setViewAllByTable((prev) => ({ ...prev, [tableKey]: !isViewAll }))
                          }
                          className="rounded-lg border border-[#262523] bg-[#1C1B1A] px-2.5 py-1 text-xs font-medium text-[#F3F1EC] hover:border-[#D97736]/60 transition-colors"
                        >
                          {isViewAll ? "Paginate (20/page)" : `View All (${totalRows})`}
                        </button>

                        {!isViewAll && (
                          <div className="flex items-center gap-1">
                            <button
                              disabled={currentPage <= 1}
                              onClick={() =>
                                setPageByTable((prev) => ({
                                  ...prev,
                                  [tableKey]: Math.max(1, currentPage - 1),
                                }))
                              }
                              className="rounded-lg border border-[#262523] bg-[#0C0C0B] px-2.5 py-1 text-xs text-[#9B968E] hover:text-[#F3F1EC] disabled:opacity-40 disabled:pointer-events-none"
                            >
                              Prev
                            </button>
                            {Array.from({ length: totalPages }, (_, i) => i + 1).map((pNum) => (
                              <button
                                key={pNum}
                                onClick={() =>
                                  setPageByTable((prev) => ({ ...prev, [tableKey]: pNum }))
                                }
                                className={`h-7 w-7 rounded-lg text-xs font-mono transition-colors ${
                                  currentPage === pNum
                                    ? "bg-[#D97736] text-[#0C0C0B] font-semibold"
                                    : "border border-[#262523] bg-[#0C0C0B] text-[#9B968E] hover:text-[#F3F1EC]"
                                }`}
                              >
                                {pNum}
                              </button>
                            ))}
                            <button
                              disabled={currentPage >= totalPages}
                              onClick={() =>
                                setPageByTable((prev) => ({
                                  ...prev,
                                  [tableKey]: Math.min(totalPages, currentPage + 1),
                                }))
                              }
                              className="rounded-lg border border-[#262523] bg-[#0C0C0B] px-2.5 py-1 text-xs text-[#9B968E] hover:text-[#F3F1EC] disabled:opacity-40 disabled:pointer-events-none"
                            >
                              Next
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}

            {(!currentSection ||
              (Object.keys(currentSection.fields || {}).length === 0 &&
                (!currentSection.tables ||
                  currentSection.tables.length === 0 ||
                  currentSection.tables.every((t) => t.rows.length === 0)))) && (
              <div className="rounded-xl border border-[#262523] bg-[#0C0C0B] p-10 text-center">
                <div className="text-xs text-[#9B968E]">No records recorded for {activeTab} in official KLERP.</div>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
