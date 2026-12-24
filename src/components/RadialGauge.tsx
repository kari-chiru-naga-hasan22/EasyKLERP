import React from "react";
import type { AttendanceStatus } from "@/lib/types";

interface RadialGaugeProps {
  value: number;
  size?: number;
  strokeWidth?: number;
  status?: AttendanceStatus;
  label?: string;
  sublabel?: string;
}

const STROKE_VAR: Record<AttendanceStatus, string> = {
  safe: "rgb(var(--status-safe))",
  warn: "rgb(var(--status-warn))",
  danger: "rgb(var(--status-danger))",
  none: "transparent",
};

export const RadialGauge: React.FC<RadialGaugeProps> = ({
  value,
  size = 88,
  strokeWidth = 6,
  status = "safe",
  label,
  sublabel,
}) => {
  const clamped = Math.max(0, Math.min(100, value));
  const center = size / 2;
  const radius = center - strokeWidth - 4;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (clamped / 100) * circumference;

  return (
    <div
      className="relative inline-flex items-center justify-center shrink-0"
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} className="-rotate-90">
        {/* Precision outer instrument ring */}
        <circle
          cx={center}
          cy={center}
          r={radius + strokeWidth / 2 + 2}
          fill="none"
          stroke="var(--border-hairline)"
          strokeWidth={1}
          strokeDasharray="2 4"
        />
        {/* Track */}
        <circle
          cx={center}
          cy={center}
          r={radius}
          fill="none"
          stroke="rgb(var(--bg-surface-2))"
          strokeWidth={strokeWidth}
        />
        {/* Active Arc */}
        <circle
          cx={center}
          cy={center}
          r={radius}
          fill="none"
          stroke={STROKE_VAR[status]}
          strokeWidth={strokeWidth}
          strokeLinecap="butt"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          style={{ transition: "stroke-dashoffset 400ms cubic-bezier(0.22, 1, 0.36, 1)" }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="font-mono text-base font-bold tabular-nums text-ink-primary leading-none">
          {label ?? `${clamped}%`}
        </span>
        {sublabel && (
          <span className="mt-0.5 font-mono text-[9px] uppercase tracking-wider text-ink-muted">
            {sublabel}
          </span>
        )}
      </div>
    </div>
  );
};
