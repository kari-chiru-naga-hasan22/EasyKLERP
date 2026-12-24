import React, { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { User } from "lucide-react";
import { usePrivacy } from "@/context/PrivacyContext";
import type { ProfileResponse } from "@/lib/types";

interface ProfilePageProps {
  profile: ProfileResponse | null;
  loading: boolean;
}

export const ProfilePage: React.FC<ProfilePageProps> = ({ profile, loading }) => {
  const { privacyBlur } = usePrivacy();
  const [activeTab, setActiveTab] = useState<string>("");
  const [pageByTable, setPageByTable] = useState<Record<string, number>>({});
  const [viewAllByTable, setViewAllByTable] = useState<Record<string, boolean>>({});
  const [imgError, setImgError] = useState(false);
  const ROWS_PER_PAGE = 20;

  useEffect(() => {
    if (profile && profile.tab_order.length > 0 && !activeTab) {
      setActiveTab(profile.tab_order[0]);
    }
  }, [profile, activeTab]);

  useEffect(() => {
    setImgError(false);
  }, [profile?.summary?.photo_url, profile?.summary?.university_id]);

  if (loading && !profile) {
    return (
      <div className="rounded-xl border border-hairline bg-surface-1 p-8 text-xs font-mono text-ink-secondary">
        Loading full multi-tab student profile...
      </div>
    );
  }
  if (!profile) {
    return (
      <div className="rounded-xl border border-hairline bg-surface-1 p-8 text-xs text-ink-muted">
        Profile data unavailable.
      </div>
    );
  }

  const s = profile.summary;
  const currentSection = profile.tabs[activeTab];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 pb-4 border-b border-hairline">
        <div>
          <div className="font-mono text-[10px] uppercase tracking-widest text-ink-muted">
            Official Biodata Dossier
          </div>
          <h1 className="mt-1 font-display text-2xl lg:text-3xl font-bold tracking-tight text-ink-primary">
            Student Profile
          </h1>
        </div>
        <span className="font-mono text-xs text-ink-secondary tabular-nums">
          {profile.tab_order.length} KLERP Profile Tabs
        </span>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Sticky Left Biodata Dossier Card */}
        <aside className="xl:col-span-4 xl:sticky xl:top-[76px] rounded-xl border border-hairline bg-surface-1 p-6">
          <div className="flex flex-col items-center text-center border-b border-hairline pb-5">
            <div className={`flex h-20 w-20 items-center justify-center rounded-full border-2 border-emerald/60 bg-canvas overflow-hidden ${privacyBlur ? "privacy-blur" : ""}`}>
              {s.photo_url && !imgError ? (
                <img
                  key={`${s.university_id}-${s.photo_url}`}
                  src={s.photo_url}
                  alt={s.name}
                  onError={() => setImgError(true)}
                  className="h-full w-full object-cover"
                />
              ) : (
                <User className="h-9 w-9 text-emerald" />
              )}
            </div>
            <h2 className="mt-3 font-display text-lg font-bold text-ink-primary">{s.name}</h2>
            <div className={`mt-0.5 font-mono text-xs text-brass tabular-nums ${privacyBlur ? "privacy-blur" : ""}`}>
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
                <dt className="text-ink-secondary">{label}</dt>
                <dd
                  className={`font-mono text-ink-primary text-right truncate tabular-nums ${
                    privacyBlur && ["E-mail", "Date Of Birth"].includes(label) ? "privacy-blur" : ""
                  }`}
                >
                  {value || "—"}
                </dd>
              </div>
            ))}
          </dl>
        </aside>

        {/* Right 13-Tab Section Viewer */}
        <section className="xl:col-span-8 rounded-xl border border-hairline bg-surface-1 overflow-hidden">
          <div className="flex flex-wrap gap-1 border-b border-hairline bg-surface-2/60 p-2.5">
            {profile.tab_order.map((tabName) => {
              const active = activeTab === tabName;
              return (
                <button
                  key={tabName}
                  onClick={() => setActiveTab(tabName)}
                  className={`relative rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                    active ? "text-canvas font-semibold" : "text-ink-secondary hover:text-ink-primary"
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="profile-tab-pill"
                      transition={{ type: "spring", stiffness: 420, damping: 34 }}
                      className="absolute inset-0 rounded-lg bg-emerald"
                    />
                  )}
                  <span className="relative z-10">{tabName}</span>
                </button>
              );
            })}
          </div>

          <div className="p-5 space-y-5">
            <div className="flex items-center justify-between border-b border-hairline pb-3">
              <h3 className="font-display text-base font-semibold text-ink-primary">
                {activeTab}
              </h3>
              {currentSection?.tables && currentSection.tables[0]?.rows && (
                <span className="text-xs font-mono text-brass tabular-nums">
                  {currentSection.tables[0].rows.length}{" "}
                  {currentSection.tables[0].rows.length === 1 ? "Record" : "Records"}
                </span>
              )}
            </div>

            {currentSection && Object.keys(currentSection.fields).length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {Object.entries(currentSection.fields).map(([k, v]) => (
                  <div
                    key={k}
                    className="rounded-lg border border-hairline bg-canvas px-3.5 py-2.5"
                  >
                    <div className="font-mono text-[10px] uppercase tracking-wider text-ink-muted">
                      {k}
                    </div>
                    <div
                      className={`mt-0.5 text-xs font-medium text-ink-primary ${
                        privacyBlur &&
                        /phone|mobile|email|address|aadhar|aadhaar|pan|pin|father|mother|parent|dob|birth/i.test(
                          k
                        )
                          ? "privacy-blur"
                          : ""
                      }`}
                    >
                      {v || "—"}
                    </div>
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
                  <div className="overflow-x-auto rounded-lg border border-hairline">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-hairline bg-surface-2 text-ink-muted font-mono uppercase text-[10px]">
                          {visibleHeaders.map((h) => (
                            <th key={h} className="px-3.5 py-2.5 font-medium whitespace-nowrap">
                              {h}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-hairline">
                        {displayedRows.map((r, rIdx) => (
                          <tr key={rIdx} className="hover:bg-surface-2/60">
                            {visibleHeaders.map((h) => (
                              <td
                                key={h}
                                className="px-3.5 py-2.5 font-mono text-ink-primary tabular-nums"
                              >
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
                      <div className="text-ink-secondary font-mono text-[11px] tabular-nums">
                        {isViewAll ? (
                          <span>Showing all {totalRows} records</span>
                        ) : (
                          <span>
                            Showing {startIdx + 1}–{endIdx} of {totalRows} records (Page{" "}
                            {currentPage} of {totalPages})
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={() =>
                            setViewAllByTable((prev) => ({ ...prev, [tableKey]: !isViewAll }))
                          }
                          className="rounded-lg border border-hairline bg-surface-2 px-2.5 py-1 text-xs font-medium text-ink-primary hover:border-emerald/60 transition-colors"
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
                              className="rounded-lg border border-hairline bg-canvas px-2.5 py-1 text-xs text-ink-secondary hover:text-ink-primary disabled:opacity-40 disabled:pointer-events-none"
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
                                    ? "bg-emerald text-canvas font-semibold"
                                    : "border border-hairline bg-canvas text-ink-secondary hover:text-ink-primary"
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
                              className="rounded-lg border border-hairline bg-canvas px-2.5 py-1 text-xs text-ink-secondary hover:text-ink-primary disabled:opacity-40 disabled:pointer-events-none"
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
              <div className="rounded-xl border border-hairline bg-canvas p-10 text-center">
                <div className="text-xs text-ink-muted">
                  {currentSection?.load_failed
                    ? "The ERP did not send this section. Refresh to try again."
                    : `The ERP has no ${activeTab} records for you.`}
                </div>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
