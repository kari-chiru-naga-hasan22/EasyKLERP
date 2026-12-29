import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Maximize, Minimize, PanelRightClose, PanelRightOpen, X } from "lucide-react";
import { api } from "@/lib/api";
import { plural, readableName } from "@/lib/text";
import type { BookletResponse } from "@/lib/types";
import { PdfPages } from "./PdfPages";
import { Button, buttonClass, Empty, Segmented } from "./ui";

interface BookletViewerModalProps {
  isOpen: boolean;
  onClose: () => void;
  bookletUrl: string;
  courseCode: string;
  courseName: string;
  examName?: string;
  revaluationAvailable?: boolean;
  revaluationUrl?: string;
  isDemo?: boolean;
}

const ERP = "https://newerp.kluniversity.in/";
const SCRIPTS_PAGE = `${ERP}index.php?r=studentinfo%2Fstudentendexamresult%2Fview_my_answer_scripts`;

function revaluationLink(url?: string): string {
  if (!url || url.startsWith("#")) return SCRIPTS_PAGE;
  return /^https?:\/\//.test(url) ? url : ERP + url.replace(/^\//, "");
}

/** True full-viewport answer script viewer with Fit Page default, collapsible marks, and fullscreen. */
export const BookletViewerModal: React.FC<BookletViewerModalProps> = ({
  isOpen,
  onClose,
  bookletUrl,
  courseCode,
  courseName,
  examName = "In-sem exam",
  revaluationAvailable,
  revaluationUrl,
  isDemo = false,
}) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const [data, setData] = useState<BookletResponse | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [filter, setFilter] = useState<"all" | "remarks" | "skipped">("all");
  const [showMarks, setShowMarks] = useState<boolean>(() =>
    typeof window !== "undefined" ? window.innerWidth >= 1024 : true
  );
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    if (!isOpen || !bookletUrl) return;
    let gone = false;
    setData(null);
    setError("");
    api.booklet(bookletUrl, isDemo).then(
      (answer) => !gone && setData(answer),
      (err) => !gone && setError(err?.message || "The answer script could not be loaded.")
    );
    return () => {
      gone = true;
    };
  }, [isOpen, bookletUrl, isDemo, attempt]);

  // Lock page scroll while modal is open
  useEffect(() => {
    if (!isOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [isOpen]);

  // Track native browser fullscreen state
  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (rootRef.current?.requestFullscreen) {
        await rootRef.current.requestFullscreen();
      }
    } catch {
      // Fullscreen unavailable or blocked by browser policy
    }
  }, []);

  // Keyboard shortcuts: M = Marks panel, F = Fullscreen, Escape = Close (or exit fullscreen)
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (e.ctrlKey || e.metaKey || e.altKey || target?.closest("input, textarea, select")) return;
      if (e.key === "Escape") {
        e.preventDefault();
        if (document.fullscreenElement) {
          void document.exitFullscreen();
        } else {
          onClose();
        }
      } else if (e.key.toLowerCase() === "m") {
        e.preventDefault();
        setShowMarks((v) => !v);
      } else if (e.key.toLowerCase() === "f") {
        e.preventDefault();
        void toggleFullscreen();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen, onClose, toggleFullscreen]);

  const questions = useMemo(
    () =>
      (data?.questions || []).filter((q) =>
        filter === "remarks" ? Boolean(q.remarks?.trim()) : filter === "skipped" ? q.not_attempted : true
      ),
    [data, filter]
  );

  if (!isOpen) return null;

  const title = readableName(courseName) || courseCode;
  const note = `${examName} · ${courseCode}`;
  const sum = data?.summary;

  const actionBtnClass =
    "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-ink-secondary transition-colors hover:bg-surface-2 hover:text-ink-primary";

  const toolbarExtras = (
    <div className="flex shrink-0 items-center gap-1">
      {data && (
        <button
          type="button"
          aria-pressed={showMarks}
          aria-label="Toggle marks panel"
          title="Toggle marks panel (M)"
          onClick={() => setShowMarks((v) => !v)}
          className={`${actionBtnClass} ${showMarks ? "bg-surface-2 text-ink-primary" : ""}`}
        >
          {showMarks ? (
            <PanelRightClose className="h-4 w-4" aria-hidden />
          ) : (
            <PanelRightOpen className="h-4 w-4" aria-hidden />
          )}
          <span className="hidden sm:inline">Marks</span>
        </button>
      )}
      <button
        type="button"
        aria-label={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
        title={isFullscreen ? "Exit fullscreen (F)" : "Fullscreen (F)"}
        onClick={() => void toggleFullscreen()}
        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-ink-secondary transition-colors hover:bg-surface-2 hover:text-ink-primary"
      >
        {isFullscreen ? <Minimize className="h-4 w-4" /> : <Maximize className="h-4 w-4" />}
      </button>
      <button
        type="button"
        aria-label="Close booklet viewer"
        title="Close (Esc)"
        onClick={onClose}
        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-ink-secondary transition-colors hover:bg-surface-2 hover:text-ink-primary"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );

  const marksList = (
    <div className="flex h-full min-h-0 flex-col bg-surface-1">
      {sum && (
        <div className="shrink-0 space-y-3 border-b border-hairline p-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p>
                <span className="figure text-2xl">{sum.total_obtained}</span>
                <span className="text-sm text-ink-secondary"> / {sum.attempted_max} answered</span>
              </p>
              <p className="mt-0.5 text-xs text-ink-secondary">
                {plural(sum.attempted_count, "question")} answered, {sum.not_attempted_count} not answered · {sum.paper_max} total marks
              </p>
            </div>
            {revaluationAvailable && (
              <a
                href={revaluationLink(revaluationUrl)}
                target="_blank"
                rel="noopener noreferrer"
                className={buttonClass("secondary", "!min-h-[30px] !px-2.5 !text-xs")}
              >
                Reval
              </a>
            )}
          </div>
          <Segmented
            label="Questions"
            value={filter}
            options={[
              { id: "all", label: "All" },
              { id: "remarks", label: `Remarks ${sum.remarks_count}` },
              { id: "skipped", label: `Not answered ${sum.not_attempted_count}` },
            ]}
            onChange={setFilter}
          />
        </div>
      )}
      <ul className="min-h-0 flex-1 divide-y divide-hairline overflow-y-auto">
        {questions.length === 0 && (
          <li className="p-4 text-sm text-ink-secondary">No questions to show.</li>
        )}
        {questions.map((q) => (
          <li key={q.question_no} className="px-4 py-3">
            <div className="flex items-baseline justify-between gap-3">
              <span className="font-medium">Question {q.question_no}</span>
              {q.not_attempted ? (
                <span className="text-xs text-ink-muted">Not answered · {q.max_marks}m</span>
              ) : (
                <span className="tabular-nums text-sm">
                  <strong
                    className={
                      q.obtained_marks === 0
                        ? "text-status-danger"
                        : (q.obtained_marks ?? 0) >= q.max_marks
                          ? "text-status-safe"
                          : ""
                    }
                  >
                    {q.obtained_marks}
                  </strong>{" "}
                  <span className="text-ink-secondary">/ {q.max_marks}</span>
                </span>
              )}
            </div>
            {q.remarks?.trim() && <p className="mt-1 text-sm text-ink-primary">{q.remarks}</p>}
            {q.evaluator_name && (
              <p className="mt-1 text-xs text-ink-secondary">
                Marked by {readableName(q.evaluator_name)}
              </p>
            )}
          </li>
        ))}
      </ul>
    </div>
  );

  return (
    <div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-label={`${title} answer script`}
      className="fixed inset-0 z-50 flex h-[100dvh] w-screen flex-col bg-canvas text-ink-primary"
    >
      {error ? (
        <>
          <div className="flex min-h-[48px] shrink-0 items-center justify-between gap-2 border-b border-hairline bg-surface-1 px-3">
            <div className="min-w-0 truncate text-sm font-semibold">{title}</div>
            {toolbarExtras}
          </div>
          <Empty
            title="The answer script did not load"
            action={<Button onClick={() => setAttempt((n) => n + 1)}>Try again</Button>}
          >
            {error}
          </Empty>
        </>
      ) : !data ? (
        <>
          <div className="flex min-h-[48px] shrink-0 items-center justify-between gap-2 border-b border-hairline bg-surface-1 px-3">
            <div className="min-w-0 truncate text-sm font-semibold">{title}</div>
            {toolbarExtras}
          </div>
          <p className="p-6 text-sm text-ink-secondary" role="status">
            Loading the answer script...
          </p>
        </>
      ) : data.pdf_proxy_url ? (
        <div className="relative flex min-h-0 flex-1 flex-col lg:flex-row">
          {/* Booklet takes full width when marks panel is collapsed */}
          <div className="min-h-0 min-w-0 flex-1">
            <PdfPages
              url={data.pdf_proxy_url}
              title={`${title} answer script`}
              fileName={`${courseCode} ${examName}.pdf`}
              headerTitle={title}
              headerNote={note}
              extraActions={toolbarExtras}
              defaultFitMode="page"
            />
          </div>

          {/* Desktop collapsible right sidebar */}
          {showMarks && (
            <aside className="hidden h-full w-[340px] shrink-0 border-l border-hairline lg:block xl:w-[360px]">
              {marksList}
            </aside>
          )}

          {/* Mobile bottom drawer when toggled */}
          {showMarks && (
            <div className="fixed inset-x-0 bottom-0 z-10 flex max-h-[62dvh] flex-col overflow-hidden rounded-t-2xl border-t border-hairline bg-surface-1 shadow-2xl lg:hidden">
              <div className="flex shrink-0 items-center justify-between border-b border-hairline px-4 py-2">
                <span className="text-sm font-semibold">Marks breakdown</span>
                <button
                  type="button"
                  aria-label="Close marks panel"
                  onClick={() => setShowMarks(false)}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-ink-secondary hover:bg-surface-2 hover:text-ink-primary"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="min-h-0 flex-1">{marksList}</div>
            </div>
          )}
        </div>
      ) : (
        <>
          <div className="flex min-h-[48px] shrink-0 items-center justify-between gap-2 border-b border-hairline bg-surface-1 px-3">
            <div className="min-w-0 truncate text-sm font-semibold">{title}</div>
            {toolbarExtras}
          </div>
          <div className="grid min-h-0 flex-1 lg:grid-cols-[minmax(0,1fr)_360px]">
            <Empty title={isDemo ? "No scan in the demo" : "No scan yet"}>
              {isDemo
                ? "With your own account the corrected pages appear here."
                : "The ERP has not published the pages of this answer script."}
            </Empty>
            {showMarks && (
              <aside className="hidden h-full border-l border-hairline lg:block">{marksList}</aside>
            )}
          </div>
        </>
      )}
    </div>
  );
};
