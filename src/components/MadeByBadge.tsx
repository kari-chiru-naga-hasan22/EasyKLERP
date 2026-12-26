import React from "react";

interface MadeByBadgeProps {
  size?: "sm" | "md";
  className?: string;
}

/** Purely visual, non-interactive creator signature pill. */
export const MadeByBadge: React.FC<MadeByBadgeProps> = ({
  size = "sm",
  className = "",
}) => {
  const sizeClass =
    size === "md" ? "px-3 py-1 text-xs" : "px-2.5 py-0.5 text-[11px]";

  return (
    <span
      className={`no-print inline-flex cursor-default select-none items-center gap-1.5 whitespace-nowrap rounded-full border border-accent/35 bg-accent/10 font-medium leading-tight tracking-tight text-ink-secondary dark:bg-accent/15 ${sizeClass} ${className}`}
    >
      <span
        aria-hidden
        className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent ring-2 ring-accent/25"
      />
      <span>
        Made by{" "}
        <span className="font-bold tracking-tight text-accent">Sunny</span>
      </span>
    </span>
  );
};
