import React from "react";
import { ArrowLeft, CalendarClock, Sparkles } from "lucide-react";

interface EmptyTermCardProps {
  yearLabel: string;
  semLabel: string;
  classworkStart?: string;
  fallbackSemLabel?: string;
  onSwitchToFallback?: () => void;
}

function formatReadableDate(iso?: string): string {
  if (!iso) return "";
  const parts = iso.split("-");
  if (parts.length !== 3) return iso;
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const m = parseInt(parts[1], 10) - 1;
  const d = parseInt(parts[2], 10);
  return `${d} ${months[m] || parts[1]} ${parts[0]}`;
}

export const EmptyTermCard: React.FC<EmptyTermCardProps> = ({
  yearLabel,
  semLabel,
  classworkStart,
  fallbackSemLabel = "Odd Sem",
  onSwitchToFallback,
}) => {
  const readableStart = formatReadableDate(classworkStart);

  return (
    <div className="rounded-xl border border-hairline bg-surface-1 p-6 lg:p-8 flex flex-col items-center text-center gap-3">
      <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-brass/30 bg-brass/10 text-brass">
        <CalendarClock className="h-5 w-5" />
      </div>

      <div className="space-y-1.5 max-w-md">
        <h3 className="font-display text-base font-bold text-ink-primary">
          No courses or attendance records published for {yearLabel} {semLabel} yet.
        </h3>
        <p className="text-xs text-ink-secondary leading-relaxed">
          {readableStart ? (
            <>
              Classwork begins on <strong className="font-mono text-ink-primary">{readableStart}</strong>. Subjects will appear automatically once registered on KLERP.
            </>
          ) : (
            "Subjects and attendance components will appear automatically once registered on KLERP."
          )}
        </p>
      </div>

      {onSwitchToFallback && (
        <button
          type="button"
          onClick={onSwitchToFallback}
          className="mt-1 inline-flex items-center gap-2 rounded-lg bg-emerald px-4 py-2 text-xs font-semibold text-canvas hover:bg-emerald/90 transition-colors shadow-sm"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Switch to {fallbackSemLabel}</span>
        </button>
      )}
    </div>
  );
};
