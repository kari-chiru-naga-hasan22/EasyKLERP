import React, { useEffect, useMemo, useRef, useState } from "react";
import { Download, EyeOff, Share2, Sparkles, X } from "lucide-react";
import { hasClasses } from "@/lib/attendanceMath";
import { computeStudentMetrics } from "@/lib/studentMetrics";
import { getAccentPalette, type StudioAccentId } from "@/lib/themes";
import {
  canvasToBlob,
  deriveStudentVibeTag,
  renderWrappedPosterCanvas,
  type WrappedFormat,
  type WrappedPosterData,
} from "@/lib/wrappedCanvas";
import type {
  AttendanceSubject,
  CgpaResponse,
  ExamsResponse,
  ProfileSummary,
  TcbrMode,
} from "@/lib/types";

interface KlWrappedModalProps {
  isOpen: boolean;
  onClose: () => void;
  academicYear: string;
  semester: string;
  profile: ProfileSummary | null;
  subjects: AttendanceSubject[];
  tcbrMode: TcbrMode;
  cgpaData: CgpaResponse | null;
  exams: ExamsResponse | null;
  accentId: StudioAccentId;
}

export const KlWrappedModal: React.FC<KlWrappedModalProps> = ({
  isOpen,
  onClose,
  academicYear,
  semester,
  profile,
  subjects,
  tcbrMode,
  cgpaData,
  exams,
  accentId,
}) => {
  const [format, setFormat] = useState<WrappedFormat>("story");
  const [hideIdentity, setHideIdentity] = useState(false);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const posterData = useMemo<WrappedPosterData>(() => {
    const metrics = computeStudentMetrics(subjects, tcbrMode);
    const palette = getAccentPalette(accentId);

    // Find top scoring subject from end_results or cgpa courses
    let topCode = "—";
    let topName = "No evaluated courses yet";
    let topMeta = "";

    const endResults = exams?.end_results || [];
    if (endResults.length > 0) {
      const sorted = [...endResults].sort((a, b) => {
        const gpA = parseFloat(String(a.grade_point || a["Grade Point"] || "0"));
        const gpB = parseFloat(String(b.grade_point || b["Grade Point"] || "0"));
        if (gpB !== gpA) return gpB - gpA;
        const totA = Number(a.total_marks ?? a["Total"] ?? 0);
        const totB = Number(b.total_marks ?? b["Total"] ?? 0);
        return totB - totA;
      });
      const best = sorted[0];
      topCode = String(best.course_code || best["Course Code"] || "—");
      topName = String(best.course_name || best["Course Name"] || "");
      const grade = best.grade || best["Grade"] || "";
      const tot = best.total_marks ?? best["Total"];
      topMeta = [grade ? `GRADE ${grade}` : "", tot ? `${tot}/100` : ""]
        .filter(Boolean)
        .join(" · ");
    } else if (cgpaData?.courses?.length) {
      const sorted = [...cgpaData.courses].sort(
        (a, b) => (b.grade_points || 0) - (a.grade_points || 0)
      );
      const best = sorted[0];
      topCode = best.course_code;
      topName = best.course_name;
      topMeta = `GRADE ${best.grade} · ${best.grade_points} GP`;
    } else if (subjects.some((s) => hasClasses(s.modes[tcbrMode]))) {
      const bestAtt = subjects.filter((s) => hasClasses(s.modes[tcbrMode])).sort(
        (a, b) =>
          (b.modes[tcbrMode]?.percentage ?? 0) - (a.modes[tcbrMode]?.percentage ?? 0)
      )[0];
      topCode = bestAtt.course_code;
      topName = bestAtt.course_name;
      topMeta = `${bestAtt.modes[tcbrMode]?.percentage ?? 0}% ATTENDANCE`;
    }

    const latestSgpa =
      cgpaData?.trend && cgpaData.trend.length > 0
        ? cgpaData.trend[cgpaData.trend.length - 1].sgpa
        : null;

    const cgpaVal = cgpaData?.overall_cgpa ?? null;

    return {
      academicYear: academicYear || "2026-2027",
      semester: semester || "Odd Sem",
      studentName: profile?.name || "KL University Student",
      universityId: profile?.university_id || "",
      hideIdentity,
      cgpa: cgpaVal,
      sgpa: latestSgpa,
      topSubjectCode: topCode,
      topSubjectName: topName,
      topSubjectMeta: topMeta,
      overallAttendancePct: metrics.overallWeightedPct,
      totalAttendedHours: metrics.totalAttendedClasses,
      totalConductedHours: metrics.totalConductedClasses,
      condonationSavedInr: metrics.condonationSavedInr,
      condonationStatus: metrics.condonationStatus,
      safeSubjects: metrics.safeCount,
      totalSubjects: metrics.totalSubjects,
      vibeTag: deriveStudentVibeTag(
        cgpaVal,
        metrics.overallWeightedPct,
        metrics.safeCount,
        metrics.totalSubjects
      ),
      accentHex: palette.dark.hex,
      brassHex: "#E5A93C",
    };
  }, [academicYear, semester, profile, subjects, tcbrMode, cgpaData, exams, accentId, hideIdentity]);

  useEffect(() => {
    if (!isOpen || !canvasRef.current) return;
    void renderWrappedPosterCanvas(canvasRef.current, posterData, format);
  }, [isOpen, posterData, format]);

  if (!isOpen) return null;

  const handleDownload = async () => {
    if (!canvasRef.current) return;
    setBusy(true);
    try {
      await renderWrappedPosterCanvas(canvasRef.current, posterData, format);
      const blob = await canvasToBlob(canvasRef.current);
      if (blob) {
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `EasyKLERP-Wrapped-${format}.png`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        setStatusMsg("PNG downloaded!");
        setTimeout(() => setStatusMsg(null), 2500);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleShare = async () => {
    if (!canvasRef.current) return;
    setBusy(true);
    try {
      await renderWrappedPosterCanvas(canvasRef.current, posterData, format);
      const blob = await canvasToBlob(canvasRef.current);
      if (blob && navigator.share && navigator.canShare) {
        const file = new File([blob], `EasyKLERP-Wrapped-${format}.png`, {
          type: "image/png",
        });
        if (navigator.canShare({ files: [file] })) {
          await navigator.share({
            title: "My KL Semester Wrapped",
            text: "Generated with EasyKLERP",
            files: [file],
          });
          setBusy(false);
          return;
        }
      }
      await handleDownload();
    } catch {
      await handleDownload();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl rounded-2xl border border-hairline-strong bg-surface-1 shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-hairline bg-surface-2">
          <div className="flex items-center gap-2.5">
            <Sparkles className="h-4 w-4 text-emerald" />
            <h3 className="font-display text-base font-bold text-ink-primary">
              KL Semester Wrapped
            </h3>
            <span className="rounded-full border border-hairline bg-surface-1 px-2 py-0.5 font-mono text-[10px] text-ink-muted">
              100% Client-Side Canvas
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-ink-muted hover:text-ink-primary hover:bg-surface-1"
            aria-label="Close KL Wrapped modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
          {/* Controls */}
          <div className="md:col-span-5 space-y-4">
            <div className="rounded-xl border border-hairline bg-surface-2/60 p-4 space-y-3">
              <div className="font-mono text-[10px] uppercase tracking-wider text-ink-muted">
                Poster Format
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setFormat("story")}
                  className={`rounded-lg border px-3 py-2 text-left transition-all active:scale-95 ${
                    format === "story"
                      ? "border-emerald bg-emerald/15 text-ink-primary"
                      : "border-hairline bg-surface-1 text-ink-secondary"
                  }`}
                >
                  <div className="font-mono text-xs font-bold">Story / Status</div>
                  <div className="font-mono text-[10px] text-ink-muted">1080 × 1920</div>
                </button>
                <button
                  type="button"
                  onClick={() => setFormat("portrait")}
                  className={`rounded-lg border px-3 py-2 text-left transition-all active:scale-95 ${
                    format === "portrait"
                      ? "border-emerald bg-emerald/15 text-ink-primary"
                      : "border-hairline bg-surface-1 text-ink-secondary"
                  }`}
                >
                  <div className="font-mono text-xs font-bold">Portrait Post</div>
                  <div className="font-mono text-[10px] text-ink-muted">1080 × 1350</div>
                </button>
              </div>
            </div>

            <label className="flex items-center justify-between gap-3 rounded-xl border border-hairline bg-surface-2/60 p-4 cursor-pointer">
              <div className="flex items-center gap-2.5">
                <EyeOff className="h-4 w-4 text-ink-muted" />
                <div>
                  <div className="text-xs font-semibold text-ink-primary">
                    Hide Name &amp; Roll No.
                  </div>
                  <div className="text-[11px] text-ink-muted">
                    Share stats anonymously
                  </div>
                </div>
              </div>
              <input
                type="checkbox"
                checked={hideIdentity}
                onChange={(e) => setHideIdentity(e.target.checked)}
                className="h-4 w-4 accent-emerald rounded"
              />
            </label>

            <div className="flex flex-col gap-2.5 pt-1">
              <button
                type="button"
                disabled={busy}
                onClick={handleDownload}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald px-4 py-2.5 font-mono text-xs font-bold text-canvas hover:opacity-90 active:scale-95 transition-all disabled:opacity-50"
              >
                <Download className="h-4 w-4" />
                <span>Download PNG</span>
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleShare}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-hairline-strong bg-surface-2 px-4 py-2.5 font-mono text-xs font-semibold text-ink-primary hover:bg-surface-1 active:scale-95 transition-all disabled:opacity-50"
              >
                <Share2 className="h-4 w-4" />
                <span>Share Poster</span>
              </button>
              {statusMsg && (
                <div className="text-center font-mono text-[11px] text-emerald">
                  {statusMsg}
                </div>
              )}
            </div>
          </div>

          {/* Live Canvas Preview */}
          <div className="md:col-span-7 flex justify-center bg-canvas/70 rounded-xl border border-hairline p-4">
            <canvas
              ref={canvasRef}
              className="max-h-[65vh] w-auto rounded-lg shadow-xl border border-hairline"
            />
          </div>
        </div>
      </div>
    </div>
  );
};
