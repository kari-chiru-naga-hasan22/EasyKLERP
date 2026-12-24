import React from "react";
import type { AttendanceStatus } from "@/lib/types";

interface StatusBadgeProps {
  status: AttendanceStatus;
  label: string;
}

const STYLES: Record<AttendanceStatus, string> = {
  safe: "bg-status-safe/15 text-status-safe border-status-safe/35",
  warn: "bg-status-warn/15 text-status-warn border-status-warn/35",
  danger: "bg-status-danger/15 text-status-danger border-status-danger/35",
  none: "bg-surface-2 text-ink-secondary border-hairline",
};

const DOT_STYLES: Record<AttendanceStatus, string> = {
  safe: "bg-status-safe",
  warn: "bg-status-warn",
  danger: "bg-status-danger",
  none: "bg-ink-muted",
};

export const StatusBadge: React.FC<StatusBadgeProps> = ({ status, label }) => (
  <span
    className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 font-mono text-xs font-medium tabular-nums ${STYLES[status]}`}
  >
    <span className={`h-1.5 w-1.5 rounded-full ${DOT_STYLES[status]}`} />
    {label}
  </span>
);
