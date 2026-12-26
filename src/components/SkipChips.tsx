import React from "react";
import { attendanceAdvice, attendanceChips } from "@/lib/attendanceAdvice";
import type { SubjectModeMetrics } from "@/lib/types";

/** "Skip 5 L (≥85%) or Skip 10 P (≥85%)". The full sentence is there on hover and for screen readers. */
export const SkipChips: React.FC<{ metrics: SubjectModeMetrics; className?: string }> = ({ metrics, className = "" }) => {
  const sentence = attendanceAdvice(metrics);
  return (
    <span title={sentence} className={`flex flex-wrap items-center gap-1.5 text-sm ${className}`}>
      <span className="sr-only">{sentence}</span>
      {attendanceChips(metrics).map((chip, i) => (
        <span key={chip} aria-hidden className="inline-flex items-center gap-1.5 whitespace-nowrap">
          {i > 0 && <span className="text-xs text-ink-secondary">or</span>}
          <span className="rounded-lg bg-surface-2 px-2.5 py-1 tabular-nums">{chip}</span>
        </span>
      ))}
    </span>
  );
};
