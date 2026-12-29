import React, { useEffect, useState } from "react";
import { CheckCircle2, Sparkles } from "lucide-react";
import { Button, Dialog, Notice } from "@/components/ui";
import { applyTopOptionPreset, validateFeedbackAnswers } from "@/lib/feedback";
import type { FeedbackFormResponse } from "@/lib/types";

interface FeedbackFormModalProps {
  courseCode: string;
  courseName: string;
  component: string;
  facultyName: string;
  form: FeedbackFormResponse | null;
  loading: boolean;
  loadError: string | null;
  submitError: string | null;
  submitting: boolean;
  hasNext: boolean;
  onClose: () => void;
  onSubmit: (answers: Record<string, string>, goNext: boolean) => Promise<void>;
}

export const FeedbackFormModal: React.FC<FeedbackFormModalProps> = ({
  courseCode,
  courseName,
  component,
  facultyName,
  form,
  loading,
  loadError,
  submitError,
  submitting,
  hasNext,
  onClose,
  onSubmit,
}) => {
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    setAnswers({});
    setValidationError(null);
  }, [form?.submit_token]);

  const questions = form?.questions ?? [];
  const answeredCount = questions.filter((q) => Boolean(answers[q.name])).length;

  const handlePresetTop = () => {
    setAnswers(applyTopOptionPreset(questions));
    setValidationError(null);
  };

  const handleSave = async (goNext: boolean) => {
    if (!form) return;
    const check = validateFeedbackAnswers(questions, answers);
    if (!check.valid) {
      setValidationError(
        `Please answer question${check.missingNumbers.length === 1 ? "" : "s"} ${check.missingNumbers.join(", ")} before saving.`
      );
      return;
    }
    setValidationError(null);
    await onSubmit(answers, goNext);
  };

  return (
    <Dialog
      title={`${courseCode} · ${component}`}
      note={`${courseName}${facultyName ? ` · ${facultyName}` : ""}`}
      size="md"
      onClose={onClose}
      footer={
        !loading && form ? (
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            <span className="text-xs tabular-nums text-ink-secondary">
              {answeredCount} / {questions.length} answered
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <Button look="quiet" disabled={submitting} onClick={onClose}>
                Cancel
              </Button>
              <Button disabled={submitting} onClick={() => void handleSave(false)}>
                {submitting ? "Saving..." : "Save"}
              </Button>
              {hasNext && (
                <Button look="primary" disabled={submitting} onClick={() => void handleSave(true)}>
                  {submitting ? "Saving..." : "Save & Next"}
                </Button>
              )}
            </div>
          </div>
        ) : undefined
      }
    >
      {loading ? (
        <div className="space-y-4 py-6 text-sm text-ink-secondary">
          Loading feedback questions from KL ERP...
        </div>
      ) : loadError && !form ? (
        <Notice tone="danger" title="Could not load feedback form">
          {loadError}
        </Notice>
      ) : !form ? null : (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-hairline bg-surface-2/60 px-3.5 py-2.5">
            <p className="text-xs text-ink-secondary">
              Review your choices before saving. Nothing is submitted until you click Save.
            </p>
            <Button look="secondary" className="!min-h-[32px] !px-3 !text-xs" onClick={handlePresetTop}>
              <Sparkles className="h-3.5 w-3.5" aria-hidden />
              Select top option for all
            </Button>
          </div>

          {submitError && (
            <Notice tone="danger" title="Could not save feedback">
              {submitError}
            </Notice>
          )}

          {validationError && (
            <Notice tone="warn" title="Missing answers">
              {validationError}
            </Notice>
          )}

          <ol className="space-y-5">
            {questions.map((q) => {
              const chosen = answers[q.name] || "";
              return (
                <li
                  key={q.name}
                  className="space-y-2.5 rounded-xl border border-hairline bg-surface-1/60 p-4"
                >
                  <div className="flex items-start gap-2.5">
                    <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-surface-2 text-[11px] font-semibold tabular-nums text-ink-secondary">
                      {q.number}
                    </span>
                    <p className="text-sm font-medium leading-snug text-ink-primary">{q.text}</p>
                    {chosen && (
                      <CheckCircle2 className="ml-auto h-4 w-4 shrink-0 text-status-safe" aria-hidden />
                    )}
                  </div>

                  <div role="radiogroup" aria-label={q.text} className="grid gap-1.5 sm:grid-cols-2">
                    {q.options.map((opt) => {
                      const active = chosen === opt.value;
                      return (
                        <label
                          key={opt.value}
                          className={`flex cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2 text-sm transition-colors ${
                            active
                              ? "border-accent bg-accent/10 font-medium text-ink-primary"
                              : "border-hairline bg-surface-2/40 text-ink-secondary hover:border-hairline-strong hover:text-ink-primary"
                          }`}
                        >
                          <input
                            type="radio"
                            name={q.name}
                            value={opt.value}
                            checked={active}
                            onChange={() => {
                              setAnswers((prev) => ({ ...prev, [q.name]: opt.value }));
                              setValidationError(null);
                            }}
                            className="h-4 w-4 accent-[var(--accent)]"
                          />
                          <span className="min-w-0 leading-snug">{opt.label}</span>
                        </label>
                      );
                    })}
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </Dialog>
  );
};
