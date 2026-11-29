import React, { useState, useEffect, useMemo } from "react";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Filter, Search, Award } from "lucide-react";
import type { CgpaResponse, ConsolidateMarks } from "@/lib/types";
import { api } from "@/lib/api";

interface CgpaPageProps {
  cgpa: CgpaResponse | null;
  loading: boolean;
  isDemo?: boolean;
}

const CGPA_MARKS_STORAGE_KEY = "easyklerp:cgpa_marks:v2";

export const CgpaPage: React.FC<CgpaPageProps> = ({ cgpa, loading, isDemo = false }) => {
  const [nextCredits, setNextCredits] = useState<number>(21);
  const [expectedSgpa, setExpectedSgpa] = useState<number>(9.2);

  // Filter & Search states
  const [selectedTerm, setSelectedTerm] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState<string>("");

  // Persistent marks cache & progressive hydration status
  const [marksCache, setMarksCache] = useState<Record<string, ConsolidateMarks>>(() => {
    try {
      const stored = localStorage.getItem(CGPA_MARKS_STORAGE_KEY);
      return stored ? JSON.parse(stored) : {};
    } catch {
      return {};
    }
  });
  const [hydratingTerms, setHydratingTerms] = useState<Set<string>>(new Set());

  // Distinct terms from course grades list
  const availableTerms = useMemo(() => {
    if (!cgpa?.courses) return [];
    const terms = new Set<string>();
    cgpa.courses.forEach((c) => {
      if (c.term) terms.add(c.term);
    });
    return Array.from(terms);
  }, [cgpa?.courses]);

  // Progressive Hydration: Fetch internal/external marks per semester in background
  useEffect(() => {
    if (!cgpa?.courses || cgpa.courses.length === 0) return;

    // Group courses by term
    const termGroups: Record<string, typeof cgpa.courses> = {};
    cgpa.courses.forEach((c) => {
      const t = c.term || "Semester";
      if (!termGroups[t]) termGroups[t] = [];
      termGroups[t].push(c);
    });

    Object.entries(termGroups).forEach(([termName, coursesInTerm]) => {
      // Find courses that don't have marks cached yet
      const missing = coursesInTerm.filter(
        (c) =>
          !marksCache[c.course_code] &&
          (c.internal_marks === undefined || c.internal_marks === null) &&
          (c.detail_url || isDemo)
      );

      if (missing.length === 0 || hydratingTerms.has(termName)) return;

      setHydratingTerms((prev) => new Set(prev).add(termName));

      const itemsToFetch = missing.map((c) => ({
        course_code: c.course_code,
        detail_url: c.detail_url,
        term: c.term,
      }));

      api
        .cgpaMarks(itemsToFetch, isDemo)
        .then((res) => {
          if (res?.marks && Object.keys(res.marks).length > 0) {
            setMarksCache((prev) => {
              const updated = { ...prev, ...res.marks };
              try {
                localStorage.setItem(CGPA_MARKS_STORAGE_KEY, JSON.stringify(updated));
              } catch {}
              return updated;
            });
          }
        })
        .catch(() => {})
        .finally(() => {
          setHydratingTerms((prev) => {
            const next = new Set(prev);
            next.delete(termName);
            return next;
          });
        });
    });
  }, [cgpa?.courses, isDemo]);

  if (loading && !cgpa) {
    return (
      <div className="rounded-xl border border-hairline bg-surface-1 p-8 text-xs font-mono text-ink-secondary">
        Loading CGPA &amp; semester history...
      </div>
    );
  }
  if (!cgpa) {
    return (
      <div className="rounded-xl border border-hairline bg-surface-1 p-8 text-xs text-ink-muted">
        CGPA data unavailable.
      </div>
    );
  }

  const projectedCgpa =
    cgpa.total_credits + nextCredits > 0
      ? (cgpa.overall_cgpa * cgpa.total_credits + expectedSgpa * nextCredits) /
        (cgpa.total_credits + nextCredits)
      : expectedSgpa;
  const delta = projectedCgpa - cgpa.overall_cgpa;

  // Filtered courses based on selected term & search
  const filteredCourses = (cgpa.courses || []).filter((c) => {
    if (selectedTerm !== "ALL" && c.term !== selectedTerm) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      const code = (c.course_code || "").toLowerCase();
      const name = (c.course_name || "").toLowerCase();
      const grade = (c.grade || "").toLowerCase();
      return code.includes(q) || name.includes(q) || grade.includes(q);
    }
    return true;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 pb-4 border-b border-hairline">
        <div>
          <div className="font-mono text-[10px] uppercase tracking-widest text-ink-muted">
            Academic Trajectory
          </div>
          <h1 className="mt-1 font-display text-2xl lg:text-3xl font-bold tracking-tight text-ink-primary">
            My CGPA &amp; What-If Simulator
          </h1>
        </div>
        <div className="font-mono text-sm text-brass tabular-nums">
          Overall: <strong>{cgpa.overall_cgpa.toFixed(2)}</strong> ({cgpa.total_credits} cr)
        </div>
      </div>

      {/* Chart + Simulator Split */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <section className="xl:col-span-8 rounded-xl border border-hairline bg-surface-1 p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display text-base font-semibold text-ink-primary">
              SGPA vs Cumulative CGPA Trend
            </h2>
            <span className="font-mono text-[11px] text-ink-muted">
              {cgpa.trend.length} Semesters
            </span>
          </div>

          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={cgpa.trend} margin={{ top: 10, right: 20, left: 0, bottom: 5 }}>
                <defs>
                  <linearGradient id="cgpaAreaGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="rgb(var(--accent-primary))" stopOpacity={0.22} />
                    <stop offset="95%" stopColor="rgb(var(--accent-primary))" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="var(--border-hairline)" strokeDasharray="3 3" />
                <XAxis
                  dataKey="term"
                  stroke="rgb(var(--text-secondary))"
                  fontSize={11}
                  tickLine={false}
                />
                <YAxis
                  domain={[6, 10]}
                  stroke="rgb(var(--text-secondary))"
                  fontSize={11}
                  tickLine={false}
                />
                <Tooltip
                  cursor={{ stroke: "var(--border-strong)", strokeDasharray: "3 3" }}
                  contentStyle={{
                    backgroundColor: "rgb(var(--bg-surface-1))",
                    borderColor: "var(--border-strong)",
                    borderRadius: "8px",
                    color: "rgb(var(--text-primary))",
                    fontSize: "12px",
                    fontFamily: '"JetBrains Mono", monospace',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: "12px" }} />
                <Area
                  type="monotone"
                  dataKey="cgpa"
                  name="Cumulative CGPA"
                  stroke="rgb(var(--accent-primary))"
                  fill="url(#cgpaAreaGrad)"
                  strokeWidth={2.5}
                  dot={{ r: 4, fill: "rgb(var(--accent-primary))" }}
                />
                <Line
                  type="monotone"
                  dataKey="sgpa"
                  name="Semester SGPA"
                  stroke="rgb(var(--accent-brass))"
                  strokeWidth={2.5}
                  dot={{ r: 4, fill: "rgb(var(--accent-brass))" }}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* Interactive What-If Simulator */}
        <section className="xl:col-span-4 rounded-xl border border-hairline bg-surface-1 p-5 flex flex-col justify-between">
          <div>
            <h2 className="font-display text-base font-semibold text-ink-primary">
              What-If CGPA Simulator
            </h2>
            <p className="mt-1 text-xs text-ink-secondary">
              Estimate your updated CGPA after this semester&apos;s results.
            </p>

            <div className="mt-5 space-y-4">
              <div>
                <div className="flex justify-between text-xs mb-1.5">
                  <span className="text-ink-secondary">Current Semester Credits</span>
                  <span className="font-mono font-semibold text-ink-primary tabular-nums">
                    {nextCredits}
                  </span>
                </div>
                <input
                  type="range"
                  min={12}
                  max={28}
                  step={1}
                  value={nextCredits}
                  onChange={(e) => setNextCredits(Number(e.target.value))}
                  className="w-full accent-emerald"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs mb-1.5">
                  <span className="text-ink-secondary">Expected SGPA</span>
                  <span className="font-mono font-semibold text-brass tabular-nums">
                    {expectedSgpa.toFixed(2)}
                  </span>
                </div>
                <input
                  type="range"
                  min={5}
                  max={10}
                  step={0.05}
                  value={expectedSgpa}
                  onChange={(e) => setExpectedSgpa(Number(e.target.value))}
                  className="w-full accent-brass"
                />
              </div>
            </div>
          </div>

          <div className="mt-6 rounded-xl border border-emerald/40 bg-emerald/10 p-4">
            <div className="font-mono text-[10px] uppercase tracking-wider text-ink-secondary">
              Projected Cumulative CGPA
            </div>
            <div className="mt-1 flex items-baseline justify-between gap-2">
              <span className="font-mono text-3xl font-bold text-emerald tabular-nums">
                {projectedCgpa.toFixed(2)}
              </span>
              <span
                className={`rounded px-2 py-0.5 font-mono text-xs font-semibold tabular-nums ${
                  delta >= 0
                    ? "bg-status-safe/15 text-status-safe"
                    : "bg-status-danger/15 text-status-danger"
                }`}
              >
                {delta >= 0 ? "+" : ""}
                {delta.toFixed(2)}
              </span>
            </div>
            <div className="mt-1.5 text-[11px] font-mono text-ink-muted tabular-nums">
              Across {cgpa.total_credits + nextCredits} total credits
            </div>
          </div>
        </section>
      </div>

      {/* Completed Course Grades Table with Internal & External Marks */}
      <div className="rounded-xl border border-hairline bg-surface-1 overflow-hidden space-y-0">
        <div className="border-b border-hairline bg-surface-2/80 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="font-display text-sm font-semibold text-ink-primary flex items-center gap-2">
              <Award className="h-4 w-4 text-emerald" />
              <span>Completed Course Grades &amp; Marks Breakdown</span>
            </div>
            <p className="text-[11px] text-ink-secondary mt-0.5">
              Comprehensive grade card with internal marks, external marks, theory/lab splits, and grade points.
            </p>
          </div>

          {/* Course Search */}
          <div className="relative w-full sm:w-64">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-ink-muted" />
            <input
              type="text"
              placeholder="Search code, course, grade..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full rounded-lg border border-hairline bg-surface-1 pl-8 pr-3 py-1.5 text-xs text-ink-primary placeholder:text-ink-muted focus:border-emerald/60 focus:outline-none"
            />
          </div>
        </div>

        {/* Quick Term Filter Pill Bar */}
        {availableTerms.length > 0 && (
          <div className="px-4 py-2.5 border-b border-hairline bg-surface-1 flex items-center gap-1.5 overflow-x-auto text-xs">
            <span className="text-[11px] font-mono uppercase tracking-wider text-ink-muted shrink-0 flex items-center gap-1 mr-1">
              <Filter className="h-3 w-3" />
              <span>Term:</span>
            </span>
            <button
              onClick={() => setSelectedTerm("ALL")}
              className={`rounded-lg px-2.5 py-1 font-mono text-xs font-medium border transition-colors shrink-0 ${
                selectedTerm === "ALL"
                  ? "bg-emerald text-canvas border-emerald font-bold"
                  : "bg-surface-2 text-ink-secondary border-hairline hover:text-ink-primary"
              }`}
            >
              All Terms ({cgpa.courses.length})
            </button>
            {availableTerms.map((t) => {
              const count = cgpa.courses.filter((c) => c.term === t).length;
              const isSelected = selectedTerm === t;
              const isHydrating = hydratingTerms.has(t);
              return (
                <button
                  key={t}
                  onClick={() => setSelectedTerm(t)}
                  className={`rounded-lg px-2.5 py-1 font-mono text-xs font-medium border transition-colors shrink-0 flex items-center gap-1.5 ${
                    isSelected
                      ? "bg-emerald text-canvas border-emerald font-bold"
                      : "bg-surface-2 text-ink-secondary border-hairline hover:text-ink-primary"
                  }`}
                >
                  <span>{t}</span>
                  <span className={`text-[10px] ${isSelected ? "text-canvas/80" : "text-ink-muted"}`}>
                    ({count})
                  </span>
                  {isHydrating && (
                    <span className="h-1.5 w-1.5 rounded-full bg-brass animate-pulse" title="Hydrating marks..." />
                  )}
                </button>
              );
            })}
          </div>
        )}

        {/* Course Grades Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-hairline bg-surface-2/40 text-ink-muted font-mono uppercase text-[10px]">
                <th className="px-4 py-3 font-medium whitespace-nowrap">Code</th>
                <th className="px-4 py-3 font-medium whitespace-nowrap min-w-[200px]">Course Name</th>
                <th className="px-4 py-3 font-medium whitespace-nowrap text-right">Internal</th>
                <th className="px-4 py-3 font-medium whitespace-nowrap text-right">External</th>
                <th className="px-4 py-3 font-medium whitespace-nowrap text-right">Total</th>
                <th className="px-4 py-3 font-medium whitespace-nowrap">Term</th>
                <th className="px-4 py-3 font-medium whitespace-nowrap text-right">Credits</th>
                <th className="px-4 py-3 font-medium whitespace-nowrap text-center">Grade</th>
                <th className="px-4 py-3 font-medium whitespace-nowrap text-right">Points</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline font-mono tabular-nums">
              {filteredCourses.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-xs text-ink-muted font-sans">
                    No courses match the current filter.
                  </td>
                </tr>
              ) : (
                filteredCourses.map((c, idx) => {
                  const cachedMarks = marksCache[c.course_code] || {};
                  const internal =
                    c.internal_marks !== undefined && c.internal_marks !== null
                      ? c.internal_marks
                      : cachedMarks.internal_marks;
                  const external =
                    c.external_marks !== undefined && c.external_marks !== null
                      ? c.external_marks
                      : cachedMarks.external_marks;
                  const total =
                    c.total_marks !== undefined && c.total_marks !== null
                      ? c.total_marks
                      : cachedMarks.total_marks;
                  const theoryMarks =
                    c.external_theory_marks !== undefined && c.external_theory_marks !== null
                      ? c.external_theory_marks
                      : cachedMarks.external_theory_marks;
                  const theoryStatus =
                    c.external_theory_status || cachedMarks.external_theory_status || "";
                  const labMarks =
                    c.external_labs_marks !== undefined && c.external_labs_marks !== null
                      ? c.external_labs_marks
                      : cachedMarks.external_labs_marks;
                  const labStatus =
                    c.external_labs_status || cachedMarks.external_labs_status || "";

                  const isHydrating = hydratingTerms.has(c.term);
                  const hasSplit =
                    (theoryMarks !== null && theoryMarks !== undefined) ||
                    (labMarks !== null && labMarks !== undefined);

                  const isOutstanding = c.grade === "O";
                  const isA = c.grade.startsWith("A");
                  const isB = c.grade.startsWith("B");
                  const isFail = c.grade === "F" || c.grade === "FAIL";

                  return (
                    <tr key={`${c.course_code}-${idx}`} className="hover:bg-surface-2/60 transition-colors">
                      <td className="px-4 py-3">
                        <span className="font-semibold text-brass px-2 py-0.5 rounded bg-surface-2 border border-hairline">
                          {c.course_code}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-sans text-ink-primary font-medium text-xs leading-snug">
                        {c.course_name}
                      </td>
                      <td className="px-4 py-3 text-right font-bold text-ink-primary">
                        {internal !== undefined && internal !== null ? (
                          internal
                        ) : isHydrating ? (
                          <span className="inline-block h-3 w-6 rounded bg-surface-2 animate-pulse" />
                        ) : (
                          <span className="text-ink-muted">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="flex flex-col items-end">
                          <span className="font-bold text-ink-primary">
                            {external !== undefined && external !== null ? (
                              external
                            ) : isHydrating ? (
                              <span className="inline-block h-3 w-6 rounded bg-surface-2 animate-pulse" />
                            ) : (
                              <span className="text-ink-muted">—</span>
                            )}
                          </span>
                          {hasSplit && (
                            <div
                              className="text-[10px] font-mono text-ink-muted flex items-center gap-1 mt-0.5"
                              title={`Theory: ${theoryMarks ?? "—"} (${theoryStatus || "—"}), Lab: ${labMarks ?? "—"} (${labStatus || "—"})`}
                            >
                              {theoryMarks !== null && theoryMarks !== undefined && (
                                <span>{theoryMarks}T</span>
                              )}
                              {theoryMarks !== null && labMarks !== null && <span>+</span>}
                              {labMarks !== null && labMarks !== undefined && (
                                <span>{labMarks}L</span>
                              )}
                            </div>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right font-bold">
                        {total !== undefined && total !== null ? (
                          <span className="text-emerald">{total}</span>
                        ) : isHydrating ? (
                          <span className="inline-block h-3 w-6 rounded bg-surface-2 animate-pulse" />
                        ) : (
                          <span className="text-ink-muted">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-ink-secondary text-[11px] whitespace-nowrap">
                        {c.term}
                      </td>
                      <td className="px-4 py-3 text-right text-ink-primary">{c.credits}</td>
                      <td className="px-4 py-3 text-center">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded font-mono text-xs font-bold border ${
                            isOutstanding
                              ? "bg-emerald/20 text-emerald border-emerald/50"
                              : isA
                              ? "bg-emerald/15 text-emerald border-emerald/40"
                              : isB
                              ? "bg-brass/20 text-brass border-brass/50"
                              : isFail
                              ? "bg-red-500/15 text-red-500 border-red-500/40"
                              : "bg-surface-2 text-ink-primary border-hairline"
                          }`}
                        >
                          {c.grade}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right text-ink-primary font-bold">
                        {c.grade_points}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
