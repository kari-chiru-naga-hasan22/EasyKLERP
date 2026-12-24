import React, { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { BookOpen, ChevronDown, ChevronUp, ExternalLink, FileText, Loader2, X } from "lucide-react";
import { api } from "@/lib/api";
import { CourseMarksPredictor } from "@/components/CourseMarksPredictor";
import { usePrivacy } from "@/context/PrivacyContext";
import type { CourseItem, HandoutDetail } from "@/lib/types";

interface CoursesPageProps {
  courses: CourseItem[];
  loading: boolean;
}

const SEGMENT_TONES = [
  "bg-emerald",
  "bg-brass",
  "bg-status-safe/70",
  "bg-status-warn/75",
  "bg-ink-secondary",
];

export const CoursesPage: React.FC<CoursesPageProps> = ({ courses, loading }) => {
  const { privacyBlur } = usePrivacy();
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [evalPlanOpen, setEvalPlanOpen] = useState<Record<string, boolean>>({});
  const [activeHandout, setActiveHandout] = useState<CourseItem | null>(null);
  const [handoutDetail, setHandoutDetail] = useState<HandoutDetail | null>(null);
  const [handoutLoading, setHandoutLoading] = useState<boolean>(false);
  const [handoutError, setHandoutError] = useState<string>("");

  useEffect(() => {
    if (!activeHandout) {
      setHandoutDetail(null);
      setHandoutError("");
      return;
    }

    if (activeHandout.handout_detail) {
      setHandoutDetail(activeHandout.handout_detail);
      return;
    }

    if (activeHandout.handout_url && !activeHandout.handout_url.startsWith("#")) {
      let isMounted = true;
      setHandoutLoading(true);
      setHandoutError("");

      api
        .courseHandout(activeHandout.handout_url)
        .then((res) => {
          if (isMounted) setHandoutDetail(res);
        })
        .catch((err) => {
          if (isMounted) setHandoutError(err.message || "Failed to load handout from KLERP");
        })
        .finally(() => {
          if (isMounted) setHandoutLoading(false);
        });

      return () => {
        isMounted = false;
      };
    }
  }, [activeHandout]);

  if (loading && courses.length === 0) {
    return (
      <div className="rounded-xl border border-hairline bg-surface-1 p-8 text-xs font-mono text-ink-secondary">
        Loading courses, handouts, and internals...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 pb-4 border-b border-hairline">
        <div>
          <div className="font-mono text-[10px] uppercase tracking-widest text-ink-muted">
            Syllabus &amp; Continuous Evaluation
          </div>
          <h1 className="mt-1 font-display text-2xl lg:text-3xl font-bold tracking-tight text-ink-primary">
            Courses — Handouts &amp; Internals
          </h1>
        </div>
        <span className="font-mono text-xs text-ink-secondary tabular-nums">
          {courses.length} Registered Courses
        </span>
      </div>

      {courses.length === 0 ? (
        <div className="rounded-xl border border-hairline bg-surface-1 p-12 text-center">
          <BookOpen className="mx-auto h-8 w-8 text-ink-muted mb-2" />
          <div className="text-sm font-medium text-ink-primary">
            No courses registered for this term
          </div>
          <div className="text-xs text-ink-muted mt-1">
            Select an active semester from the top command bar
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {courses.map((course) => {
            const officialIntMax =
              course.evaluation_plan?.internal_max && course.evaluation_plan.internal_max > 0
                ? course.evaluation_plan.internal_max
                : course.max_weighted;
            const hasMarks = course.components.some((c) => c.posted);
            const pct =
              officialIntMax > 0
                ? Math.round((course.total_weighted / officialIntMax) * 100)
                : 0;
            const isOpen = !!expanded[course.course_code];
            const isPlanOpen = !!evalPlanOpen[course.course_code];

            return (
              <div
                key={course.course_code}
                className="rounded-xl border border-hairline bg-surface-1 p-4 sm:p-5 flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <span className="font-mono text-xs font-semibold text-brass">
                        {course.course_code}
                      </span>
                      <h2 className="mt-0.5 font-display text-base font-semibold text-ink-primary">
                        {course.course_name}
                      </h2>
                      {course.faculty && (
                        <div className="mt-0.5 text-xs text-ink-secondary">{course.faculty}</div>
                      )}
                    </div>
                    {course.handout_url && (
                      <button
                        type="button"
                        onClick={() => setActiveHandout(course)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-hairline-strong bg-surface-2 px-3 py-2 min-h-[44px] sm:min-h-0 sm:py-1.5 text-xs font-medium text-ink-primary hover:border-emerald/60 transition-colors shrink-0"
                      >
                        <FileText className="h-3.5 w-3.5 text-emerald" />
                        <span>Handout</span>
                      </button>
                    )}
                  </div>

                  {/* Segmented Stacked Internal Progress Bar */}
                  <div className="mt-4 rounded-lg border border-hairline bg-canvas p-3.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-mono text-[11px] uppercase tracking-wider text-ink-secondary">
                        Summed Internals
                      </span>
                      <span className={`font-mono font-semibold text-ink-primary tabular-nums ${privacyBlur ? "privacy-blur" : ""}`}>
                        {hasMarks ? (
                          <>
                            {course.total_weighted.toFixed(1)} / {officialIntMax.toFixed(0)}{" "}
                            <span className="text-emerald">({pct}%)</span>
                          </>
                        ) : (
                          "Not posted yet"
                        )}
                      </span>
                    </div>

                    <div className="mt-2.5 flex h-2 w-full overflow-hidden rounded-full bg-surface-2 gap-0.5">
                      {officialIntMax > 0 && course.components.length > 0 ? (
                        course.components.map((comp, idx) => {
                          const share = (comp.weighted_marks / officialIntMax) * 100;
                          if (share <= 0) return null;
                          return (
                            <div
                              key={`${comp.name}-${idx}`}
                              style={{ width: `${Math.min(100, share)}%` }}
                              title={`${comp.name}: ${comp.weighted_marks}/${comp.weight}`}
                              className={`h-full ${SEGMENT_TONES[idx % SEGMENT_TONES.length]}`}
                            />
                          );
                        })
                      ) : (
                        <div
                          className="h-full rounded-full bg-emerald"
                          style={{ width: `${Math.min(100, pct)}%` }}
                        />
                      )}
                    </div>
                  </div>

                  {/* Expand Component Breakdown */}
                  <button
                    type="button"
                    onClick={() =>
                      setExpanded((p) => ({ ...p, [course.course_code]: !p[course.course_code] }))
                    }
                    className="mt-3 flex w-full items-center justify-between min-h-[44px] sm:min-h-0 py-1 text-xs font-medium text-ink-secondary hover:text-ink-primary"
                  >
                    <span className="font-mono">
                      {course.components.length} Evaluation Components
                    </span>
                    {isOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                  </button>

                  {isOpen && (
                    <div className="mt-3 space-y-2 border-t border-hairline pt-3">
                      {course.components.length === 0 ? (
                        <div className="text-xs text-ink-muted italic py-1">
                          No evaluation components published yet for this course.
                        </div>
                      ) : (
                        course.components.map((comp, idx) => (
                          <div
                            key={`${comp.name}-${idx}`}
                            className="rounded-lg border border-hairline bg-canvas p-3 text-xs"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2 min-w-0">
                                <span
                                  className={`h-2 w-2 rounded-full shrink-0 ${
                                    SEGMENT_TONES[idx % SEGMENT_TONES.length]
                                  }`}
                                />
                                <span className="font-medium text-ink-primary truncate">
                                  {comp.name}
                                </span>
                              </div>
                              <span className="font-mono text-brass tabular-nums shrink-0">
                                {comp.load_failed
                                  ? "Could not be loaded"
                                  : comp.posted
                                    ? `${comp.weighted_marks.toFixed(2)} / ${comp.weight} wt`
                                    : "Not posted yet"}
                              </span>
                            </div>
                            <div className="mt-1 flex items-center justify-between gap-2 font-mono text-[11px] text-ink-muted tabular-nums">
                              <span>
                                {comp.absent
                                  ? "Absent"
                                  : comp.posted
                                    ? `Raw: ${comp.total_marks} / ${comp.max_marks}`
                                    : `Out of ${comp.max_marks}`}
                              </span>
                              {(comp.max_marks_source === "handout" || comp.weightage_source === "handout" || comp.source === "handout") ? (
                                <span
                                  className="inline-flex items-center gap-1 text-[10px] text-emerald"
                                  title="Max marks & weightage resolved from Course Handout"
                                >
                                  <span className="h-1.5 w-1.5 rounded-full bg-emerald" />
                                  From Handout
                                </span>
                              ) : (comp.max_marks_source === "inferred" || comp.source === "inferred") ? (
                                <span
                                  className="inline-flex items-center gap-1 text-[10px] text-brass"
                                  title="Max marks inferred from CO scores (no handout available)"
                                >
                                  <span className="h-1.5 w-1.5 rounded-full bg-brass" />
                                  Inferred
                                </span>
                              ) : null}
                            </div>
                            {comp.co_breakdown && comp.co_breakdown.length > 0 && (
                              <div className="mt-2 flex flex-wrap gap-1.5">
                                {comp.co_breakdown.map((co, cIdx) => (
                                  <span
                                    key={cIdx}
                                    className="rounded border border-hairline bg-surface-1 px-2 py-0.5 font-mono text-[10px] text-ink-secondary tabular-nums"
                                  >
                                    {co.co}: <strong className="text-ink-primary">{co.marks}</strong>
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        ))
                      )}
                    </div>
                  )}

                  {/* Collapsible Handout Evaluation Plan */}
                  {course.evaluation_plan && course.evaluation_plan.components.length > 0 && (
                    <div className="mt-3 border-t border-hairline pt-2.5">
                      <button
                        type="button"
                        onClick={() =>
                          setEvalPlanOpen((p) => ({
                            ...p,
                            [course.course_code]: !p[course.course_code],
                          }))
                        }
                        className="flex w-full items-center justify-between min-h-[44px] sm:min-h-0 py-1 text-xs font-medium text-ink-secondary hover:text-ink-primary"
                      >
                        <span className="font-mono text-[11px]">
                          Evaluation Plan ({course.evaluation_plan.internal_max} Int /{" "}
                          {course.evaluation_plan.external_max} Ext)
                        </span>
                        {isPlanOpen ? (
                          <ChevronUp className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5" />
                        )}
                      </button>
                      {isPlanOpen && (
                        <div className="mt-2 overflow-x-auto rounded-lg border border-hairline bg-canvas">
                          <table className="w-full text-left text-[11px] font-mono tabular-nums">
                            <thead>
                              <tr className="border-b border-hairline text-ink-muted text-[10px] uppercase">
                                <th className="px-2.5 py-1.5 font-medium">Component</th>
                                <th className="px-2.5 py-1.5 font-medium">Type</th>
                                <th className="px-2.5 py-1.5 font-medium text-right">Weight</th>
                                <th className="px-2.5 py-1.5 font-medium text-right">Max</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-hairline">
                              {course.evaluation_plan.components.map((ep, eIdx) => (
                                <tr key={`${ep.name}-${eIdx}`}>
                                  <td className="px-2.5 py-1.5 text-ink-primary font-sans">
                                    {ep.name}
                                  </td>
                                  <td className="px-2.5 py-1.5">
                                    <span
                                      className={`rounded px-1.5 py-0.5 text-[9px] uppercase ${
                                        ep.category === "external"
                                          ? "bg-brass/15 text-brass"
                                          : "bg-emerald/15 text-emerald"
                                      }`}
                                    >
                                      {ep.category}
                                    </span>
                                  </td>
                                  <td className="px-2.5 py-1.5 text-right text-ink-primary">
                                    {ep.weightage}%
                                  </td>
                                  <td className="px-2.5 py-1.5 text-right text-ink-secondary">
                                    {ep.max_marks}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  )}

                  {/* End-Sem Marks Predictor */}
                  <CourseMarksPredictor course={course} />
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Handout Slide-Over Drawer */}
      <AnimatePresence>
        {activeHandout && (
          <div
            className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-sm"
            onClick={() => setActiveHandout(null)}
          >
            <motion.aside
              initial={{ x: "100%" }}
              animate={{ x: 0 }}
              exit={{ x: "100%" }}
              transition={{ type: "spring", stiffness: 360, damping: 34 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-2xl h-full flex flex-col border-l border-hairline-strong bg-surface-1 shadow-2xl"
            >
              {/* Drawer Header */}
              <div className="flex items-start justify-between gap-4 border-b border-hairline p-5 shrink-0">
                <div>
                  <div className="flex items-center gap-2 text-xs font-mono text-brass">
                    <BookOpen className="h-4 w-4 text-emerald" />
                    <span>{activeHandout.course_code} — Course Handout</span>
                  </div>
                  <h3 className="mt-1 font-display text-lg font-bold text-ink-primary">
                    {activeHandout.course_name}
                  </h3>
                </div>
                <div className="flex items-center gap-2">
                  {activeHandout.handout_url && !activeHandout.handout_url.startsWith("#") && (
                    <a
                      href={activeHandout.handout_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-lg border border-hairline bg-surface-2 px-2.5 py-1.5 text-xs text-ink-secondary hover:text-ink-primary hover:border-emerald/60 transition-colors"
                    >
                      <span>KLERP</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                  <button
                    onClick={() => setActiveHandout(null)}
                    className="rounded-lg border border-hairline bg-canvas p-1.5 text-ink-secondary hover:text-ink-primary"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* Drawer Body */}
              <div className="p-5 overflow-y-auto space-y-4 text-xs flex-1">
                {handoutLoading && (
                  <div className="py-16 flex flex-col items-center justify-center gap-2 text-ink-secondary">
                    <Loader2 className="h-6 w-6 animate-spin text-emerald" />
                    <span>Loading full syllabus and course outcomes from KLERP...</span>
                  </div>
                )}

                {handoutError && (
                  <div className="rounded-lg border border-status-danger/40 bg-status-danger/10 p-4 text-status-danger">
                    {handoutError}
                  </div>
                )}

                {!handoutLoading && handoutDetail && (
                  <div className="space-y-4">
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {handoutDetail.ltps && (
                        <div className="rounded-lg border border-hairline bg-canvas p-2.5">
                          <div className="font-mono text-[10px] uppercase text-ink-muted">
                            L-T-P-S
                          </div>
                          <div className="font-mono text-xs font-semibold text-ink-primary mt-0.5">
                            {handoutDetail.ltps}
                          </div>
                        </div>
                      )}
                      {handoutDetail.credits && (
                        <div className="rounded-lg border border-hairline bg-canvas p-2.5">
                          <div className="font-mono text-[10px] uppercase text-ink-muted">
                            Credits
                          </div>
                          <div className="font-mono text-xs font-semibold text-brass mt-0.5">
                            {handoutDetail.credits}
                          </div>
                        </div>
                      )}
                      {handoutDetail.coordinator && (
                        <div className="rounded-lg border border-hairline bg-canvas p-2.5 col-span-2">
                          <div className="font-mono text-[10px] uppercase text-ink-muted">
                            Coordinator
                          </div>
                          <div className="text-xs font-medium text-ink-primary mt-0.5 truncate">
                            {handoutDetail.coordinator}
                          </div>
                        </div>
                      )}
                    </div>

                    {handoutDetail.instructors && (
                      <div className="rounded-lg border border-hairline bg-canvas p-3">
                        <div className="font-mono text-[10px] uppercase text-ink-muted">
                          Team of Instructors
                        </div>
                        <div className="mt-1 text-xs text-ink-primary leading-relaxed">
                          {handoutDetail.instructors}
                        </div>
                      </div>
                    )}

                    {handoutDetail.course_outcomes && handoutDetail.course_outcomes.length > 0 && (
                      <div>
                        <h4 className="font-mono text-[11px] font-semibold uppercase tracking-wider text-emerald mb-2">
                          Course Outcomes (CO)
                        </h4>
                        <div className="space-y-2">
                          {handoutDetail.course_outcomes.map((coItem, idx) => (
                            <div
                              key={idx}
                              className="rounded-lg border border-hairline bg-canvas p-3 space-y-1"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-mono text-xs font-semibold text-brass">
                                  {coItem.co}
                                </span>
                                {coItem.btl && (
                                  <span className="rounded bg-emerald/15 px-2 py-0.5 font-mono text-[10px] text-emerald">
                                    BTL {coItem.btl}
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-ink-primary leading-relaxed">
                                {coItem.description}
                              </p>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {handoutDetail.syllabus && (
                      <div>
                        <h4 className="font-mono text-[11px] font-semibold uppercase tracking-wider text-emerald mb-2">
                          Detailed Syllabus
                        </h4>
                        <div className="rounded-lg border border-hairline bg-canvas p-4 text-xs leading-relaxed text-ink-primary whitespace-pre-line">
                          {handoutDetail.syllabus}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {!handoutLoading && !handoutDetail && activeHandout.handout_summary && (
                  <div className="space-y-2">
                    {activeHandout.handout_summary.map((line, idx) => (
                      <div
                        key={idx}
                        className="rounded-lg border border-hairline bg-canvas p-3 text-xs leading-relaxed text-ink-primary"
                      >
                        {line}
                      </div>
                    ))}
                  </div>
                )}

                {!handoutLoading &&
                  !handoutDetail &&
                  !activeHandout.handout_summary &&
                  !handoutError && (
                    <p className="text-xs text-ink-muted text-center py-6">
                      Handout syllabus details could not be parsed. Click &quot;KLERP&quot; in the
                      header to view directly.
                    </p>
                  )}
              </div>
            </motion.aside>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};
