import React from "react";

interface MadeBySunnyBadgeProps {
  className?: string;
}

export const MadeBySunnyBadge: React.FC<MadeBySunnyBadgeProps> = ({ className = "" }) => {
  return (
    <div
      className={`no-print text-[11px] leading-tight font-medium text-ink-secondary whitespace-nowrap select-none ${className}`}
    >
      Made by{" "}
      <span className="font-semibold text-emerald">
        Sunny
      </span>
    </div>
  );
};
