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
  Layers,
  ChevronRight,
  Eye,
  EyeOff,
  RefreshCw,
  AlertCircle,
  Award,
  Calendar,
  Check,
  Copy,
  GraduationCap,
} from "lucide-react";
import { usePrivacy } from "@/context/PrivacyContext";
import {
  copyToClipboard,
  formatResultsCgpaWhatsApp,
  formatSeatingWhatsApp,
} from "@/lib/whatsappCopy";
import { readableName } from "@/lib/text";
import type {
  AnswerScriptItem,
  ExamsResponse,
  QpComponentItem,
  QpCourseItem,
  QpListResponse,
  QpOptionsResponse,
  TermOptionsBundle,
} from "@/lib/types";
import { BookletViewerModal } from "@/components/BookletViewerModal";
import { QuestionPaperModal } from "@/components/QuestionPaperModal";
import { api } from "@/lib/api";
import { getEarlierTerms, studentYears } from "@/lib/terms";
import { pickNextSeat, sortSeating } from "@/lib/examSeating";
import { getIstTodayIso } from "@/lib/semesterEngine";

interface ExamsPageProps {
  exams: ExamsResponse | null;
  loading: boolean;
  isDemo?: boolean;
  yearId?: string;
  semId?: string;
  termOptions?: TermOptionsBundle;
  onTermChange?: (yearId: string, semId: string) => void;
}

type ExamTab = "seating" | "results" | "scripts" | "online";

