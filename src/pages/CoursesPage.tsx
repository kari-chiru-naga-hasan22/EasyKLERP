import React, { useEffect, useState } from "react";
import { BookOpen, ChevronDown, ChevronUp, ExternalLink, FileText, Loader2, X } from "lucide-react";
import { api } from "@/lib/api";
import type { CourseItem, HandoutDetail } from "@/lib/types";

interface CoursesPageProps {
  courses: CourseItem[];
  loading: boolean;
}

export const CoursesPage: React.FC<CoursesPageProps> = ({ courses, loading }) => {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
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
          if (isMounted) {
            setHandoutDetail(res);
          }
        })
        .catch((err) => {
          if (isMounted) {
            setHandoutError(err.message || "Failed to load handout from KLERP");
          }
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
    return <div className="text-sm text-[#9B968E]">Loading courses, handouts, and internals...</div>;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-[#F3F1EC]">
          Courses — Handouts & Internals
        </h1>
        <p className="mt-1 text-xs text-[#9B968E]">
          Aggregated In-Sem exams, Home Assignments, Quizzes, Lab evaluations, and syllabus handouts
          in one view.
        </p>
      </div>

      {courses.length === 0 ? (
        <div className="rounded-xl border border-[#262523] bg-[#141413] p-12 text-center">
          <BookOpen className="mx-auto h-8 w-8 text-[#9B968E]/60 mb-2" />
          <div className="text-sm font-medium text-[#F3F1EC]">No courses registered for this term</div>
          <div className="text-xs text-[#9B968E] mt-1">Select an active semester from the dropdowns above</div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {courses.map((course) => {
            const pct =
              course.max_weighted > 0
                ? Math.round((course.total_weighted / course.max_weighted) * 100)
                : 0;
            const isOpen = !!expanded[course.course_code];

            return (
              <div
                key={course.course_code}
                className="rounded-xl border border-[#262523] bg-[#141413] p-5 flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <span className="font-mono text-xs text-[#D97736]">{course.course_code}</span>
                      <h2 className="mt-0.5 font-display text-base font-semibold text-[#F3F1EC]">
                        {course.course_name}
                      </h2>
                      {course.faculty && (
                        <div className="mt-0.5 text-xs text-[#9B968E]">{course.faculty}</div>
                      )}
                    </div>
                    {course.handout_url && (
                      <button
                        onClick={() => setActiveHandout(course)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#262523] bg-[#1C1B1A] px-3 py-1.5 text-xs font-medium text-[#F3F1EC] hover:border-[#D97736]/60 transition-colors shrink-0"
                      >
                        <FileText className="h-3.5 w-3.5 text-[#D97736]" />
                        Handout
                      </button>
                    )}
                  </div>

                  {/* Internal Score Progress */}
                  <div className="mt-4 rounded-lg border border-[#262523] bg-[#0C0C0B] p-3.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-[#9B968E]">Summed Internals</span>
                      <span className="font-mono font-semibold text-[#F3F1EC] tabular-nums">
                        {course.total_weighted.toFixed(1)} / {course.max_weighted.toFixed(0)}{" "}
                        <span className="text-[#D97736]">({pct}%)</span>
                      </span>
                    </div>
                    <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[#1C1B1A]">
                      <div
                        className="h-full rounded-full bg-[#D97736]"
                        style={{ width: `${Math.min(100, pct)}%` }}
                      />
                    </div>
                  </div>

                  {/* Expand Component Breakdown */}
                  <button
                    onClick={() =>
                      setExpanded((p) => ({ ...p, [course.course_code]: !p[course.course_code] }))
                    }
                    className="mt-3 flex w-full items-center justify-between text-xs font-medium text-[#9B968E] hover:text-[#F3F1EC]"
                  >
                    <span>
                      {course.components.length} Evaluation Components
                    </span>
                    {isOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                  </button>

                  {isOpen && (
                    <div className="mt-3 space-y-2 border-t border-[#262523] pt-3">
                      {course.components.length === 0 ? (
                        <div className="text-xs text-[#9B968E] italic py-1">
                          No evaluation components published yet for this course.
                        </div>
                      ) : (
                        course.components.map((comp, idx) => (
                          <div
                            key={idx}
                            className="rounded-lg border border-[#262523] bg-[#0C0C0B] p-3 text-xs"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-medium text-[#F3F1EC]">{comp.name}</span>
                              <span className="font-mono text-[#4CC38A] tabular-nums">
                                {comp.weighted_marks} / {comp.weight} wt
                              </span>
                            </div>
                            <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#9B968E] font-mono tabular-nums">
                              <span>
                                Raw: {comp.total_marks} / {comp.max_marks}
                              </span>
                              {comp.co_breakdown.length > 0 && (
                                <span className="text-[#D97736]">
                                  {comp.co_breakdown.map((c) => `${c.co}: ${c.marks}`).join(" · ")}
                                </span>
                              )}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Handout Modal */}
      {activeHandout && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-2xl max-h-[85vh] flex flex-col rounded-2xl border border-[#262523] bg-[#141413] shadow-2xl">
            {/* Modal Header */}
            <div className="flex items-start justify-between gap-4 border-b border-[#262523] p-5 shrink-0">
              <div>
                <div className="flex items-center gap-2 text-xs font-mono text-[#D97736]">
                  <BookOpen className="h-4 w-4" />
                  {activeHandout.course_code} — Course Handout
                </div>
                <h3 className="mt-1 font-display text-lg font-bold text-[#F3F1EC]">
                  {activeHandout.course_name}
                </h3>
              </div>
              <div className="flex items-center gap-2">
                {activeHandout.handout_url && !activeHandout.handout_url.startsWith("#") && (
                  <a
                    href={activeHandout.handout_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded-lg border border-[#262523] bg-[#1C1B1A] px-2.5 py-1.5 text-xs text-[#9B968E] hover:text-[#F3F1EC] hover:border-[#D97736]/60 transition-colors"
                  >
                    <span>KLERP</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
                <button
                  onClick={() => setActiveHandout(null)}
                  className="rounded-lg border border-[#262523] bg-[#0C0C0B] p-1.5 text-[#9B968E] hover:text-[#F3F1EC]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Modal Body */}
            <div className="p-5 overflow-y-auto space-y-4 text-xs">
              {handoutLoading && (
                <div className="py-12 flex flex-col items-center justify-center gap-2 text-[#9B968E]">
                  <Loader2 className="h-6 w-6 animate-spin text-[#D97736]" />
                  <span>Loading full syllabus and course outcomes from KLERP...</span>
                </div>
              )}

              {handoutError && (
                <div className="rounded-lg border border-red-900/40 bg-red-950/20 p-4 text-red-300">
                  {handoutError}
                </div>
              )}

              {!handoutLoading && handoutDetail && (
                <div className="space-y-4">
                  {/* Metadata Chips */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {handoutDetail.ltps && (
                      <div className="rounded-lg border border-[#262523] bg-[#0C0C0B] p-2.5">
                        <div className="text-[10px] text-[#9B968E]">L-T-P-S Structure</div>
                        <div className="font-mono text-xs font-semibold text-[#F3F1EC] mt-0.5">
                          {handoutDetail.ltps}
                        </div>
                      </div>
                    )}
                    {handoutDetail.credits && (
                      <div className="rounded-lg border border-[#262523] bg-[#0C0C0B] p-2.5">
                        <div className="text-[10px] text-[#9B968E]">Credits</div>
                        <div className="font-mono text-xs font-semibold text-[#F3F1EC] mt-0.5">
                          {handoutDetail.credits}
                        </div>
                      </div>
                    )}
                    {handoutDetail.coordinator && (
                      <div className="rounded-lg border border-[#262523] bg-[#0C0C0B] p-2.5 col-span-2">
                        <div className="text-[10px] text-[#9B968E]">Course Coordinator</div>
                        <div className="text-xs font-medium text-[#F3F1EC] mt-0.5 truncate">
                          {handoutDetail.coordinator}
                        </div>
                      </div>
                    )}
                  </div>

                  {handoutDetail.instructors && (
                    <div className="rounded-lg border border-[#262523] bg-[#0C0C0B] p-3">
                      <div className="text-[11px] text-[#9B968E]">Team of Instructors</div>
                      <div className="mt-1 text-xs text-[#F3F1EC] leading-relaxed">
                        {handoutDetail.instructors}
                      </div>
                    </div>
                  )}

                  {/* Course Outcomes */}
                  {handoutDetail.course_outcomes && handoutDetail.course_outcomes.length > 0 && (
                    <div>
                      <h4 className="font-display text-xs font-semibold text-[#F3F1EC] mb-2 uppercase tracking-wider text-[#D97736]">
                        Course Outcomes (CO)
                      </h4>
                      <div className="space-y-2">
                        {handoutDetail.course_outcomes.map((coItem, idx) => (
                          <div
                            key={idx}
                            className="rounded-lg border border-[#262523] bg-[#0C0C0B] p-3 space-y-1"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono text-xs font-semibold text-[#D97736]">
                                {coItem.co}
                              </span>
                              {coItem.btl && (
                                <span className="rounded bg-[#1C1B1A] px-2 py-0.5 font-mono text-[10px] text-[#4CC38A]">
                                  BTL {coItem.btl}
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-[#F3F1EC] leading-relaxed">
                              {coItem.description}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Syllabus */}
                  {handoutDetail.syllabus && (
                    <div>
                      <h4 className="font-display text-xs font-semibold text-[#F3F1EC] mb-2 uppercase tracking-wider text-[#D97736]">
                        Detailed Syllabus
                      </h4>
                      <div className="rounded-lg border border-[#262523] bg-[#0C0C0B] p-4 text-xs leading-relaxed text-[#F3F1EC] whitespace-pre-line">
                        {handoutDetail.syllabus}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Demo fallback */}
              {!handoutLoading && !handoutDetail && activeHandout.handout_summary && (
                <div className="space-y-2">
                  {activeHandout.handout_summary.map((line, idx) => (
                    <div
                      key={idx}
                      className="rounded-lg border border-[#262523] bg-[#0C0C0B] p-3 text-xs leading-relaxed text-[#F3F1EC]"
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
                  <p className="text-xs text-[#9B968E] text-center py-6">
                    Handout syllabus details could not be parsed. Click &quot;KLERP&quot; in the header to view directly.
                  </p>
                )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
