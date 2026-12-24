import React, { useMemo, useState } from "react";
import { Calculator, ChevronDown, ChevronUp, Settings2 } from "lucide-react";
import {
  DEFAULT_GRADE_CUTOFFS,
  predictExternalMarks,
  type GradeCutoff,
} from "@/lib/examPredictor";
import type { CourseItem } from "@/lib/types";

interface CourseMarksPredictorProps {
  course: CourseItem;
}

export const CourseMarksPredictor: React.FC<CourseMarksPredictorProps> = ({ course }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [showCutoffs, setShowCutoffs] = useState(false);

  const planIntMax = course.evaluation_plan?.internal_max;
  const planExtMax = course.evaluation_plan?.external_max;
  const initialIntMax =
    planIntMax && planIntMax > 0
      ? Math.round(planIntMax)
      : course.max_weighted > 0
      ? Math.round(course.max_weighted)
      : 60;
  const initialIntScored = course.components.some((c) => c.posted)
    ? Math.round(course.total_weighted * 10) / 10
    : 0;
  const initialExtMax =
    planExtMax && planExtMax > 0 ? Math.round(planExtMax) : initialIntMax === 50 ? 50 : 40;

  const [internalScored, setInternalScored] = useState<number>(initialIntScored);
  const [internalMax, setInternalMax] = useState<number>(initialIntMax);
  const [externalMax, setExternalMax] = useState<number>(initialExtMax);
  const [cutoffs, setCutoffs] = useState<GradeCutoff[]>(DEFAULT_GRADE_CUTOFFS);

  const prediction = useMemo(
    () =>
      predictExternalMarks({
        internalScored,
        internalMax,
        externalMax,
        minExternalPassPct: 40,
        cutoffs,
      }),
    [internalScored, internalMax, externalMax, cutoffs]
  );

  const applyPreset = (intM: number, extM: number) => {
    setInternalMax(intM);
    setExternalMax(extM);
  };

  return (
    <div className="mt-2.5 rounded-lg border border-hairline bg-canvas overflow-hidden">
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        className="flex w-full items-center justify-between px-3 py-2 text-xs font-medium text-ink-secondary hover:bg-surface-2/60 hover:text-ink-primary transition-colors"
      >
        <span className="inline-flex items-center gap-2 tabular-nums">
          <Calculator className="h-3.5 w-3.5 text-accent" />
          <span>Marks needed for each grade</span>
        </span>
        {isOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
      </button>

      {isOpen && (
        <div className="border-t border-hairline p-3.5 space-y-3 text-xs">
          {/* Presets & Inputs */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 tabular-nums text-xs">
              <span className="text-ink-muted">Preset:</span>
              <button
                type="button"
                onClick={() => applyPreset(60, 40)}
                className={`rounded border px-2 py-0.5 transition-colors ${
                  internalMax === 60 && externalMax === 40
                    ? "border-accent bg-accent text-accent-fg font-semibold"
                    : "border-hairline bg-surface-1 text-ink-secondary hover:text-ink-primary"
                }`}
              >
                60 / 40
              </button>
              <button
                type="button"
                onClick={() => applyPreset(50, 50)}
                className={`rounded border px-2 py-0.5 transition-colors ${
                  internalMax === 50 && externalMax === 50
                    ? "border-accent bg-accent text-accent-fg font-semibold"
                    : "border-hairline bg-surface-1 text-ink-secondary hover:text-ink-primary"
                }`}
              >
                50 / 50
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowCutoffs(!showCutoffs)}
              className="inline-flex items-center gap-1 tabular-nums text-xs text-ink-muted hover:text-ink-primary"
            >
              <Settings2 className="h-3 w-3" />
              <span>{showCutoffs ? "Hide Cutoffs" : "Edit Cutoffs"}</span>
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2 tabular-nums">
            <div>
              <label className="block text-xs text-ink-muted mb-1">Internal Scored</label>
              <input
                type="number"
                min={0}
                max={internalMax}
                step={0.5}
                value={internalScored}
                onChange={(e) => setInternalScored(Math.max(0, Number(e.target.value) || 0))}
                className="w-full rounded border border-hairline bg-surface-1 px-2 py-1 text-xs font-bold text-accent focus:border-accent focus:outline-none tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs text-ink-muted mb-1">Internal Max</label>
              <input
                type="number"
                min={1}
                max={100}
                value={internalMax}
                onChange={(e) => setInternalMax(Math.max(1, Number(e.target.value) || 60))}
                className="w-full rounded border border-hairline bg-surface-1 px-2 py-1 text-xs text-ink-primary focus:border-accent focus:outline-none tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs text-ink-muted mb-1">External Max</label>
              <input
                type="number"
                min={1}
                max={100}
                value={externalMax}
                onChange={(e) => setExternalMax(Math.max(1, Number(e.target.value) || 40))}
                className="w-full rounded border border-hairline bg-surface-1 px-2 py-1 text-xs text-ink-primary focus:border-accent focus:outline-none tabular-nums"
              />
            </div>
          </div>
          {internalScored % 1 !== 0 && (
            <div className="tabular-nums text-xs text-ink-muted">
              {internalScored.toFixed(1)}, shown as {Math.round(internalScored)} on the grade card
            </div>
          )}

          {/* Collapsible Cutoff Editor */}
          {showCutoffs && (
            <div className="rounded-lg border border-hairline bg-surface-1 p-2.5 grid grid-cols-4 sm:grid-cols-7 gap-1.5 tabular-nums text-xs">
              {cutoffs.map((c, i) => (
                <div key={c.grade}>
                  <span className="text-ink-muted block">{c.grade} (%)</span>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={c.minTotalPct}
                    onChange={(e) => {
                      const val = Math.min(100, Math.max(1, Number(e.target.value) || 40));
                      setCutoffs((prev) =>
                        prev.map((item, idx) => (idx === i ? { ...item, minTotalPct: val } : item))
                      );
                    }}
                    className="w-full rounded border border-hairline bg-canvas px-1.5 py-0.5 text-ink-primary"
                  />
                </div>
              ))}
            </div>
          )}

          {/* Target Grade Breakdown Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs tabular-nums">
              <thead>
                <tr className="border-b border-hairline text-ink-muted text-xs ">
                  <th className="py-1.5 pr-2 font-medium">Target</th>
                  <th className="py-1.5 px-2 font-medium text-right">Total %</th>
                  <th className="py-1.5 px-2 font-medium text-right">Req. External</th>
                  <th className="py-1.5 pl-2 font-medium text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline">
                {prediction.rows.map((r) => (
                  <tr key={r.grade}>
                    <td className="py-1.5 pr-2 font-bold text-status-warn">{r.grade}</td>
                    <td className="py-1.5 px-2 text-right text-ink-secondary">≥{r.minTotalPct}%</td>
                    <td className="py-1.5 px-2 text-right text-ink-primary">
                      {r.status === "unreachable" ? (
                        <span className="text-ink-muted">—</span>
                      ) : (
                        <span>
                          {r.requiredExternal} / {r.externalMax}{" "}
                          <span className="text-ink-muted">({r.requiredExtPct}%)</span>
                        </span>
                      )}
                    </td>
                    <td className="py-1.5 pl-2 text-right">
                      {r.status === "secured" ? (
                        <span className="rounded bg-status-safe/15 px-1.5 py-0.5 text-xs font-semibold text-status-safe">
                          Secured
                        </span>
                      ) : r.status === "unreachable" ? (
                        <span className="rounded bg-status-danger/10 px-1.5 py-0.5 text-xs text-status-danger/80">
                          Unreachable
                        </span>
                      ) : (
                        <span
                          className={`rounded px-1.5 py-0.5 text-xs font-semibold ${
                            r.difficulty === "Easy"
                              ? "bg-accent/15 text-accent"
                              : r.difficulty === "Moderate"
                                ? "bg-status-warn/15 text-status-warn"
                                : "bg-status-warn/15 text-status-warn"
                          }`}
                        >
                          {r.difficulty}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <p className="text-xs text-ink-muted leading-snug">
            Min external pass: {prediction.minExternalPassMarks}/{externalMax} (40%). Based on standard absolute cutoffs, final grades may shift slightly under relative grading.
          </p>
        </div>
      )}
    </div>
  );
};
