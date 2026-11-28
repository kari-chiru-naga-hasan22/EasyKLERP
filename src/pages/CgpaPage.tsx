import React, { useState } from "react";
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
import type { CgpaResponse } from "@/lib/types";

interface CgpaPageProps {
  cgpa: CgpaResponse | null;
  loading: boolean;
}

export const CgpaPage: React.FC<CgpaPageProps> = ({ cgpa, loading }) => {
  const [nextCredits, setNextCredits] = useState<number>(21);
  const [expectedSgpa, setExpectedSgpa] = useState<number>(9.2);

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

      {/* Course Grade History Table */}
      <div className="rounded-xl border border-hairline bg-surface-1 overflow-hidden">
        <div className="border-b border-hairline bg-surface-2 px-4 py-3 font-display text-sm font-semibold text-ink-primary">
          Completed Course Grades
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-hairline text-ink-muted font-mono uppercase text-[10px]">
                <th className="px-4 py-2.5 font-medium">Code</th>
                <th className="px-4 py-2.5 font-medium">Course Name</th>
                <th className="px-4 py-2.5 font-medium">Term</th>
                <th className="px-4 py-2.5 font-medium text-right">Credits</th>
                <th className="px-4 py-2.5 font-medium text-right">Grade</th>
                <th className="px-4 py-2.5 font-medium text-right">Points</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline font-mono tabular-nums">
              {cgpa.courses.map((c, idx) => (
                <tr key={`${c.course_code}-${idx}`} className="hover:bg-surface-2/60">
                  <td className="px-4 py-2.5 text-brass font-semibold">{c.course_code}</td>
                  <td className="px-4 py-2.5 font-sans text-ink-primary">{c.course_name}</td>
                  <td className="px-4 py-2.5 text-ink-secondary">{c.term}</td>
                  <td className="px-4 py-2.5 text-right text-ink-primary">{c.credits}</td>
                  <td className="px-4 py-2.5 text-right font-semibold text-emerald">{c.grade}</td>
                  <td className="px-4 py-2.5 text-right text-ink-primary">{c.grade_points}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
