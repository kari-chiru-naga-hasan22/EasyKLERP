import React from "react";
import type { AttendanceStatus } from "@/lib/types";

interface StatusBadgeProps {
  status: AttendanceStatus;
  label: string;
}

const STYLES: Record<AttendanceStatus, string> = {
  safe: "bg-[#2F9E66]/15 text-[#4CC38A] border-[#2F9E66]/35",
  warn: "bg-[#D99B26]/15 text-[#EAB64D] border-[#D99B26]/35",
  danger: "bg-[#D1493F]/15 text-[#EC756C] border-[#D1493F]/35",
};

export const StatusBadge: React.FC<StatusBadgeProps> = ({ status, label }) => (
  <span
    className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-medium tabular-nums ${STYLES[status]}`}
  >
    <span
      className={`h-1.5 w-1.5 rounded-full ${
        status === "safe"
          ? "bg-[#2F9E66]"
          : status === "warn"
            ? "bg-[#D99B26]"
            : "bg-[#D1493F]"
      }`}
    />
    {label}
  </span>
);
