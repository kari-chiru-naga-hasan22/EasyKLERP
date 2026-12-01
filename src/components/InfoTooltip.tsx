import React, { useEffect, useRef, useState } from "react";
import { HelpCircle } from "lucide-react";

interface InfoTooltipProps {
  text: string;
  align?: "center" | "left" | "right";
  children?: React.ReactNode;
}

export const InfoTooltip: React.FC<InfoTooltipProps> = ({
  text,
  align = "center",
  children,
}) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("touchstart", handleOutside);
    document.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("touchstart", handleOutside);
      document.removeEventListener("keydown", handleEsc);
    };
  }, [open]);

  const posClass =
    align === "left"
      ? "left-0"
      : align === "right"
        ? "right-0"
        : "left-1/2 -translate-x-1/2";

  return (
    <span
      ref={containerRef}
      className="relative inline-flex items-center gap-1 group"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      {children}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((prev) => !prev);
        }}
        aria-label={text}
        className="inline-flex items-center justify-center rounded-full text-ink-muted hover:text-emerald focus:outline-none transition-colors"
      >
        <HelpCircle className="h-3 w-3" />
      </button>

      {open && (
        <span
          role="tooltip"
          className={`absolute bottom-full mb-2 z-40 w-56 rounded-lg border border-hairline-strong bg-surface-2 px-2.5 py-2 text-[11px] font-sans font-normal normal-case tracking-normal leading-snug text-ink-primary shadow-xl pointer-events-none ${posClass}`}
        >
          {text}
        </span>
      )}
    </span>
  );
};
