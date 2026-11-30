import React from "react";

interface MadeBySunnyBadgeProps {
  className?: string;
}

export const MadeBySunnyBadge: React.FC<MadeBySunnyBadgeProps> = ({ className = "" }) => {
  return (
    <div
      className={`no-print inline-flex items-center rounded-full border border-hairline/80 dark:border-white/[0.08] bg-surface-1/80 dark:bg-white/[0.02] px-3 py-1 shadow-sm backdrop-blur-md select-none transition-all duration-200 hover:border-hairline-strong dark:hover:border-white/20 ${className}`}
    >
      <span className="text-xs font-medium tracking-wide text-ink-secondary whitespace-nowrap">
        Made by{" "}
        <span className="font-semibold text-[#7A56B8] dark:text-[#C8A8FF] transition-all duration-200 hover:drop-shadow-[0_0_8px_rgba(200,168,255,0.45)] cursor-default">
          Sunny
        </span>
      </span>
    </div>
  );
};
