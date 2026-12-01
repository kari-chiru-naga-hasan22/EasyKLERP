import React, { useEffect } from "react";
import {
  AlertTriangle,
  BookOpen,
  Calendar,
  CheckCircle2,
  Compass,
  HelpCircle,
  Scale,
  SlidersHorizontal,
  X,
} from "lucide-react";

interface CalculatorGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const CalculatorGuideModal: React.FC<CalculatorGuideModalProps> = ({
  isOpen,
  onClose,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleEsc);
    return () => window.removeEventListener("keydown", handleEsc);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-3xl max-h-[90vh] flex flex-col rounded-2xl border border-hairline bg-surface-1 shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-hairline px-5 sm:px-6 py-4 bg-surface-2/60">
          <div className="flex items-center gap-2.5">
            <div className="rounded-lg bg-emerald/15 p-2 text-emerald">
              <HelpCircle className="h-5 w-5" />
            </div>
            <div>
              <h3 className="font-display text-base font-bold text-ink-primary">
                How KL Attendance &amp; Bunk Planner Works
              </h3>
              <p className="text-xs text-ink-secondary">
                Plain-English guide to weights, TCBR modes, and full-semester projections
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close guide"
            className="rounded-lg p-1.5 text-ink-muted hover:text-ink-primary hover:bg-surface-2 transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable 4-Card Visual Guide */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-4 text-xs">
          {/* Card 1: Weights & Ceiling Rounding */}
          <section className="rounded-xl border border-hairline bg-canvas p-4 space-y-3">
            <div className="flex items-center gap-2">
              <Scale className="h-4 w-4 text-emerald shrink-0" />
              <h4 className="font-display text-sm font-bold text-ink-primary">
                1. How KL Attendance Weights Work (100 · 100 · 50 · 25)
              </h4>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono">
              <div className="rounded-lg border border-hairline bg-surface-1 p-2.5">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-brass">L</span>
                  <span className="text-[11px] font-bold text-ink-primary tabular-nums">100</span>
                </div>
                <div className="mt-1 font-sans text-[11px] text-ink-secondary">Lecture (1 hr)</div>
                <div className="mt-1.5 h-1.5 rounded-full bg-emerald" />
              </div>
              <div className="rounded-lg border border-hairline bg-surface-1 p-2.5">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-brass">T</span>
                  <span className="text-[11px] font-bold text-ink-primary tabular-nums">100</span>
                </div>
                <div className="mt-1 font-sans text-[11px] text-ink-secondary">Tutorial (1 hr)</div>
                <div className="mt-1.5 h-1.5 rounded-full bg-brass" />
              </div>
              <div className="rounded-lg border border-hairline bg-surface-1 p-2.5">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-brass">P</span>
                  <span className="text-[11px] font-bold text-ink-primary tabular-nums">50</span>
                </div>
                <div className="mt-1 font-sans text-[11px] text-ink-secondary">Practical (1 hr)</div>
                <div className="mt-1.5 h-1.5 w-1/2 rounded-full bg-status-safe/80" />
              </div>
              <div className="rounded-lg border border-hairline bg-surface-1 p-2.5">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-brass">S</span>
                  <span className="text-[11px] font-bold text-ink-primary tabular-nums">25</span>
                </div>
                <div className="mt-1 font-sans text-[11px] text-ink-secondary">Skilling (1 hr)</div>
                <div className="mt-1.5 h-1.5 w-1/4 rounded-full bg-ink-secondary" />
              </div>
            </div>

            <div className="rounded-lg border border-emerald/30 bg-emerald/10 px-3 py-2 text-[11px] text-ink-primary leading-relaxed">
              <strong>Simple takeaway:</strong> Skipping <strong>1 Lecture</strong> affects your attendance as much as skipping <strong>2 Practicals</strong> or <strong>4 Skill hours</strong>. KL always rounds up to the next whole number (ceiling rule: <span className="font-mono font-semibold">84.01% → 85%</span>).
            </div>
          </section>

          {/* Card 2: 3-Way TCBR Switcher */}
          <section className="rounded-xl border border-hairline bg-canvas p-4 space-y-3">
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="h-4 w-4 text-brass shrink-0" />
              <h4 className="font-display text-sm font-bold text-ink-primary">
                2. The 3-Way TCBR Switcher Explained
              </h4>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="rounded-lg border border-hairline bg-surface-1 p-3 space-y-1">
                <div className="font-semibold text-emerald">Official Portal</div>
                <p className="text-[11px] text-ink-secondary leading-relaxed">
                  Matches KLERP exactly — subtracts TCBR only on components where <span className="font-mono text-ink-primary">Fr Date = Y</span>.
                </p>
              </div>
              <div className="rounded-lg border border-hairline bg-surface-1 p-3 space-y-1">
                <div className="font-semibold text-brass">All TCBR Included</div>
                <p className="text-[11px] text-ink-secondary leading-relaxed">
                  Shows your real attendance once pending <span className="font-mono text-ink-primary">Fr Date = N</span> TCBRs are approved.
                </p>
              </div>
              <div className="rounded-lg border border-hairline bg-surface-1 p-3 space-y-1">
                <div className="font-semibold text-ink-primary">Raw (No TCBR)</div>
                <p className="text-[11px] text-ink-secondary leading-relaxed">
                  Your raw attendance without any TCBR benefit.
                </p>
              </div>
            </div>

            <p className="text-[11px] text-ink-muted font-mono">
              Note: TCBR reduces Total Conducted hours (it does not add to Attended).
            </p>
          </section>

          {/* Card 3: 3-Step Bunk Planner */}
          <section className="rounded-xl border border-hairline bg-canvas p-4 space-y-3">
            <div className="flex items-center gap-2">
              <Compass className="h-4 w-4 text-emerald shrink-0" />
              <h4 className="font-display text-sm font-bold text-ink-primary">
                3. How to Use the Full-Sem Bunk Planner (3 Steps)
              </h4>
            </div>

            <div className="space-y-2.5 text-[11px] text-ink-secondary leading-relaxed">
              <div className="flex items-start gap-2.5 rounded-lg border border-hairline bg-surface-1 p-3">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald/15 font-mono text-[10px] font-bold text-emerald">
                  1
                </span>
                <div>
                  <strong className="text-ink-primary">Check Your Calendar &amp; Holidays:</strong> Click the <span className="inline-flex items-center gap-1 font-mono text-ink-primary"><Calendar className="h-3 w-3 text-emerald" /> Calendar</span> pill at the top to confirm your track (Regular vs. Trimester), exam weeks, and extra holidays (like Sankranti breaks).
                </div>
              </div>

              <div className="flex items-start gap-2.5 rounded-lg border border-hairline bg-surface-1 p-3">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald/15 font-mono text-[10px] font-bold text-emerald">
                  2
                </span>
                <div>
                  <strong className="text-ink-primary">Review Auto-Estimated Remaining Classes (<span className="font-mono">Est. Rem</span>):</strong> EasyKLERP multiplies your weekly Timetable hours by remaining working days up to your track&apos;s <strong>Last Instruction Day</strong>.
                </div>
              </div>

              <div className="flex items-start gap-2.5 rounded-lg border border-hairline bg-surface-1 p-3">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald/15 font-mono text-[10px] font-bold text-emerald">
                  3
                </span>
                <div>
                  <strong className="text-ink-primary">Test Bunks or Self-Check Manually:</strong> Use <span className="font-mono text-ink-primary">+ / -</span> under <strong>Planned Bunks</strong> to see your final end-of-sem percentage live. Want to test a custom scenario or check when a term has ended? <strong>Every box (<span className="font-mono">Weekly Hrs</span>, <span className="font-mono">Attended</span>, <span className="font-mono">Conducted</span>, <span className="font-mono">Est. Rem</span>, <span className="font-mono">Sem Total</span>) is editable</strong> — hit <strong>Reset to Auto</strong> anytime to return to KLERP data.
                </div>
              </div>
            </div>
          </section>

          {/* Card 4: Status Thresholds Legend */}
          <section className="rounded-xl border border-hairline bg-canvas p-4 space-y-3">
            <div className="flex items-center gap-2">
              <BookOpen className="h-4 w-4 text-brass shrink-0" />
              <h4 className="font-display text-sm font-bold text-ink-primary">
                4. Status Thresholds Legend
              </h4>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="rounded-lg border border-status-safe/35 bg-status-safe/10 p-3">
                <div className="flex items-center gap-1.5 font-mono font-bold text-status-safe">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>Safe (≥85%)</span>
                </div>
                <p className="mt-1 text-[11px] text-ink-secondary">
                  Eligible for end exams with zero condonation fee.
                </p>
              </div>

              <div className="rounded-lg border border-status-warn/35 bg-status-warn/10 p-3">
                <div className="flex items-center gap-1.5 font-mono font-bold text-status-warn">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  <span>Condonation (75–84%)</span>
                </div>
                <p className="mt-1 text-[11px] text-ink-secondary">
                  Requires a flat <span className="font-mono">₹500</span> condonation fee per semester (covers all subjects in 75–84%) + approval.
                </p>
              </div>

              <div className="rounded-lg border border-status-danger/35 bg-status-danger/10 p-3">
                <div className="flex items-center gap-1.5 font-mono font-bold text-status-danger">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  <span>Detention Risk (&lt;75%)</span>
                </div>
                <p className="mt-1 text-[11px] text-ink-secondary">
                  Risk of detention — follow the <span className="font-mono">Min Attend</span> recovery count.
                </p>
              </div>
            </div>
          </section>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end border-t border-hairline px-6 py-3.5 bg-surface-2/40">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-emerald px-5 py-1.5 font-medium text-xs text-canvas hover:bg-emerald/90 transition-colors"
          >
            Got it
          </button>
        </div>
      </div>
    </div>
  );
};
