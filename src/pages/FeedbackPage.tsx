import React, { useEffect, useMemo, useState } from "react";
import { CheckCircle2, ClipboardCheck } from "lucide-react";
import { FeedbackFormModal } from "@/components/FeedbackFormModal";
import { Empty, Meter, Notice, PageTitle, Panel } from "@/components/ui";
import { api } from "@/lib/api";
import {
  groupFeedbackCourses,
  mergePendingWithSubmitted,
  readSubmittedFeedback,
  recordSubmittedFeedback,
  type MergedFeedbackComponent,
  type MergedFeedbackCourse,
  type SubmittedFeedbackEntry,
} from "@/lib/feedback";
import { plural, readableName } from "@/lib/text";
import type {
  FeedbackCourseGroup,
  FeedbackFormResponse,
  FeedbackPendingResponse,
} from "@/lib/types";

interface FeedbackPageProps {
  pending: FeedbackPendingResponse | null;
  loading: boolean;
  isDemo: boolean;
  userKey: string;
  onSubmitted: (savedItemId: string, updatedCourses: FeedbackCourseGroup[]) => void;
}

interface ActiveSelection {
  courseCode: string;
  courseName: string;
  item: MergedFeedbackComponent;
}

export const FeedbackPage: React.FC<FeedbackPageProps> = ({
  pending,
  loading,
  isDemo,
  userKey,
  onSubmitted,
}) => {
  const pendingCourses = useMemo(
    () => groupFeedbackCourses(pending?.courses || []),
    [pending?.courses]
  );
  const [submittedEntries, setSubmittedEntries] = useState<SubmittedFeedbackEntry[]>(() =>
    readSubmittedFeedback(userKey)
  );
  useEffect(() => {
    setSubmittedEntries(readSubmittedFeedback(userKey));
  }, [userKey]);

  const [active, setActive] = useState<ActiveSelection | null>(null);
  const [form, setForm] = useState<FeedbackFormResponse | null>(null);
  const [formLoading, setFormLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [bannerMsg, setBannerMsg] = useState<string | null>(null);

  const mergedCourses = useMemo(
    () => mergePendingWithSubmitted(pendingCourses, submittedEntries),
    [pendingCourses, submittedEntries]
  );

  const pendingFlatItems = useMemo(() => {
    const out: ActiveSelection[] = [];
    for (const c of mergedCourses) {
      for (const item of c.components) {
        if (!item.submitted) {
          out.push({ courseCode: c.course_code, courseName: c.course_name, item });
        }
      }
    }
    return out;
  }, [mergedCourses]);

  const totalCount = useMemo(
    () => mergedCourses.reduce((sum, c) => sum + c.components.length, 0),
    [mergedCourses]
  );
  const submittedCount = totalCount - pendingFlatItems.length;
  const pct = totalCount > 0 ? Math.round((submittedCount / totalCount) * 100) : 100;

  const openComponent = async (course: MergedFeedbackCourse, item: MergedFeedbackComponent) => {
    if (item.submitted || !item.form_token) return;
    setActive({ courseCode: course.course_code, courseName: course.course_name, item });
    setForm(null);
    setLoadError(null);
    setSubmitError(null);
    setFormLoading(true);
    try {
      const res = await api.feedbackForm(item.form_token, isDemo);
      setForm(res);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Could not load this feedback form.");
    } finally {
      setFormLoading(false);
    }
  };

  const handleSubmit = async (answers: Record<string, string>, goNext: boolean) => {
    if (!active || !form) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      await api.feedbackSubmit(form.submit_token, answers, isDemo);
      const savedId = active.item.item_id;
      const courseMeta = mergedCourses.find((c) => c.course_code === active.courseCode);
      const nextEntries = recordSubmittedFeedback(userKey, {
        item_id: savedId,
        course_code: active.courseCode,
        course_name: active.courseName,
        semester: courseMeta?.semester,
        component: active.item.component,
        section: active.item.section,
        faculty_name: active.item.faculty_name,
        submitted_at: new Date().toISOString(),
      });
      setSubmittedEntries(nextEntries);
      setBannerMsg(`Saved feedback for ${active.courseCode} (${active.item.component}).`);

      const updatedCourses: FeedbackCourseGroup[] = pendingCourses.map((c) => ({
        ...c,
        components: c.components.map((comp) =>
          comp.item_id === savedId ? { ...comp, submitted: true, form_token: null } : comp
        ),
      }));
      onSubmitted(savedId, updatedCourses);

      if (goNext) {
        const remaining = pendingFlatItems.filter((entry) => entry.item.item_id !== savedId);
        if (remaining.length > 0) {
          const next = remaining[0];
          const courseObj = mergedCourses.find((c) => c.course_code === next.courseCode);
          if (courseObj) {
            await openComponent(courseObj, next.item);
            return;
          }
        }
      }
      setActive(null);
      setForm(null);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Could not save your feedback.");
    } finally {
      setSubmitting(false);
    }
  };

  const hasNext = useMemo(() => {
    if (!active) return false;
    return pendingFlatItems.some((entry) => entry.item.item_id !== active.item.item_id);
  }, [active, pendingFlatItems]);

  return (
    <div className="space-y-6">
      <PageTitle
        title="Feedback"
        note={
          totalCount > 0
            ? `${submittedCount} of ${totalCount} submitted · Current semester faculty feedback`
            : "Current semester faculty feedback"
        }
      />

      {bannerMsg && (
        <Notice tone="info" title={bannerMsg} onDismiss={() => setBannerMsg(null)} />
      )}

      {totalCount > 0 && (
        <Panel>
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2">
            <span className="text-sm font-medium text-ink-primary">Submission progress</span>
            <span className="figure text-lg tabular-nums text-ink-primary">
              {submittedCount} / {totalCount}
            </span>
          </div>
          <Meter value={pct} status={pct === 100 ? "safe" : pct >= 50 ? "warn" : "danger"} />
        </Panel>
      )}

      {loading && mergedCourses.length === 0 ? (
        <Panel>
          <p className="py-4 text-sm text-ink-secondary">Checking pending feedback on KL ERP...</p>
        </Panel>
      ) : mergedCourses.length === 0 ? (
        <Panel flush>
          <Empty title="No pending feedback right now">
            When faculty feedback opens on KL ERP, pending courses will appear here.
          </Empty>
        </Panel>
      ) : (
        <div className="space-y-4">
          {pendingFlatItems.length === 0 && totalCount > 0 && (
            <Notice tone="info" title={`All ${plural(totalCount, "feedback component")} submitted`}>
              Your completed feedback components are shown below.
            </Notice>
          )}
          <div className="grid gap-4 md:grid-cols-2">
            {mergedCourses.map((course) => {
              const doneInCourse = course.components.filter((c) => c.submitted).length;
              return (
                <Panel key={course.course_code} className="flex flex-col gap-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h2 className="font-semibold text-ink-primary">
                        {readableName(course.course_name) || course.course_code}
                      </h2>
                      <p className="text-xs text-ink-secondary">
                        {course.course_code}
                        {course.semester ? ` · ${course.semester}` : ""}
                      </p>
                    </div>
                    <span className="shrink-0 rounded-full border border-hairline-strong bg-surface-2 px-2.5 py-0.5 text-[11px] font-medium tabular-nums text-ink-secondary">
                      {doneInCourse} / {course.components.length}
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {course.components.map((item) => (
                      <button
                        key={item.item_id}
                        type="button"
                        disabled={item.submitted}
                        onClick={() => void openComponent(course, item)}
                        className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-left text-xs transition-colors ${
                          item.submitted
                            ? "border-status-safe/30 bg-status-safe/10 text-status-safe"
                            : "border-hairline-strong bg-surface-2/60 text-ink-primary hover:border-accent hover:bg-accent/10"
                        }`}
                      >
                        {item.submitted ? (
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden />
                        ) : (
                          <ClipboardCheck className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden />
                        )}
                        <span className="font-semibold">{item.component}</span>
                        <span className="max-w-[160px] truncate text-ink-secondary">
                          {item.faculty_name || item.section}
                        </span>
                        {item.submitted && (
                          <span className="rounded-full bg-status-safe/15 px-1.5 py-0.5 text-[10px] font-semibold">
                            Submitted
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                </Panel>
              );
            })}
          </div>
        </div>
      )}

      {active && (
        <FeedbackFormModal
          courseCode={active.courseCode}
          courseName={active.courseName}
          component={active.item.component}
          facultyName={active.item.faculty_name}
          form={form}
          loading={formLoading}
          loadError={loadError}
          submitError={submitError}
          submitting={submitting}
          hasNext={hasNext}
          onClose={() => {
            if (!submitting) {
              setActive(null);
              setForm(null);
              setLoadError(null);
              setSubmitError(null);
            }
          }}
          onSubmit={handleSubmit}
        />
      )}
    </div>
  );
};
