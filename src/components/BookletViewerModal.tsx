import React, { useEffect, useMemo, useState } from "react";
import { api } from "@/lib/api";
import { plural, readableName } from "@/lib/text";
import type { BookletResponse } from "@/lib/types";
import { PdfPages } from "./PdfPages";
import { Button, buttonClass, Dialog, Empty, Segmented } from "./ui";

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

/** One corrected answer script: the scan next to the marks for each question. */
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
  const [data, setData] = useState<BookletResponse | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [side, setSide] = useState<"scan" | "marks">("scan");
  const [filter, setFilter] = useState<"all" | "remarks" | "skipped">("all");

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

  const questions = useMemo(
    () =>
      (data?.questions || []).filter((q) =>
        filter === "remarks" ? Boolean(q.remarks?.trim()) : filter === "skipped" ? q.not_attempted : true
      ),
    [data, filter]
  );

  if (!isOpen) return null;
  const sum = data?.summary;
  const show = (which: typeof side) => (side === which ? "flex" : "hidden lg:flex");

  return (
    <Dialog
      size="full"
      flush
      title={readableName(courseName) || courseCode}
      note={`${examName}, ${courseCode}`}
      onClose={onClose}
      actions={
        revaluationAvailable && (
          <a href={revaluationLink(revaluationUrl)} target="_blank" rel="noopener noreferrer" className={buttonClass()}>
            Revaluation on the ERP
          </a>
        )
      }
    >
      {error ? (
        <Empty title="The answer script did not load" action={<Button onClick={() => setAttempt((n) => n + 1)}>Try again</Button>}>
          {error}
        </Empty>
      ) : !data ? (
        <p className="p-6 text-sm text-ink-secondary" role="status">
          Loading the answer script
        </p>
      ) : (
        <div className="flex h-full min-h-0 flex-col lg:grid lg:grid-cols-[minmax(0,1fr)_360px]">
          <div className="shrink-0 border-b border-hairline p-3 lg:hidden">
            <Segmented
              label="Show"
              value={side}
              options={[
                { id: "scan", label: "Answer script" },
                { id: "marks", label: "Marks" },
              ]}
              onChange={setSide}
            />
          </div>

          <div className={`${show("scan")} min-h-0 min-w-0 flex-1 flex-col`}>
            {data.pdf_proxy_url ? (
              <PdfPages url={data.pdf_proxy_url} title="Answer script" fileName={`${courseCode} ${examName}.pdf`} />
            ) : (
              <Empty title={isDemo ? "No scan in the demo" : "No scan yet"}>
                {isDemo
                  ? "With your own account the corrected pages appear here."
                  : "The ERP has not published the pages of this answer script."}
              </Empty>
            )}
          </div>

          <div className={`${show("marks")} min-h-0 flex-1 flex-col border-hairline lg:border-l`}>
            {sum && (
              <div className="shrink-0 space-y-3 border-b border-hairline p-4">
                <p>
                  <span className="figure text-2xl">{sum.total_obtained}</span>
                  <span className="text-ink-secondary"> of {sum.attempted_max} for the questions you answered</span>
                </p>
                <p className="text-sm text-ink-secondary">
                  {plural(sum.attempted_count, "question")} answered, {sum.not_attempted_count} not answered. The paper has{" "}
                  {sum.paper_max} marks in all.
                </p>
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
              {questions.length === 0 && <li className="p-4 text-sm text-ink-secondary">No questions to show.</li>}
              {questions.map((q) => (
                <li key={q.question_no} className="px-4 py-3">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="font-medium">Question {q.question_no}</span>
                    {q.not_attempted ? (
                      <span className="text-sm text-ink-muted">Not answered, {q.max_marks} marks</span>
                    ) : (
                      <span className="tabular-nums">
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
                        <span className="text-ink-secondary">of {q.max_marks}</span>
                      </span>
                    )}
                  </div>
                  {q.remarks?.trim() && <p className="mt-1 text-sm">{q.remarks}</p>}
                  {q.evaluator_name && <p className="mt-1 text-xs text-ink-secondary">Marked by {readableName(q.evaluator_name)}</p>}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </Dialog>
  );
};
