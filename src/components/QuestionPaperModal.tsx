import React, { useState, useEffect, useMemo, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  X,
  FileText,
  Printer,
  Copy,
  Check,
  Search,
  BookOpen,
  Layers,
  Clock,
  Award,
  Sun,
  Eye,
  ExternalLink,
  ChevronRight,
  Maximize2,
} from "lucide-react";
import { api } from "../lib/api";
import { PdfPages } from "./PdfPages";
import type { QpPaperResponse } from "../lib/types";

interface QuestionPaperModalProps {
  isOpen: boolean;
  onClose: () => void;
  qpUrl: string;
  courseCode: string;
  courseName: string;
  examName: string;
  setNo?: number | null;
  isDemo?: boolean;
}

export const QuestionPaperModal: React.FC<QuestionPaperModalProps> = ({
  isOpen,
  onClose,
  qpUrl,
  courseCode,
  courseName,
  examName,
  setNo,
  isDemo = false,
}) => {
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [paper, setPaper] = useState<QpPaperResponse | null>(null);

  // Reader state
  const [paperSheetMode, setPaperSheetMode] = useState<boolean>(true); // Default to authentic paper sheet mode
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [copied, setCopied] = useState<boolean>(false);
  const [activeQuestion, setActiveQuestion] = useState<string | null>(null);

  const questionRefs = useRef<Record<string, HTMLDivElement | null>>({});

  useEffect(() => {
    if (!isOpen || !qpUrl) return;

    let isMounted = true;
    setLoading(true);
    setError(null);
    setSearchQuery("");
    setActiveQuestion(null);

    api
      .qpPaper(qpUrl, isDemo)
      .then((data) => {
        if (!isMounted) return;
        setPaper(data);
        setLoading(false);
      })
      .catch((err) => {
        if (!isMounted) return;
        setError(err.message || "Failed to load question paper.");
        setLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [isOpen, qpUrl, isDemo]);

  // Keyboard navigation
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        return;
      }
      if (e.key === "Escape") {
        onClose();
      } else if (e.key === "p" || e.key === "P") {
        e.preventDefault();
        setPaperSheetMode((prev) => !prev);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  // Jump to question
  const scrollToQuestion = (qNo: string) => {
    setActiveQuestion(qNo);
    const el = questionRefs.current[qNo];
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  // Filtered questions
  const filteredQuestions = useMemo(() => {
    if (!paper?.questions) return [];
    if (!searchQuery.trim()) return paper.questions;
    const q = searchQuery.toLowerCase();
    return paper.questions.filter((item) => {
      const matchNo = item.q_no.toLowerCase().includes(q);
      const matchText = item.plain_text.toLowerCase().includes(q);
      const matchCo = item.co.toLowerCase().includes(q);
      return matchNo || matchText || matchCo;
    });
  }, [paper, searchQuery]);

  // Generate Markdown of paper
  const handleCopyMarkdown = async () => {
    if (!paper) return;

    const lines: string[] = [
      `# ${paper.course_code || courseCode} - ${paper.course_name || courseName}`,
      `**Exam:** ${paper.degree || examName} | **Set No:** ${paper.set_no ?? setNo ?? "—"}`,
      `**Academic Year:** ${paper.academic_year || "—"} | **Time:** ${paper.time || "—"} | **Max Marks:** ${paper.max_marks || "—"}`,
      ...(paper.instructions ? [`**Instructions:** ${paper.instructions}`] : []),
      "",
      "---",
      "",
    ];

    paper.questions.forEach((q) => {
      lines.push(`### Question ${q.q_no} (${q.marks} Marks)`);
      if (q.co || q.co_btl) {
        lines.push(`*[CO: ${q.co || "—"} | BTL: ${q.co_btl || "—"}]*`);
      }
      lines.push("");
      lines.push(q.plain_text);
      lines.push("");
    });

    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback
    }
  };

  const handlePrint = () => {
    window.print();
  };

  if (!isOpen) return null;

  return (
    <div
      className="!m-0 fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-2 sm:p-4 lg:p-6"
      onClick={onClose}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.96 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.96 }}
        transition={{ duration: 0.18, ease: "easeOut" }}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-7xl h-[94vh] flex flex-col rounded-xl border border-hairline-strong bg-surface-1 shadow-2xl overflow-hidden print:w-full print:h-auto print:max-w-none print:shadow-none print:border-none print:bg-white"
      >
        {/* Top Command Toolbar */}
        <div className="flex items-center justify-between border-b border-hairline px-4 py-3 bg-surface-2/80 shrink-0 gap-3 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-hairline bg-surface-1 text-accent shrink-0">
              <BookOpen className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap text-xs">
                <span className="tabular-nums font-bold text-accent">{paper?.course_code || courseCode}</span>
                <span className="text-ink-muted">•</span>
                <span className="rounded bg-surface-1 px-1.5 py-0.5 tabular-nums text-xs text-ink-secondary border border-hairline">
                  {paper?.degree || examName}
                </span>
                {(paper?.set_no ?? setNo) !== null && (
                  <span className="rounded bg-accent/10 px-1.5 py-0.5 tabular-nums text-xs font-semibold text-accent border border-accent/30">
                    Set {paper?.set_no ?? setNo}
                  </span>
                )}
                {paper?.max_marks && (
                  <span className="text-ink-muted text-xs hidden sm:inline">
                    Max: <strong className="text-ink-primary tabular-nums">{paper.max_marks}M</strong>
                  </span>
                )}
              </div>
              <h2 className="text-sm sm:text-base font-semibold text-ink-primary truncate">
                {paper?.course_name || courseName}
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Paper Sheet Mode Toggle */}
            <button
              onClick={() => setPaperSheetMode((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                paperSheetMode
                  ? "bg-ink-primary text-canvas border-ink-primary"
                  : "bg-surface-1 text-ink-secondary border-hairline hover:text-ink-primary"
              }`}
              title="White paper, clearer for diagrams (P)"
            >
              <Sun className="h-3.5 w-3.5" />
              <span className="hidden md:inline">White paper</span>
            </button>

            {/* Copy as Markdown Button */}
            <button
              onClick={handleCopyMarkdown}
              disabled={loading || !paper}
              className="inline-flex items-center gap-1 rounded-lg border border-hairline bg-surface-1 px-2.5 py-1 text-xs text-ink-secondary hover:text-ink-primary hover:border-accent/50 disabled:opacity-50 transition-colors"
              title="Copy all questions as clean Markdown notes"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-accent" /> : <Copy className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">{copied ? "Copied" : "Markdown"}</span>
            </button>

            {/* Print / Save PDF Button */}
            <button
              onClick={handlePrint}
              disabled={loading || !paper}
              className="inline-flex items-center gap-1 rounded-lg border border-hairline bg-surface-1 px-2.5 py-1 text-xs text-ink-secondary hover:text-ink-primary hover:border-accent/50 disabled:opacity-50 transition-colors"
              title="Print question paper or save as ink-friendly PDF"
            >
              <Printer className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Print</span>
            </button>

            {/* Close Button */}
            <button
              onClick={onClose}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-hairline bg-surface-1 text-ink-secondary hover:text-ink-primary hover:border-hairline-strong transition-colors"
              title="Close (Esc)"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Modal Main Body: Desktop 2-Column Split */}
        <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 min-h-0 divide-y lg:divide-y-0 lg:divide-x divide-hairline">
          {/* Left Narrow Jump Rail (Questions Navigator) */}
          <div className="lg:col-span-3 flex flex-col h-full min-h-0 bg-surface-1/90 no-print">
            {/* Search filter in rail */}
            <div className="p-3 border-b border-hairline space-y-2 shrink-0">
              <div className="relative">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-ink-muted" />
                <input
                  type="text"
                  placeholder="Search the questions"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full rounded-lg border border-hairline bg-surface-2 pl-8 pr-3 py-1.5 text-xs text-ink-primary placeholder:text-ink-muted focus:border-accent/60 focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-between text-xs tabular-nums text-ink-muted px-0.5">
                <span>{paper?.questions?.length || 0} questions</span>
                {paper?.max_marks && <span>Max {paper.max_marks} marks</span>}
              </div>
            </div>

            {/* Questions Jump List */}
            <div className="flex-1 overflow-y-auto divide-y divide-hairline p-1">
              {filteredQuestions.length === 0 ? (
                <div className="p-6 text-center text-xs text-ink-muted">
                  No questions to list.
                </div>
              ) : (
                filteredQuestions.map((q) => {
                  const isActive = activeQuestion === q.q_no;
                  return (
                    <button
                      key={q.q_no}
                      onClick={() => scrollToQuestion(q.q_no)}
                      className={`w-full text-left p-2.5 rounded-lg transition-colors flex items-start justify-between gap-2 text-xs ${
                        isActive
                          ? "bg-accent/15 text-ink-primary border border-accent/40"
                          : "hover:bg-surface-2 text-ink-secondary hover:text-ink-primary"
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="tabular-nums font-bold text-ink-primary">Q{q.q_no}</span>
                          <span className="tabular-nums text-xs text-ink-muted border border-hairline px-1 rounded">
                            {q.marks}M
                          </span>
                          {q.co && (
                            <span className="tabular-nums text-xs text-accent bg-accent/10 px-1 rounded">
                              {q.co}
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-xs text-ink-muted line-clamp-2 leading-relaxed">
                          {q.plain_text}
                        </p>
                      </div>
                      <ChevronRight className="h-3.5 w-3.5 text-ink-muted shrink-0 mt-0.5" />
                    </button>
                  );
                })
              )}
            </div>

          </div>

          {/* Right Main Reading Pane */}
          <div
            className={`lg:col-span-9 flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8 transition-colors ${
              paperSheetMode
                ? "sheet bg-canvas"
                : "bg-canvas text-ink-primary"
            }`}
          >
            {loading && (
              <div className="flex flex-col items-center justify-center min-h-[400px] gap-3 text-ink-secondary text-sm">
                <div className="h-8 w-8 animate-spin rounded-full border-2 border-accent border-t-transparent" />
                <span>Loading the question paper</span>
              </div>
            )}

            {error && (
              <div className="max-w-md mx-auto my-12 rounded-xl border border-status-warn/40 bg-status-warn/10 p-6 text-center">
                <FileText className="mx-auto h-8 w-8 text-status-warn" />
                <h4 className="mt-2 text-sm font-semibold text-ink-primary">This question paper could not be opened</h4>
                <p className="mt-1 text-xs text-ink-muted">{error}</p>
              </div>
            )}

            {!loading && !error && paper?.pdf_url && (
              <div className="h-[72vh] overflow-hidden rounded-lg border border-hairline bg-surface-1 text-ink-primary">
                <PdfPages url={paper.pdf_url} title={`Question paper, ${courseName}`} fileName={`${courseCode} question paper.pdf`} />
              </div>
            )}

            {!loading && !error && paper && !paper.pdf_url && (
              <div className="max-w-4xl mx-auto space-y-6">
                {/* Official University Paper Header Card */}
                <div
                  className="panel p-6"
                >
                  <div className="border-b pb-4 mb-4 border-current/15 text-center space-y-1">
                    <div className="text-xs tabular-nums opacity-70">
                      K L Deemed to be University • Examination Branch
                    </div>
                    <div className="text-base sm:text-lg font-bold ">
                      {paper.degree || examName}
                    </div>
                    {paper.academic_year && (
                      <div className="text-xs tabular-nums opacity-80">
                        Academic Year: {paper.academic_year}
                      </div>
                    )}
                    <div className="text-base sm:text-xl font-bold tabular-nums text-accent pt-1">
                      {paper.course_code || courseCode}, {paper.course_name || courseName}
                    </div>
                    {(paper.set_no ?? setNo) !== null && (
                      <div className="inline-block mt-1 tabular-nums text-xs font-semibold px-2 py-0.5 rounded border border-current/20 bg-current/5">
                        SET NO: {paper.set_no ?? setNo}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-between text-xs tabular-nums border-b pb-3 mb-3 border-current/15">
                    <div>
                      <strong>Time:</strong> {paper.time || "Not given"}
                    </div>
                    <div>
                      <strong>Max. Marks:</strong> {paper.max_marks || "Not given"}
                    </div>
                  </div>

                  <div className="text-center text-xs tabular-nums italic opacity-85">
                    {paper.instructions}
                  </div>
                </div>

                {/* Questions Listing */}
                <div className="space-y-4">
                  {paper.questions.map((q) => {
                    const isJumpTarget = activeQuestion === q.q_no;
                    return (
                      <div
                        key={q.q_no}
                        ref={(el) => (questionRefs.current[q.q_no] = el)}
                        className={`rounded-xl border p-5 transition-all scroll-mt-6 ${
                          isJumpTarget
                            ? "ring-2 ring-accent border-accent shadow-md"
                            : "border-transparent bg-surface-1"
                        }`}
                      >
                        {/* Question Header Meta Strip */}
                        <div className="flex items-center justify-between gap-3 border-b pb-3 mb-3 border-current/10">
                          <div className="flex items-center gap-2">
                            <span className="tabular-nums font-bold text-sm sm:text-base text-accent">
                              Question {q.q_no}
                            </span>
                            <span className="tabular-nums text-xs px-2 py-0.5 rounded font-semibold bg-current/5 border border-current/15">
                              {q.marks} {q.marks === 1 ? "Mark" : "Marks"}
                            </span>
                          </div>

                          <div className="flex items-center gap-1.5 tabular-nums text-xs opacity-80 flex-wrap justify-end">
                            {q.co && (
                              <span className="px-1.5 py-0.5 rounded bg-accent/10 text-accent border border-accent/20 font-semibold">
                                {q.co}
                              </span>
                            )}
                            {q.co_btl && (
                              <span className="px-1.5 py-0.5 rounded bg-current/5 border border-current/15">
                                BTL {q.co_btl}
                              </span>
                            )}
                            {q.coi_btl && (
                              <span className="px-1.5 py-0.5 rounded bg-current/5 border border-current/15">
                                COI {q.coi_btl}
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Question Content Body */}
                        <div
                          className="prose prose-sm max-w-none text-xs sm:text-sm leading-relaxed overflow-x-auto"
                          dangerouslySetInnerHTML={{
                            __html: q.html_content || `<p>${q.plain_text}</p>`,
                          }}
                        />
                      </div>
                    );
                  })}
                </div>

              </div>
            )}
          </div>
        </div>
      </motion.div>
    </div>
  );
};