export const ExamsPage: React.FC<ExamsPageProps> = ({
  exams,
  loading,
  isDemo = false,
  yearId = "",
  semId = "",
  termOptions,
  onTermChange,
}) => {
  const [tab, setTab] = useState<ExamTab>("seating");

  // Filter state for Answer scripts
  const [scriptExamFilter, setScriptExamFilter] = useState<string>("ALL");
  const [scriptSearch, setScriptSearch] = useState<string>("");

  // Search state for End Exam Results & Seating
  const [resultsSearch, setResultsSearch] = useState<string>("");
  const [seatingSearch, setSeatingSearch] = useState<string>("");
  const [copiedWaKey, setCopiedWaKey] = useState<string | null>(null);
  const { privacyBlur } = usePrivacy();

  const handleCopyWa = async (key: string, text: string) => {
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopiedWaKey(key);
      setTimeout(() => setCopiedWaKey(null), 2000);
    }
  };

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
  const [qpYear, setQpYear] = useState<string>(yearId);
  const [qpSem, setQpSem] = useState<string>(semId);
  const [qpExamType, setQpExamType] = useState<string>("1"); // Regular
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
      }).catch(() => {
        // The term lists of the page are used instead
      });
    }
  }, [tab, qpOptions, isDemo]);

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
    }).catch(() => {
      if (!isMounted) return;
      setQpCourses([]);
      setQpCourseId("");
      setQpList(null);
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

  const tabs: { id: ExamTab; label: string; count: number }[] = [
    { id: "seating", label: "Seating", count: exams?.seating.length || 0 },
    { id: "results", label: "Results", count: exams?.end_results.length || 0 },
    { id: "scripts", label: "Answer scripts", count: exams?.answer_scripts.length || 0 },
    { id: "online", label: "Question papers", count: qpList?.components.filter((c) => c.assigned).length || exams?.online_exams.length || 0 },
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

  // Filtered End Exam Results
  const filteredResults = useMemo(() => {
    if (!exams?.end_results) return [];
    if (!resultsSearch.trim()) return exams.end_results;
    const query = resultsSearch.toLowerCase().trim();
    return exams.end_results.filter((item) => {
      const code = (item.course_code || item["Course Code"] || "").toLowerCase();
      const name = (item.course_name || item["Course Name"] || "").toLowerCase();
      const grade = (item.grade || item["Grade"] || "").toLowerCase();
      return code.includes(query) || name.includes(query) || grade.includes(query);
    });
  }, [exams?.end_results, resultsSearch]);

  // Results KPI summary
  const resultsSummary = useMemo(() => {
    const list = exams?.end_results || [];
    let totalCredits = 0;
    let passedCount = 0;
    list.forEach((r) => {
      const c = parseFloat(r.credits || r["Credits"] || "0");
      if (!isNaN(c)) totalCredits += c;
      const prom = (r.promotion || r["Promotion"] || "").toUpperCase();
      const gr = (r.grade || r["Grade"] || "").toUpperCase();
      if (prom === "P" || prom === "PASS" || (gr && gr !== "F" && gr !== "FAIL")) {
        passedCount++;
      }
    });
    return {
      totalCourses: list.length,
      totalCredits: totalCredits.toFixed(1).replace(/\.0$/, ""),
      passedCount,
    };
  }, [exams?.end_results]);

  const todayIso = getIstTodayIso();
  const sortedSeating = useMemo(
    () => sortSeating(exams?.seating || [], todayIso),
    [exams?.seating, todayIso]
  );

  const filteredSeating = useMemo(() => {
    const q = seatingSearch.trim().toLowerCase();
    if (!q) return sortedSeating;
    return sortedSeating.filter((row) => {
      const code = (row.course_code || row["Course Code"] || row["col_6"] || "").toLowerCase();
      const name = (row.course_name || row["Course Name"] || "").toLowerCase();
      const room = (row.room_no || row["Room No"] || row["Room"] || row["col_7"] || "").toLowerCase();
      const seat = (row.seat_no || row["Seat No"] || row["Bench"] || "").toLowerCase();
      const date = (row.exam_date || row["Exam Date"] || row["Date"] || row["col_2"] || "").toLowerCase();
      const type = (row.exam_type || row["Exam Type"] || row["col_3"] || "").toLowerCase();
      return (
        code.includes(q) ||
        name.includes(q) ||
        room.includes(q) ||
        seat.includes(q) ||
        date.includes(q) ||
        type.includes(q)
      );
    });
  }, [sortedSeating, seatingSearch]);

  // Active Year and Semester labels
  const currentYearLabel = useMemo(() => {
    if (!yearId) return "";
    const found = termOptions?.academic_years.find((y) => y.id === yearId);
    if (found) return found.label;
    const foundOpt = exams?.end_results_options?.academic_years.find((y) => y.id === yearId);
    return foundOpt ? foundOpt.label : yearId;
  }, [yearId, termOptions, exams?.end_results_options]);

  const currentSemLabel = useMemo(() => {
    if (!semId) return "";
    const found = termOptions?.semesters.find((s) => s.id === semId);
    if (found) return found.label;
    const foundOpt = exams?.end_results_options?.semesters.find((s) => s.id === semId);
    return foundOpt ? foundOpt.label : semId === "1" ? "Odd Sem" : semId === "2" ? "Even Sem" : semId;
  }, [semId, termOptions, exams?.end_results_options]);

  const rawRows =
    tab === "seating"
      ? exams?.seating || []
      : tab === "results"
        ? filteredResults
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
          "detail_url",
          "uni_id",
          "student_name",
          "grade",
          "grade_point",
          "credits",
          "promotion",
          "s_no",
        ].includes(k)
    );
  }, [rawRows]);

  if (loading && !exams) {
    return (
      <div className="rounded-xl border border-hairline bg-surface-1 p-8 text-xs tabular-nums text-ink-secondary">
        Loading exam section data...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 pb-4 border-b border-hairline">
        <div>
          <h1 className="text-2xl font-semibold text-ink-primary md:text-3xl">Exams</h1>
        </div>
        <span className="text-xs text-ink-secondary">
          Seats, results, answer scripts and question papers
        </span>
      </div>

      {/* Highlighted Exam Seating Banner (Upcoming if >= today, else subtle Last Exam Seating) */}
      {sortedSeating.length > 0 &&
        (() => {
          const { row, isUpcoming } = pickNextSeat(sortedSeating, todayIso);
          const first = row || sortedSeating[0];
          const code = first.course_code || first["Course Code"] || first["col_6"] || "";
          const name = first.course_name || first["Course Name"] || "";
          const date = first.exam_date || first["Exam Date"] || first["Date"] || first["col_2"] || "";
          const slot = (
            first.slot ||
            first["Exam Slot"] ||
            first["Session"] ||
            first["col_4"] ||
            ""
          ).toUpperCase();
          const type = first.exam_type || first["Exam Type"] || first["col_3"] || "";
          const room = first.room_no || first["Room No"] || first["Room"] || first["col_7"] || "";
          const seat = first.seat_no || first["Seat No"] || first["Bench"] || "";

          return (
            <div
              className={`rounded-xl border p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                isUpcoming
                  ? "border-status-warn/40 bg-status-warn/10"
                  : "border-hairline bg-surface-1"
              }`}
            >
              <div className="flex items-start gap-3">
                <div
                  className={`rounded-lg p-2.5 shrink-0 ${
                    isUpcoming
                      ? "bg-status-warn text-canvas"
                      : "bg-surface-2 text-ink-secondary border border-hairline"
                  }`}
                >
                  <MapPin className="h-5 w-5" />
                </div>
                <div>
                  <div
                    className={`tabular-nums text-xs font-semibold ${
                      isUpcoming ? "text-status-warn" : "text-ink-muted"
                    }`}
                  >
                    {isUpcoming ? "Next exam" : "Last Exam Seating"}
                  </div>
                  <div className="mt-0.5 text-lg font-bold text-ink-primary">
                    {readableName(name) || code}
                  </div>
                  <div className="mt-0.5 text-xs text-ink-secondary tabular-nums">
                    {date} {slot ? `Slot: ${slot}` : ""} {type ? `(${type})` : ""}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2.5 self-end sm:self-auto">
                <button
                  type="button"
                  onClick={() => handleCopyWa("seating-banner", formatSeatingWhatsApp(first))}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-hairline bg-surface-1 px-3 py-2 tabular-nums text-xs text-ink-primary hover:border-accent/50 transition-all"
                  title="Copy seating details for WhatsApp"
                >
                  {copiedWaKey === "seating-banner" ? (
                    <Check className="h-3.5 w-3.5 text-accent" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  <span>{copiedWaKey === "seating-banner" ? "Copied!" : "WhatsApp"}</span>
                </button>
                <div
                  className={`rounded-lg border px-4 py-2.5 text-right tabular-nums ${
                    isUpcoming ? "border-status-warn/40 bg-canvas" : "border-hairline bg-surface-2"
                  }`}
                >
                  <div className="text-xs text-ink-muted">
                    {type || "Allotted Room"}
                  </div>
                  <div className="text-lg font-bold text-ink-primary tabular-nums">
                    {room ? `Room ${room}` : "—"}
                    {seat ? `, Seat ${seat}` : ""}
                  </div>
                </div>
              </div>
            </div>
          );
        })()}

      {/* Animated 4-Tab Switcher */}
      <div className="flex w-fit max-w-full overflow-x-auto rounded-xl border border-hairline bg-surface-1 p-1 gap-1 [&>button]:shrink-0">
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
                  className="absolute inset-0 rounded-lg bg-accent"
                />
              )}
              <span className="relative z-10">
                {t.label} <span className="ml-1 tabular-nums opacity-80">({t.count})</span>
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
              <span className="text-xs tabular-nums text-ink-muted mr-1">Filter Exam:</span>
              <button
                onClick={() => setScriptExamFilter("ALL")}
                className={`px-2.5 py-1 rounded text-xs font-medium border transition-colors ${
                  scriptExamFilter === "ALL"
                    ? "bg-accent text-accent-fg border-accent"
                    : "bg-surface-2 text-ink-secondary border-hairline hover:text-ink-primary"
                }`}
              >
                All Exams ({exams?.answer_scripts?.length || 0})
              </button>
              {availableExamTypes.map((ex) => (
                <button
                  key={ex}
                  onClick={() => setScriptExamFilter(ex)}
                  className={`px-2.5 py-1 rounded text-xs tabular-nums border transition-colors ${
                    scriptExamFilter === ex
                      ? "bg-accent text-accent-fg border-accent"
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
                className="w-full rounded-lg border border-hairline bg-surface-2 pl-9 pr-3 py-1.5 text-xs text-ink-primary placeholder:text-ink-muted focus:border-accent/60 focus:outline-none"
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
                    <tr className="border-b border-hairline bg-surface-2 text-ink-muted tabular-nums text-xs">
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
                            <div className="tabular-nums font-bold text-ink-primary">{code}</div>
                            <div className="text-ink-secondary text-xs truncate max-w-sm mt-0.5">
                              {readableName(name)}
                            </div>
                          </td>

                          <td className="px-4 py-3.5 tabular-nums">
                            <span className="inline-flex items-center rounded-md border border-hairline bg-surface-2 px-2 py-0.5 text-xs font-semibold text-status-warn">
                              {examTitle}
                            </span>
                            {term && (
                              <div className="text-ink-muted text-xs mt-1">{term}</div>
                            )}
                          </td>

                          <td className="px-4 py-3.5 tabular-nums text-ink-muted text-xs">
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
                                  className="inline-flex items-center gap-1 rounded-lg border border-status-warn/40 bg-status-warn/10 px-2.5 py-1.5 text-xs font-medium text-status-warn hover:bg-status-warn/20 transition-colors"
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
                                  className="inline-flex items-center gap-1.5 rounded-lg border border-accent/50 bg-accent/15 px-3 py-1.5 tabular-nums text-xs font-semibold text-accent hover:bg-accent/25 hover:border-accent transition-colors shadow-sm"
                                >
                                  <FileText className="h-3.5 w-3.5" />
                                  <span>View Booklet</span>
                                </button>
                              ) : (
                                <span className="inline-flex items-center gap-1 rounded-lg border border-hairline bg-surface-2 px-2.5 py-1 text-xs tabular-nums text-ink-muted">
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
                <h3 className="text-base font-bold text-ink-primary flex items-center gap-2">
                  <BookOpen className="h-4 w-4 text-status-warn" />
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
                    ? "bg-status-warn/15 text-status-warn border-status-warn/40"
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
                <label className="text-xs tabular-nums text-ink-muted">
                  Academic Year
                </label>
                <select
                  value={qpYear}
                  onChange={(e) => setQpYear(e.target.value)}
                  className="w-full rounded-lg border border-hairline bg-surface-2 px-3 py-2 text-xs tabular-nums text-ink-primary focus:border-status-warn/60 focus:outline-none"
                >
                  {studentYears(qpOptions?.academic_years || termOptions?.academic_years || [], yearId, 0, qpYear).map((y) => (
                    <option key={y.id} value={y.id}>
                      {y.label}
                    </option>
                  ))}
                </select>
              </div>

              {/* Semester */}
              <div className="space-y-1">
                <label className="text-xs tabular-nums text-ink-muted">
                  Semester
                </label>
                <select
                  value={qpSem}
                  onChange={(e) => setQpSem(e.target.value)}
                  className="w-full rounded-lg border border-hairline bg-surface-2 px-3 py-2 text-xs tabular-nums text-ink-primary focus:border-status-warn/60 focus:outline-none"
                >
                  {(qpOptions?.semesters || termOptions?.semesters || []).map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </div>

              {/* Regularity */}
              <div className="space-y-1">
                <label className="text-xs tabular-nums text-ink-muted">
                  Exam Regularity
                </label>
                <select
                  value={qpExamType}
                  onChange={(e) => setQpExamType(e.target.value)}
                  className="w-full rounded-lg border border-hairline bg-surface-2 px-3 py-2 text-xs tabular-nums text-ink-primary focus:border-status-warn/60 focus:outline-none"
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
                <label className="text-xs tabular-nums text-ink-muted">
                  Enrolled Course
                </label>
                <select
                  value={qpCourseId}
                  onChange={(e) => setQpCourseId(e.target.value)}
                  disabled={qpCourses.length === 0}
                  className="w-full rounded-lg border border-hairline bg-surface-2 px-3 py-2 text-xs tabular-nums text-ink-primary focus:border-status-warn/60 focus:outline-none disabled:opacity-50"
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
                <div className="h-7 w-7 animate-spin rounded-full border-2 border-status-warn border-t-transparent mx-auto" />
                <div className="text-xs tabular-nums text-ink-secondary">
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
                          ? "bg-surface-1 border-hairline hover:border-status-warn/40 shadow-sm"
                          : "bg-surface-2/40 border-hairline/60 opacity-70"
                      }`}
                    >
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h4 className="text-base font-bold text-ink-primary">
                            {comp.exam}
                          </h4>
                          <span className="rounded bg-surface-2 px-2 py-0.5 tabular-nums text-xs text-ink-muted border border-hairline">
                            {comp.type}
                          </span>
                          <span className="rounded bg-surface-2 px-2 py-0.5 tabular-nums text-xs text-ink-muted border border-hairline">
                            {comp.mode}
                          </span>
                          {comp.set_no !== null && (
                            <span className="rounded bg-status-warn/10 px-2 py-0.5 tabular-nums text-xs font-bold text-status-warn border border-status-warn/30">
                              Set {comp.set_no}
                            </span>
                          )}
                        </div>

                        {/* Questions list tags if assigned */}
                        {comp.assigned && comp.question_codes.length > 0 ? (
                          <div className="flex items-center gap-1.5 flex-wrap pt-1">
                            <span className="text-xs tabular-nums text-ink-muted">
                              {comp.question_codes.length} Questions:
                            </span>
                            <div className="flex items-center gap-1 flex-wrap">
                              {comp.question_codes.slice(0, 8).map((code) => (
                                <span
                                  key={code}
                                  className="rounded bg-surface-2 px-1.5 py-0.2 tabular-nums text-xs text-ink-secondary border border-hairline"
                                >
                                  {code}
                                </span>
                              ))}
                              {comp.question_codes.length > 8 && (
                                <span className="text-xs tabular-nums text-ink-muted">
                                  +{comp.question_codes.length - 8} more
                                </span>
                              )}
                            </div>
                          </div>
                        ) : (
                          <div className="text-xs tabular-nums text-ink-muted">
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
                            className="inline-flex items-center gap-1.5 rounded-lg border border-status-warn/50 bg-status-warn/15 px-3.5 py-2 tabular-nums text-xs font-bold text-status-warn hover:bg-status-warn/25 hover:border-status-warn transition-colors shadow-sm"
                          >
                            <BookOpen className="h-4 w-4" />
                            <span>Open Question Paper</span>
                          </button>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-lg border border-hairline bg-surface-2 px-3 py-1.5 text-xs tabular-nums text-ink-muted">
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
      ) : tab === "results" ? (
        /* Dedicated End Exam Results Workspace */
        <div className="space-y-5">
          {/* Term Selector & Search Controls */}
          <div className="rounded-xl border border-hairline bg-surface-1 p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-hairline">
              <div>
                <h3 className="text-base font-bold text-ink-primary flex items-center gap-2">
                  <GraduationCap className="h-4 w-4 text-accent" />
                  <span>End Semester Course Results</span>
                </h3>
                <p className="text-xs text-ink-secondary mt-0.5">
                  Official end-semester course grades, grade points, credits, and promotion status.
                </p>
              </div>

              {/* Active Term Pill */}
              <div className="inline-flex items-center gap-2 rounded-lg border border-accent/30 bg-accent/10 px-3 py-1.5 tabular-nums text-xs text-accent">
                <Calendar className="h-3.5 w-3.5" />
                <span>
                  {currentYearLabel || "Selected Year"} • {currentSemLabel || "Selected Semester"}
                </span>
              </div>
            </div>

            {/* Controls Bar: Year Dropdown, Sem Dropdown, Search Input */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {/* Academic Year */}
              <div className="space-y-1">
                <label className="text-xs tabular-nums text-ink-muted">
                  Academic Year
                </label>
                <select
                  value={yearId}
                  onChange={(e) => onTermChange?.(e.target.value, semId)}
                  className="w-full rounded-lg border border-hairline bg-surface-2 px-3 py-2 text-xs tabular-nums text-ink-primary focus:border-accent/60 focus:outline-none"
                >
                  {(
                    exams?.end_results_options?.academic_years?.length
                      ? exams.end_results_options.academic_years
                      : termOptions?.academic_years || []
                  ).map((y) => (
                    <option key={y.id} value={y.id}>
                      {y.label}
                    </option>
                  ))}
                </select>
              </div>

              {/* Semester */}
              <div className="space-y-1">
                <label className="text-xs tabular-nums text-ink-muted">
                  Semester
                </label>
                <select
                  value={semId}
                  onChange={(e) => onTermChange?.(yearId, e.target.value)}
                  className="w-full rounded-lg border border-hairline bg-surface-2 px-3 py-2 text-xs tabular-nums text-ink-primary focus:border-accent/60 focus:outline-none"
                >
                  {(
                    exams?.end_results_options?.semesters?.length
                      ? exams.end_results_options.semesters
                      : termOptions?.semesters || []
                  ).map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </div>

              {/* Course Search */}
              <div className="space-y-1 lg:col-span-2">
                <label className="text-xs tabular-nums text-ink-muted">
                  Search Course / Grade
                </label>
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-ink-muted" />
                  <input
                    type="text"
                    placeholder="Search by code (e.g. 24EC2106), course name, or grade..."
                    value={resultsSearch}
                    onChange={(e) => setResultsSearch(e.target.value)}
                    className="w-full rounded-lg border border-hairline bg-surface-2 pl-9 pr-3 py-2 text-xs text-ink-primary placeholder:text-ink-muted focus:border-accent/60 focus:outline-none"
                  />
                </div>
              </div>
            </div>

            {/* Term Summary Strip (SGPA, Registered Credits, Obtained Credits, Cumulative) */}
            {(exams?.end_results_summary?.sgpa || exams?.end_results_summary?.registered_credits || (exams?.end_results && exams.end_results.length > 0)) && (
              <div className="pt-3 border-t border-hairline grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-lg border border-accent/30 bg-accent/5 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs tabular-nums text-accent">Semester SGPA</div>
                    <button
                      type="button"
                      onClick={() =>
                        handleCopyWa(
                          "results-wa",
                          formatResultsCgpaWhatsApp({
                            title: `KL End Exam Results (${currentYearLabel}, ${currentSemLabel})`,
                            sgpa: exams?.end_results_summary?.sgpa,
                            endResults: filteredResults,
                          })
                        )
                      }
                      className="inline-flex items-center gap-1 rounded border border-accent/30 bg-surface-1 px-1.5 py-0.5 tabular-nums text-xs text-accent hover:bg-accent/10 transition-all"
                      title="Copy results summary for WhatsApp"
                    >
                      {copiedWaKey === "results-wa" ? (
                        <Check className="h-2.5 w-2.5" />
                      ) : (
                        <Copy className="h-2.5 w-2.5" />
                      )}
                      <span>{copiedWaKey === "results-wa" ? "Copied!" : "WhatsApp"}</span>
                    </button>
                  </div>
                  <div className={`mt-1 tabular-nums text-2xl font-bold text-accent ${privacyBlur ? "privacy-blur" : ""}`}>
                    {exams?.end_results_summary?.sgpa !== null && exams?.end_results_summary?.sgpa !== undefined
                      ? exams.end_results_summary.sgpa.toFixed(2)
                      : "—"}
                  </div>
                </div>

                <div className="rounded-lg border border-hairline bg-surface-2/60 p-3">
                  <div className="text-xs tabular-nums text-ink-muted">Registered Credits</div>
                  <div className="mt-1 tabular-nums text-2xl font-bold text-ink-primary">
                    {exams?.end_results_summary?.registered_credits ?? resultsSummary.totalCredits}
                  </div>
                </div>

                <div className="rounded-lg border border-hairline bg-surface-2/60 p-3">
                  <div className="text-xs tabular-nums text-ink-muted">Obtained Credits</div>
                  <div className="mt-1 tabular-nums text-2xl font-bold text-accent">
                    {exams?.end_results_summary?.obtained_credits ?? resultsSummary.totalCredits}
                  </div>
                </div>

                <div className="rounded-lg border border-status-warn/30 bg-status-warn/5 p-3">
                  <div className="text-xs tabular-nums text-status-warn">Cumulative Points</div>
                  <div className="mt-1 tabular-nums text-2xl font-bold text-status-warn">
                    {exams?.end_results_summary?.cumulative_points ?? "—"}
                  </div>
                </div>
              </div>
            )}

            {/* Quick KPI stats strip */}
            {exams?.end_results && exams.end_results.length > 0 && (
              <div className="flex flex-wrap items-center gap-3 pt-1 text-xs tabular-nums text-ink-muted">
                <div className="flex items-center gap-1.5">
                  <span className="font-bold text-ink-primary">{resultsSummary.totalCourses}</span>
                  <span>Courses Evaluated</span>
                </div>
                <span>•</span>
                <div className="flex items-center gap-1.5">
                  <span className="font-bold text-accent">{resultsSummary.passedCount}</span>
                  <span>Passed</span>
                </div>
                {resultsSearch && (
                  <>
                    <span>•</span>
                    <span className="text-status-warn">
                      Showing {filteredResults.length} of {exams.end_results.length}
                    </span>
                  </>
                )}
              </div>
            )}
          </div>

          {/* Results Table or Empty Fallback */}
          {filteredResults.length === 0 ? (
            <div className="rounded-xl border border-hairline bg-surface-1 p-8 text-center space-y-4">
              <div className="flex justify-center">
                <div className="rounded-full bg-surface-2 p-3 text-ink-muted">
                  <Award className="h-6 w-6" />
                </div>
              </div>
              <div className="max-w-md mx-auto space-y-1.5">
                <h4 className="text-sm font-bold text-ink-primary ">
                  No results for {currentYearLabel || "Selected Year"} {currentSemLabel || ""}
                </h4>
                <p className="text-xs text-ink-muted leading-relaxed">
                  {exams?.failed_parts?.includes("end_results")
                    ? "The ERP did not send the results. Refresh to try again."
                    : "The university has not announced them yet. Earlier semesters:"}
                </p>
              </div>

              {termOptions && (
                <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                  {getEarlierTerms(termOptions, yearId, semId, 4).map((t) => (
                    <button
                      key={t.label}
                      onClick={() => onTermChange?.(t.yearId, t.semId)}
                      className="rounded-lg border border-hairline bg-surface-2 px-3 py-1.5 text-xs text-ink-primary hover:border-accent/50"
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-xl border border-hairline bg-surface-1 overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-hairline bg-surface-2 text-ink-muted tabular-nums text-xs">
                      <th className="px-4 py-3 font-medium whitespace-nowrap">Course Code</th>
                      <th className="px-4 py-3 font-medium whitespace-nowrap min-w-[200px]">Course Name</th>
                      <th className="px-4 py-3 font-medium whitespace-nowrap text-right">Internal</th>
                      <th className="px-4 py-3 font-medium whitespace-nowrap text-right">External</th>
                      <th className="px-4 py-3 font-medium whitespace-nowrap text-right">Total</th>
                      <th className="px-4 py-3 font-medium whitespace-nowrap text-center">Credits</th>
                      <th className="px-4 py-3 font-medium whitespace-nowrap text-center">Grade</th>
                      <th className="px-4 py-3 font-medium whitespace-nowrap text-center">GP</th>
                      <th className="px-4 py-3 font-medium whitespace-nowrap text-center">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-hairline">
                    {filteredResults.map((item, idx) => {
                      const code = item.course_code || item["Course Code"] || "";
                      const name = item.course_name || item["Course Name"] || "";
                      const grade = item.grade || item["Grade"] || "";
                      const point = item.grade_point || item["Grade Point"] || item["Grade Points"] || "";
                      const credits = item.credits || item["Credits"] || "";
                      const promotion = (item.promotion || item["Promotion"] || item["Status"] || "").toUpperCase();

                      const internalMarks = item.internal_marks !== null && item.internal_marks !== undefined ? item.internal_marks : item["Internal"];
                      const externalMarks = item.external_marks !== null && item.external_marks !== undefined ? item.external_marks : item["External"];
                      const totalMarks = item.total_marks !== null && item.total_marks !== undefined ? item.total_marks : item["Total"];

                      const isOutstanding = grade === "O";
                      const isA = grade.startsWith("A");
                      const isB = grade.startsWith("B");
                      const isFail = grade === "F" || grade === "FAIL";
                      const isPass = promotion === "P" || promotion === "PASS" || (!isFail && grade);

                      const hasSplit =
                        (item.external_theory_marks !== null && item.external_theory_marks !== undefined) ||
                        (item.external_labs_marks !== null && item.external_labs_marks !== undefined);

                      return (
                        <tr key={idx} className="hover:bg-surface-2/60 transition-colors">
                          <td className="px-4 py-3.5">
                            <span className="tabular-nums font-bold text-ink-primary px-2 py-1 rounded bg-surface-2 border border-hairline">
                              {code}
                            </span>
                          </td>
                          <td className="px-4 py-3.5">
                            <span className="font-medium text-ink-primary text-xs leading-snug">
                              {readableName(name)}
                            </span>
                          </td>
                          <td className={`px-4 py-3.5 text-right tabular-nums font-bold text-ink-primary ${privacyBlur ? "privacy-blur" : ""}`}>
                            {internalMarks !== undefined && internalMarks !== null && internalMarks !== "" ? internalMarks : "—"}
                          </td>
                          <td className={`px-4 py-3.5 text-right ${privacyBlur ? "privacy-blur" : ""}`}>
                            <div className="flex flex-col items-end">
                              <span className="tabular-nums font-bold text-ink-primary">
                                {externalMarks !== undefined && externalMarks !== null && externalMarks !== "" ? externalMarks : "—"}
                              </span>
                              {hasSplit && (
                                <div
                                  className="text-xs tabular-nums text-ink-muted flex items-center gap-1 mt-0.5"
                                  title={`Theory: ${item.external_theory_marks ?? "—"} (${item.external_theory_status || "—"}), Lab: ${item.external_labs_marks ?? "—"} (${item.external_labs_status || "—"})`}
                                >
                                  {item.external_theory_marks !== null && item.external_theory_marks !== undefined && (
                                    <span>{item.external_theory_marks}T</span>
                                  )}
                                  {item.external_theory_marks !== null && item.external_labs_marks !== null && <span>+</span>}
                                  {item.external_labs_marks !== null && item.external_labs_marks !== undefined && (
                                    <span>{item.external_labs_marks}L</span>
                                  )}
                                </div>
                              )}
                            </div>
                          </td>
                          <td className={`px-4 py-3.5 text-right tabular-nums font-bold text-ink-primary ${privacyBlur ? "privacy-blur" : ""}`}>
                            {totalMarks !== undefined && totalMarks !== null && totalMarks !== "" ? (
                              <span className="text-accent font-bold">{totalMarks}</span>
                            ) : (
                              "—"
                            )}
                          </td>
                          <td className="px-4 py-3.5 text-center tabular-nums text-ink-secondary">
                            {credits || "—"}
                          </td>
                          <td className="px-4 py-3.5 text-center">
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded tabular-nums text-xs font-bold border ${
                                isOutstanding
                                  ? "bg-accent/20 text-accent border-accent/50"
                                  : isA
                                  ? "bg-accent/15 text-accent border-accent/40"
                                  : isB
                                  ? "bg-status-warn/20 text-status-warn border-status-warn/50"
                                  : isFail
                                  ? "bg-status-danger/15 text-status-danger border-status-danger/40"
                                  : "bg-surface-2 text-ink-primary border-hairline"
                              }`}
                            >
                              {grade || "—"}
                            </span>
                          </td>
                          <td className="px-4 py-3.5 text-center tabular-nums font-bold text-ink-primary">
                            {point || "—"}
                          </td>
                          <td className="px-4 py-3.5 text-center">
                            <span
                              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs tabular-nums font-bold ${
                                isPass
                                  ? "bg-accent/10 text-accent"
                                  : isFail
                                  ? "bg-status-danger/10 text-status-danger"
                                  : "bg-surface-2 text-ink-muted"
                              }`}
                            >
                              {isPass && <CheckCircle2 className="h-3 w-3" />}
                              <span>{isPass ? "Passed" : isFail ? "Failed" : promotion || "—"}</span>
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      ) : tab === "seating" ? (
        /* Clean Seating Room View with Search + Crisp Columns */
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-hairline bg-surface-1 p-3.5">
            <div className="relative flex-1 max-w-md">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-ink-muted" />
              <input
                type="text"
                value={seatingSearch}
                onChange={(e) => setSeatingSearch(e.target.value)}
                placeholder="Search by course code, name, room, or date..."
                className="w-full rounded-lg border border-hairline bg-surface-2 pl-9 pr-3 py-1.5 text-xs text-ink-primary placeholder:text-ink-muted focus:border-accent focus:outline-none tabular-nums"
              />
            </div>
            <div className="flex items-center gap-2 text-xs tabular-nums text-ink-muted">
              <span>
                Showing <strong className="text-ink-primary">{filteredSeating.length}</strong> of{" "}
                {sortedSeating.length} records
              </span>
            </div>
          </div>

          <div className="rounded-xl border border-hairline bg-surface-1 overflow-hidden">
            {filteredSeating.length === 0 ? (
              <div className="p-8 text-center text-xs text-ink-muted">
                {sortedSeating.length === 0
                  ? "No exam seating allotments found on KLERP yet."
                  : "No seating records match your search."}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-hairline bg-surface-2 text-ink-muted tabular-nums text-xs">
                      <th className="px-4 py-3 font-medium whitespace-nowrap">Date</th>
                      <th className="px-4 py-3 font-medium whitespace-nowrap">Slot</th>
                      <th className="px-4 py-3 font-medium whitespace-nowrap min-w-[220px]">Course</th>
                      <th className="px-4 py-3 font-medium whitespace-nowrap">Exam</th>
                      <th className="px-4 py-3 font-medium whitespace-nowrap text-right">Room / Seat</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-hairline">
                    {filteredSeating.map((row, rIdx) => {
                      const code = row.course_code || row["Course Code"] || row["col_6"] || "";
                      const name = row.course_name || row["Course Name"] || "";
                      const date = row.exam_date || row["Exam Date"] || row["Date"] || row["col_2"] || "";
                      const slot = row.slot || row["Exam Slot"] || row["Session"] || row["col_4"] || "";
                      const examType = row.exam_type || row["Exam Type"] || row["col_3"] || "";
                      const room = row.room_no || row["Room No"] || row["Room"] || row["col_7"] || "";
                      const seat = row.seat_no || row["Seat No"] || row["Bench"] || "";
                      return (
                        <tr key={rIdx} className="hover:bg-surface-2/60 transition-colors">
                          <td className="px-4 py-3 tabular-nums font-semibold text-ink-primary whitespace-nowrap">
                            {date || "—"}
                          </td>
                          <td className="px-4 py-3 tabular-nums text-ink-secondary whitespace-nowrap">
                            {slot || "—"}
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex flex-col gap-0.5">
                              {code && (
                                <span className="inline-block w-fit tabular-nums font-bold text-ink-primary px-1.5 py-0.5 rounded bg-surface-2 border border-hairline text-xs">
                                  {code}
                                </span>
                              )}
                              {name && (
                                <span className="text-ink-secondary text-xs leading-snug">
                                  {readableName(name)}
                                </span>
                              )}
                              {!code && !name && <span className="text-ink-muted">—</span>}
                            </div>
                          </td>
                          <td className="px-4 py-3 tabular-nums text-ink-secondary whitespace-nowrap">
                            {examType || "—"}
                          </td>
                          <td className="px-4 py-3 text-right tabular-nums font-bold text-ink-primary whitespace-nowrap">
                            <span>{room || "—"}</span>
                            {seat && (
                              <span className="ml-1.5 text-xs font-normal text-ink-muted">
                                ({seat})
                              </span>
                            )}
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
      ) : (
        /* Generic Table Fallback */
        <div className="rounded-xl border border-hairline bg-surface-1 overflow-hidden">
          {rawRows.length === 0 ? (
            <div className="p-8 text-center text-xs text-ink-muted">
              No records found for this exam section tab.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-hairline bg-surface-2 text-ink-muted tabular-nums text-xs">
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
                          className="px-4 py-3 tabular-nums text-ink-primary"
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
