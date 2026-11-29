import React, { useState, useMemo, useEffect } from "react";
import { motion } from "framer-motion";
import {
  MapPin,
  FileText,
  Search,
  ExternalLink,
  BookOpen,
  Filter,
  CheckCircle2,
  Clock,
  Sparkles,
  Layers,
  ChevronRight,
  Eye,
  EyeOff,
  RefreshCw,
  AlertCircle,
} from "lucide-react";
import type {
  AnswerScriptItem,
  ExamsResponse,
  QpComponentItem,
  QpCourseItem,
  QpListResponse,
  QpOptionsResponse,
} from "@/lib/types";
import { BookletViewerModal } from "@/components/BookletViewerModal";
import { QuestionPaperModal } from "@/components/QuestionPaperModal";
import { api } from "@/lib/api";

interface ExamsPageProps {
  exams: ExamsResponse | null;
  loading: boolean;
  isDemo?: boolean;
}

type ExamTab = "seating" | "results" | "scripts" | "online";

export const ExamsPage: React.FC<ExamsPageProps> = ({ exams, loading, isDemo = false }) => {
  const [tab, setTab] = useState<ExamTab>("seating");

  // Filter state for In-Sem Answer Scripts
  const [scriptExamFilter, setScriptExamFilter] = useState<string>("ALL");
  const [scriptSearch, setScriptSearch] = useState<string>("");

  // Booklet modal state
  const [activeBooklet, setActiveBooklet] = useState<{
    bookletUrl: string;
    courseCode: string;
    courseName: string;
    examName: string;
    revaluationAvailable?: boolean;
    revaluationUrl?: string;
  } | null>(null);

  // Question Papers Archive State
  const [qpOptions, setQpOptions] = useState<QpOptionsResponse | null>(null);
  const [qpYear, setQpYear] = useState<string>("29"); // 2026-2027 default
  const [qpSem, setQpSem] = useState<string>("1"); // Odd Sem default
  const [qpExamType, setQpExamType] = useState<string>("1"); // Regular default
  const [qpCourses, setQpCourses] = useState<QpCourseItem[]>([]);
  const [qpCourseId, setQpCourseId] = useState<string>("");
  const [qpList, setQpList] = useState<QpListResponse | null>(null);
  const [qpLoading, setQpLoading] = useState<boolean>(false);
  const [hideUnassigned, setHideUnassigned] = useState<boolean>(true);

  // Question Paper Reader Modal State
  const [activeQp, setActiveQp] = useState<{
    qpUrl: string;
    courseCode: string;
    courseName: string;
    examName: string;
    setNo?: number | null;
  } | null>(null);

  // Fetch QP Options when switching to Question Papers tab
  useEffect(() => {
    if (tab !== "online") return;
    if (!qpOptions) {
      api.qpOptions(isDemo).then((opts) => {
        setQpOptions(opts);
        if (opts.academic_years.length > 0 && !qpYear) {
          setQpYear(opts.academic_years[opts.academic_years.length - 1].id);
        }
      });
    }
  }, [tab, qpOptions, isDemo, qpYear]);

  // Fetch QP Courses whenever Year, Sem, or ExamType changes
  useEffect(() => {
    if (tab !== "online" || !qpYear || !qpSem) return;

    let isMounted = true;
    api.qpCourses(qpYear, qpSem, qpExamType, isDemo).then((courses) => {
      if (!isMounted) return;
      setQpCourses(courses);
      if (courses.length > 0) {
        setQpCourseId(courses[0].id);
      } else {
        setQpCourseId("");
        setQpList(null);
      }
    });

    return () => {
      isMounted = false;
    };
  }, [tab, qpYear, qpSem, qpExamType, isDemo]);

  // Fetch QP Components whenever Course is chosen
  useEffect(() => {
    if (tab !== "online" || !qpYear || !qpSem || !qpCourseId) return;

    let isMounted = true;
    setQpLoading(true);
    api
      .qpList(qpYear, qpSem, qpCourseId, qpExamType, isDemo)
      .then((data) => {
        if (!isMounted) return;
        setQpList(data);
        setQpLoading(false);
      })
      .catch(() => {
        if (!isMounted) return;
        setQpLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [tab, qpYear, qpSem, qpCourseId, qpExamType, isDemo]);

  if (loading && !exams) {
    return (
      <div className="rounded-xl border border-hairline bg-surface-1 p-8 text-xs font-mono text-ink-secondary">
        Loading exam section data...
      </div>
    );
  }

  const tabs: { id: ExamTab; label: string; count: number }[] = [
    { id: "seating", label: "Exam Seating Room", count: exams?.seating.length || 0 },
    { id: "results", label: "End Exam Results", count: exams?.end_results.length || 0 },
    { id: "scripts", label: "In-Sem Answer Scripts", count: exams?.answer_scripts.length || 0 },
    { id: "online", label: "Question Papers", count: qpList?.components.filter((c) => c.assigned).length || exams?.online_exams.length || 0 },
  ];

  // Distinct exam types in answer scripts (e.g. SEM-EXAM1, SEM-EXAM2)
  const availableExamTypes = useMemo(() => {
    if (!exams?.answer_scripts) return [];
    const set = new Set<string>();
    exams.answer_scripts.forEach((s) => {
      const ex = s.exam || s["Exam"] || "";
      if (ex) set.add(ex);
    });
    return Array.from(set).sort();
  }, [exams?.answer_scripts]);

  // Filtered answer scripts
  const filteredScripts = useMemo(() => {
    if (!exams?.answer_scripts) return [];
    return exams.answer_scripts.filter((item) => {
      const ex = (item.exam || item["Exam"] || "").toUpperCase();
      if (scriptExamFilter !== "ALL" && ex !== scriptExamFilter.toUpperCase()) {
        return false;
      }
      if (scriptSearch.trim()) {
        const query = scriptSearch.toLowerCase();
        const code = (item.course_code || item["Course Code"] || "").toLowerCase();
        const name = (item.course_name || item["Course Name"] || item["COurse Name"] || "").toLowerCase();
        if (!code.includes(query) && !name.includes(query)) {
          return false;
        }
      }
      return true;
    });
  }, [exams?.answer_scripts, scriptExamFilter, scriptSearch]);

  const rawRows =
    tab === "seating"
      ? exams?.seating || []
      : tab === "results"
        ? exams?.end_results || []
        : tab === "scripts"
          ? filteredScripts
          : exams?.online_exams || [];

  const genericColumns = useMemo(() => {
    if (rawRows.length === 0) return [];
    return Object.keys(rawRows[0]).filter(
      (k) =>
        !k.endsWith("_href") &&
        !k.startsWith("_") &&
        ![
          "booklet_url",
          "revaluation_available",
          "revaluation_url",
          "course_code",
          "course_name",
          "academic_year",
          "semester",
          "study_year",
          "type",
          "exam",
          "eval_no",
          "COurse Name", // Filter out KLERP typo in raw table that causes duplicate column
          "View Booklet", // Handled with dedicated interactive action buttons
        ].includes(k)
    );
  }, [rawRows]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 pb-4 border-b border-hairline">
        <div>
          <div className="font-mono text-[10px] uppercase tracking-widest text-ink-muted">
            Examination Cell
          </div>
          <h1 className="mt-1 font-display text-2xl lg:text-3xl font-bold tracking-tight text-ink-primary">
            Exam Section
          </h1>
        </div>
        <span className="text-xs text-ink-secondary">
          Seating plan, end-semester results, evaluated scripts &amp; question papers archive
        </span>
      </div>

      {/* Highlighted Upcoming Exam Seating Banner */}
      {exams?.seating &&
        exams.seating.length > 0 &&
        (() => {
          const first = exams.seating[0];
          const code = first["Course Code"] || first["course_code"] || first["col_6"] || "";
          const name = first["Course Name"] || first["course_name"] || "";
          const date = first["Exam Date"] || first["Date"] || first["col_2"] || "";
          const slot = (
            first["Exam Slot"] ||
            first["Session"] ||
            first["col_4"] ||
            ""
          ).toUpperCase();
          const type = first["Exam Type"] || first["col_3"] || "";
          const room = first["Room No"] || first["Room"] || first["col_7"] || "";
          return (
            <div className="rounded-xl border border-brass/40 bg-brass/10 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="rounded-lg bg-brass p-2.5 text-canvas shrink-0">
                  <MapPin className="h-5 w-5" />
                </div>
                <div>
                  <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-brass">
                    Upcoming Exam Seating
                  </div>
                  <div className="mt-0.5 font-display text-lg font-bold text-ink-primary">
                    {code} {name ? `— ${name}` : ""}
                  </div>
                  <div className="mt-0.5 text-xs text-ink-secondary font-mono tabular-nums">
                    {date} {slot ? `· Slot: ${slot}` : ""} {type ? `(${type})` : ""}
                  </div>
                </div>
              </div>
              <div className="rounded-lg border border-brass/40 bg-canvas px-4 py-2.5 text-right font-mono">
                <div className="text-[10px] uppercase tracking-wider text-ink-muted">
                  {type || "Allotted Room"}
                </div>
                <div className="text-lg font-bold text-ink-primary tabular-nums">
                  Room {room}
                </div>
              </div>
            </div>
          );
        })()}

      {/* Animated 4-Tab Switcher */}
      <div className="inline-flex flex-wrap rounded-xl border border-hairline bg-surface-1 p-1 gap-1">
        {tabs.map((t) => {
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`relative rounded-lg px-3.5 py-2 text-xs font-medium transition-colors ${
                active ? "text-canvas font-semibold" : "text-ink-secondary hover:text-ink-primary"
              }`}
            >
              {active && (
                <motion.span
                  layoutId="exam-tab-pill"
                  transition={{ type: "spring", stiffness: 420, damping: 34 }}
                  className="absolute inset-0 rounded-lg bg-emerald"
                />
              )}
              <span className="relative z-10">
                {t.label} <span className="ml-1 font-mono opacity-80">({t.count})</span>
              </span>
            </button>
          );
        })}
      </div>

      {/* Tab Specific Content */}
      {tab === "scripts" ? (
        <div className="space-y-4">
          {/* Answer Scripts Filter Controls */}
          <div className="rounded-xl border border-hairline bg-surface-1 p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-xs font-mono text-ink-muted mr-1">Filter Exam:</span>
              <button
                onClick={() => setScriptExamFilter("ALL")}
                className={`px-2.5 py-1 rounded text-xs font-medium border transition-colors ${
                  scriptExamFilter === "ALL"
                    ? "bg-emerald text-canvas border-emerald"
                    : "bg-surface-2 text-ink-secondary border-hairline hover:text-ink-primary"
                }`}
              >
                All Exams ({exams?.answer_scripts?.length || 0})
              </button>
              {availableExamTypes.map((ex) => (
                <button
                  key={ex}
                  onClick={() => setScriptExamFilter(ex)}
                  className={`px-2.5 py-1 rounded text-xs font-mono border transition-colors ${
                    scriptExamFilter === ex
                      ? "bg-emerald text-canvas border-emerald"
                      : "bg-surface-2 text-ink-secondary border-hairline hover:text-ink-primary"
                  }`}
                >
                  {ex}
                </button>
              ))}
            </div>

            <div className="relative w-full md:w-72">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-ink-muted" />
              <input
                type="text"
                placeholder="Search subject code or name..."
                value={scriptSearch}
                onChange={(e) => setScriptSearch(e.target.value)}
                className="w-full rounded-lg border border-hairline bg-surface-2 pl-9 pr-3 py-1.5 text-xs text-ink-primary placeholder:text-ink-muted focus:border-emerald/60 focus:outline-none"
              />
            </div>
          </div>

          {/* Answer Scripts List */}
          <div className="rounded-xl border border-hairline bg-surface-1 overflow-hidden">
            {filteredScripts.length === 0 ? (
              <div className="p-12 text-center space-y-2">
                <FileText className="mx-auto h-8 w-8 text-ink-muted" />
                <div className="text-sm font-medium text-ink-primary">No evaluated answer scripts found</div>
                <div className="text-xs text-ink-muted">
                  Try clearing the search query or selecting a different exam filter.
                </div>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-hairline bg-surface-2 text-ink-muted font-mono uppercase text-[10px]">
                      <th className="px-4 py-3 font-medium">Course</th>
                      <th className="px-4 py-3 font-medium">Exam &amp; Term</th>
                      <th className="px-4 py-3 font-medium">Type</th>
                      <th className="px-4 py-3 font-medium text-right">Evaluated Script</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-hairline">
                    {filteredScripts.map((item, idx) => {
                      const code = item.course_code || item["Course Code"] || `COURSE-${idx + 1}`;
                      const name =
                        item.course_name ||
                        item["Course Name"] ||
                        item["COurse Name"] ||
                        "Course Module";
                      const examTitle = item.exam || item["Exam"] || "In Sem Exam";
                      const term = `${item.academic_year || item["Academic Year"] || ""} ${
                        item.semester || item["Semester"] || ""
                      }`.trim();
                      const bookletUrl =
                        item.booklet_url && item.booklet_url !== "null"
                          ? item.booklet_url
                          : item["View Booklet_href"] && !item["View Booklet_href"].includes("BookletApply")
                            ? item["View Booklet_href"]
                            : "";
                      const hasBooklet = Boolean(
                        bookletUrl &&
                          (bookletUrl.includes("view_my_booklet") ||
                            bookletUrl.includes("download_script") ||
                            bookletUrl.startsWith("#demo") ||
                            bookletUrl.startsWith("http") ||
                            bookletUrl.startsWith("/"))
                      );
                      const revalAvailable = Boolean(item.revaluation_available);
                      const revalUrl = item.revaluation_url || "";

                      return (
                        <tr key={idx} className="hover:bg-surface-2/60 transition-colors">
                          <td className="px-4 py-3.5">
                            <div className="font-mono font-bold text-ink-primary">{code}</div>
                            <div className="text-ink-secondary text-[11px] truncate max-w-sm mt-0.5">
                              {name}
                            </div>
                          </td>

                          <td className="px-4 py-3.5 font-mono">
                            <span className="inline-flex items-center rounded-md border border-hairline bg-surface-2 px-2 py-0.5 text-[11px] font-semibold text-brass">
                              {examTitle}
                            </span>
                            {term && (
                              <div className="text-ink-muted text-[10px] mt-1">{term}</div>
                            )}
                          </td>

                          <td className="px-4 py-3.5 font-mono text-ink-muted text-[11px]">
                            {item.type || item["Type"] || "sem-in"}
                          </td>

                          <td className="px-4 py-3.5 text-right">
                            <div className="inline-flex items-center gap-2">
                              {revalAvailable && (
                                <a
                                  href={
                                    revalUrl && !revalUrl.startsWith("#")
                                      ? revalUrl.startsWith("http")
                                        ? revalUrl
                                        : `https://newerp.kluniversity.in/${revalUrl.replace(/^\//, "")}`
                                      : "https://newerp.kluniversity.in/index.php?r=studentinfo%2Fstudentendexamresult%2Fview_my_answer_scripts"
                                  }
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  title="Apply Revaluation on official KLERP portal (Strictly read-only)"
                                  className="inline-flex items-center gap-1 rounded-lg border border-brass/40 bg-brass/10 px-2.5 py-1.5 text-[11px] font-medium text-brass hover:bg-brass/20 transition-colors"
                                >
                                  <span>Reval</span>
                                  <ExternalLink className="h-3 w-3" />
                                </a>
                              )}

                              {hasBooklet ? (
                                <button
                                  onClick={() =>
                                    setActiveBooklet({
                                      bookletUrl,
                                      courseCode: code,
                                      courseName: name,
                                      examName: examTitle,
                                      revaluationAvailable: revalAvailable,
                                      revaluationUrl: revalUrl,
                                    })
                                  }
                                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald/50 bg-emerald/15 px-3 py-1.5 font-mono text-xs font-semibold text-emerald hover:bg-emerald/25 hover:border-emerald transition-colors shadow-sm"
                                >
                                  <FileText className="h-3.5 w-3.5" />
                                  <span>View Booklet</span>
                                </button>
                              ) : (
                                <span className="inline-flex items-center gap-1 rounded-lg border border-hairline bg-surface-2 px-2.5 py-1 text-[11px] font-mono text-ink-muted">
                                  <Clock className="h-3 w-3" />
                                  <span>Pending Scan</span>
                                </span>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      ) : tab === "online" ? (
        /* Question Papers Archive Tab */
        <div className="space-y-5">
          {/* Smart Filter Bar for QP Info */}
          <div className="rounded-xl border border-hairline bg-surface-1 p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-hairline">
              <div>
                <h3 className="font-display text-base font-bold text-ink-primary flex items-center gap-2">
                  <BookOpen className="h-4 w-4 text-brass" />
                  <span>Student QP Info &amp; Paper Vault</span>
                </h3>
                <p className="text-xs text-ink-secondary mt-0.5">
                  Select Academic Year, Semester, and Course to browse official examination question papers.
                </p>
              </div>

              {/* Hide Unassigned Sets Toggle */}
              <button
                onClick={() => setHideUnassigned((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                  hideUnassigned
                    ? "bg-brass/15 text-brass border-brass/40"
                    : "bg-surface-2 text-ink-secondary border-hairline hover:text-ink-primary"
                }`}
                title="Toggle unassigned formative components (ALM, Tutorial, HA)"
              >
                {hideUnassigned ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                <span>{hideUnassigned ? "Hiding Unassigned Sets" : "Showing All Components"}</span>
              </button>
            </div>

            {/* Dropdown Filters Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {/* Academic Year */}
              <div className="space-y-1">
                <label className="text-[11px] font-mono uppercase tracking-wider text-ink-muted">
                  Academic Year
                </label>
                <select
                  value={qpYear}
                  onChange={(e) => setQpYear(e.target.value)}
                  className="w-full rounded-lg border border-hairline bg-surface-2 px-3 py-2 text-xs font-mono text-ink-primary focus:border-brass/60 focus:outline-none"
                >
                  {(qpOptions?.academic_years || [
                    { id: "29", label: "2026-2027" },
                    { id: "19", label: "2025-2026" },
                    { id: "16", label: "2024-2025" },
                  ]).map((y) => (
                    <option key={y.id} value={y.id}>
                      {y.label}
                    </option>
                  ))}
                </select>
              </div>

              {/* Semester */}
              <div className="space-y-1">
                <label className="text-[11px] font-mono uppercase tracking-wider text-ink-muted">
                  Semester
                </label>
                <select
                  value={qpSem}
                  onChange={(e) => setQpSem(e.target.value)}
                  className="w-full rounded-lg border border-hairline bg-surface-2 px-3 py-2 text-xs font-mono text-ink-primary focus:border-brass/60 focus:outline-none"
                >
                  {(qpOptions?.semesters || [
                    { id: "1", label: "Odd Sem" },
                    { id: "2", label: "Even Sem" },
                    { id: "3", label: "Summer Term" },
                  ]).map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </div>

              {/* Regularity */}
              <div className="space-y-1">
                <label className="text-[11px] font-mono uppercase tracking-wider text-ink-muted">
                  Exam Regularity
                </label>
                <select
                  value={qpExamType}
                  onChange={(e) => setQpExamType(e.target.value)}
                  className="w-full rounded-lg border border-hairline bg-surface-2 px-3 py-2 text-xs font-mono text-ink-primary focus:border-brass/60 focus:outline-none"
                >
                  {(qpOptions?.exam_types || [
                    { id: "1", label: "Regular" },
                    { id: "2", label: "Supply" },
                    { id: "21", label: "Makeup Test" },
                  ]).map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.label}
                    </option>
                  ))}
                </select>
              </div>

              {/* Course */}
              <div className="space-y-1">
                <label className="text-[11px] font-mono uppercase tracking-wider text-ink-muted">
                  Enrolled Course
                </label>
                <select
                  value={qpCourseId}
                  onChange={(e) => setQpCourseId(e.target.value)}
                  disabled={qpCourses.length === 0}
                  className="w-full rounded-lg border border-hairline bg-surface-2 px-3 py-2 text-xs font-mono text-ink-primary focus:border-brass/60 focus:outline-none disabled:opacity-50"
                >
                  {qpCourses.length === 0 ? (
                    <option value="">No courses available</option>
                  ) : (
                    qpCourses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.code ? `${c.code} - ${c.name}` : c.label}
                      </option>
                    ))
                  )}
                </select>
              </div>
            </div>
          </div>

          {/* Question Papers List */}
          <div className="space-y-3">
            {qpLoading ? (
              <div className="rounded-xl border border-hairline bg-surface-1 p-12 text-center space-y-3">
                <div className="h-7 w-7 animate-spin rounded-full border-2 border-brass border-t-transparent mx-auto" />
                <div className="text-xs font-mono text-ink-secondary">
                  Fetching question papers for selected course...
                </div>
              </div>
            ) : !qpList || qpList.components.length === 0 ? (
              <div className="rounded-xl border border-hairline bg-surface-1 p-12 text-center space-y-2">
                <FileText className="mx-auto h-8 w-8 text-ink-muted" />
                <div className="text-sm font-medium text-ink-primary">No question papers listed</div>
                <div className="text-xs text-ink-muted">
                  Choose an enrolled course above to view its question papers and assigned sets.
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                {qpList.components
                  .filter((comp) => (hideUnassigned ? comp.assigned : true))
                  .map((comp, idx) => (
                    <div
                      key={idx}
                      className={`rounded-xl border p-4 sm:p-5 transition-colors flex flex-col md:flex-row md:items-center justify-between gap-4 ${
                        comp.assigned
                          ? "bg-surface-1 border-hairline hover:border-brass/40 shadow-sm"
                          : "bg-surface-2/40 border-hairline/60 opacity-70"
                      }`}
                    >
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h4 className="font-display text-base font-bold text-ink-primary">
                            {comp.exam}
                          </h4>
                          <span className="rounded bg-surface-2 px-2 py-0.5 font-mono text-[11px] text-ink-muted border border-hairline">
                            {comp.type}
                          </span>
                          <span className="rounded bg-surface-2 px-2 py-0.5 font-mono text-[11px] text-ink-muted border border-hairline">
                            {comp.mode}
                          </span>
                          {comp.set_no !== null && (
                            <span className="rounded bg-brass/10 px-2 py-0.5 font-mono text-xs font-bold text-brass border border-brass/30">
                              Set {comp.set_no}
                            </span>
                          )}
                        </div>

                        {/* Questions list tags if assigned */}
                        {comp.assigned && comp.question_codes.length > 0 ? (
                          <div className="flex items-center gap-1.5 flex-wrap pt-1">
                            <span className="text-[11px] font-mono text-ink-muted">
                              {comp.question_codes.length} Questions:
                            </span>
                            <div className="flex items-center gap-1 flex-wrap">
                              {comp.question_codes.slice(0, 8).map((code) => (
                                <span
                                  key={code}
                                  className="rounded bg-surface-2 px-1.5 py-0.2 font-mono text-[10px] text-ink-secondary border border-hairline"
                                >
                                  {code}
                                </span>
                              ))}
                              {comp.question_codes.length > 8 && (
                                <span className="text-[10px] font-mono text-ink-muted">
                                  +{comp.question_codes.length - 8} more
                                </span>
                              )}
                            </div>
                          </div>
                        ) : (
                          <div className="text-xs font-mono text-ink-muted">
                            {comp.raw_questions_label || "No Set is Assigned"}
                          </div>
                        )}
                      </div>

                      {/* Action Button */}
                      <div className="shrink-0 flex items-center gap-2">
                        {comp.assigned && comp.qp_url ? (
                          <button
                            onClick={() =>
                              setActiveQp({
                                qpUrl: comp.qp_url!,
                                courseCode: qpList.course_code,
                                courseName: qpList.course_name,
                                examName: comp.exam,
                                setNo: comp.set_no,
                              })
                            }
                            className="inline-flex items-center gap-1.5 rounded-lg border border-brass/50 bg-brass/15 px-3.5 py-2 font-mono text-xs font-bold text-brass hover:bg-brass/25 hover:border-brass transition-colors shadow-sm"
                          >
                            <BookOpen className="h-4 w-4" />
                            <span>Open Question Paper</span>
                          </button>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-lg border border-hairline bg-surface-2 px-3 py-1.5 text-xs font-mono text-ink-muted">
                            <Clock className="h-3.5 w-3.5" />
                            <span>Unassigned Set</span>
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
              </div>
            )}
          </div>
        </div>
      ) : (
        /* Generic Table for Seating and End Exam Results */
        <div className="rounded-xl border border-hairline bg-surface-1 overflow-hidden">
          {rawRows.length === 0 ? (
            <div className="p-8 text-center text-xs text-ink-muted">
              No records found for this exam section tab.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-hairline bg-surface-2 text-ink-muted font-mono uppercase text-[10px]">
                    {genericColumns.map((col) => (
                      <th key={col} className="px-4 py-3 font-medium whitespace-nowrap">
                        {col}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-hairline">
                  {rawRows.map((row, rIdx) => (
                    <tr key={rIdx} className="hover:bg-surface-2/60 transition-colors">
                      {genericColumns.map((col) => (
                        <td
                          key={col}
                          className="px-4 py-3 font-mono text-ink-primary tabular-nums"
                        >
                          {row[col]}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Answer Script Booklet Viewer Modal */}
      {activeBooklet && (
        <BookletViewerModal
          isOpen={!!activeBooklet}
          onClose={() => setActiveBooklet(null)}
          bookletUrl={activeBooklet.bookletUrl}
          courseCode={activeBooklet.courseCode}
          courseName={activeBooklet.courseName}
          examName={activeBooklet.examName}
          revaluationAvailable={activeBooklet.revaluationAvailable}
          revaluationUrl={activeBooklet.revaluationUrl}
          isDemo={isDemo}
        />
      )}

      {/* Question Paper Reader Modal */}
      {activeQp && (
        <QuestionPaperModal
          isOpen={!!activeQp}
          onClose={() => setActiveQp(null)}
          qpUrl={activeQp.qpUrl}
          courseCode={activeQp.courseCode}
          courseName={activeQp.courseName}
          examName={activeQp.examName}
          setNo={activeQp.setNo}
          isDemo={isDemo}
        />
      )}
    </div>
  );
};
