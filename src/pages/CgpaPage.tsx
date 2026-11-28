import React, { useState } from "react";
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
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
    return <div className="text-sm text-[#9B968E]">Loading CGPA & semester history...</div>;
  }
  if (!cgpa) {
    return <div className="text-sm text-[#9B968E]">CGPA data unavailable.</div>;
  }

  const projectedCgpa =
    cgpa.total_credits + nextCredits > 0
      ? (cgpa.overall_cgpa * cgpa.total_credits + expectedSgpa * nextCredits) /
        (cgpa.total_credits + nextCredits)
      : expectedSgpa;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-[#F3F1EC]">
          My CGPA & What-If Simulator
        </h1>
        <p className="mt-1 text-xs text-[#9B968E]">
          Semester-wise SGPA/CGPA progression and live target simulator.
        </p>
      </div>

      {/* Chart + Simulator Split */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <section className="xl:col-span-8 rounded-xl border border-[#262523] bg-[#141413] p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display text-base font-semibold text-[#F3F1EC]">
              SGPA vs Cumulative CGPA Trend
            </h2>
            <div className="font-mono text-sm text-[#D97736] tabular-nums">
              Current CGPA: {cgpa.overall_cgpa.toFixed(2)} ({cgpa.total_credits} cr)
            </div>
          </div>

          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={cgpa.trend} margin={{ top: 10, right: 20, left: 0, bottom: 5 }}>
                <CartesianGrid stroke="#262523" strokeDasharray="3 3" />
                <XAxis dataKey="term" stroke="#9B968E" fontSize={11} />
                <YAxis domain={[6, 10]} stroke="#9B968E" fontSize={11} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#141413",
                    borderColor: "#262523",
                    borderRadius: "8px",
                    color: "#F3F1EC",
                    fontSize: "12px",
                  }}
                />
                <Legend wrapperStyle={{ fontSize: "12px" }} />
                <Line
                  type="monotone"
                  dataKey="sgpa"
                  name="Semester SGPA"
                  stroke="#D97736"
                  strokeWidth={2.5}
                  dot={{ r: 4, fill: "#D97736" }}
                />
                <Line
                  type="monotone"
                  dataKey="cgpa"
                  name="Cumulative CGPA"
                  stroke="#2F9E66"
                  strokeWidth={2.5}
                  dot={{ r: 4, fill: "#2F9E66" }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* Interactive What-If Simulator */}
        <section className="xl:col-span-4 rounded-xl border border-[#262523] bg-[#141413] p-5 flex flex-col justify-between">
          <div>
            <h2 className="font-display text-base font-semibold text-[#F3F1EC]">
              What-If CGPA Simulator
            </h2>
            <p className="mt-1 text-xs text-[#9B968E]">
              Estimate your updated CGPA after this semester&apos;s results.
            </p>

            <div className="mt-5 space-y-4">
              <div>
                <div className="flex justify-between text-xs mb-1.5">
                  <span className="text-[#9B968E]">Current Semester Credits</span>
                  <span className="font-mono text-[#F3F1EC] tabular-nums">{nextCredits}</span>
                </div>
                <input
                  type="range"
                  min={12}
                  max={28}
                  step={1}
                  value={nextCredits}
                  onChange={(e) => setNextCredits(Number(e.target.value))}
                  className="w-full accent-[#D97736]"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs mb-1.5">
                  <span className="text-[#9B968E]">Expected SGPA</span>
                  <span className="font-mono text-[#D97736] tabular-nums">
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
                  className="w-full accent-[#D97736]"
                />
              </div>
            </div>
          </div>

          <div className="mt-6 rounded-xl border border-[#2F9E66]/40 bg-[#2F9E66]/10 p-4">
            <div className="text-xs text-[#9B968E]">Projected Cumulative CGPA</div>
            <div className="mt-1 font-mono text-3xl font-bold text-[#4CC38A] tabular-nums">
              {projectedCgpa.toFixed(2)}
            </div>
            <div className="mt-1 text-[11px] font-mono text-[#9B968E]">
              Delta: {projectedCgpa - cgpa.overall_cgpa >= 0 ? "+" : ""}
              {(projectedCgpa - cgpa.overall_cgpa).toFixed(2)} across{" "}
              {cgpa.total_credits + nextCredits} total credits
            </div>
          </div>
        </section>
      </div>

      {/* Course Grade History Table */}
      <div className="rounded-xl border border-[#262523] bg-[#141413] overflow-hidden">
        <div className="border-b border-[#262523] bg-[#0C0C0B] px-4 py-3 font-display text-sm font-semibold text-[#F3F1EC]">
          Completed Course Grades
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#262523] text-[#9B968E]">
                <th className="px-4 py-2.5 font-medium">Code</th>
                <th className="px-4 py-2.5 font-medium">Course Name</th>
                <th className="px-4 py-2.5 font-medium">Term</th>
                <th className="px-4 py-2.5 font-medium text-right">Credits</th>
                <th className="px-4 py-2.5 font-medium text-right">Grade</th>
                <th className="px-4 py-2.5 font-medium text-right">Points</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#262523] font-mono tabular-nums">
              {cgpa.courses.map((c, idx) => (
                <tr key={`${c.course_code}-${idx}`} className="hover:bg-[#1C1B1A]">
                  <td className="px-4 py-2.5 text-[#D97736]">{c.course_code}</td>
                  <td className="px-4 py-2.5 font-sans text-[#F3F1EC]">{c.course_name}</td>
                  <td className="px-4 py-2.5 text-[#9B968E]">{c.term}</td>
                  <td className="px-4 py-2.5 text-right">{c.credits}</td>
                  <td className="px-4 py-2.5 text-right font-semibold text-[#4CC38A]">{c.grade}</td>
                  <td className="px-4 py-2.5 text-right">{c.grade_points}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
