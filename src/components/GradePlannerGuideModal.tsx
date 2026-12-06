import React, { useEffect } from "react";
import { BookOpen, CheckCircle2, HelpCircle, Sparkles, Target, X } from "lucide-react";

interface GradePlannerGuideModalProps {
  open: boolean;
  onClose: () => void;
}

const GRADE_INTERNAL_FLOORS = [
  { grade: "O", pts: 10, cutoff: "≥90%", minInt: "≥50.0 / 60", math: "50 + 40 = 90" },
  { grade: "A+", pts: 9, cutoff: "≥85%", minInt: "≥45.0 / 60", math: "45 + 40 = 85" },
  { grade: "A", pts: 8, cutoff: "≥80%", minInt: "≥40.0 / 60", math: "40 + 40 = 80" },
  { grade: "B+", pts: 7, cutoff: "≥70%", minInt: "≥30.0 / 60", math: "30 + 40 = 70" },
  { grade: "B", pts: 6, cutoff: "≥60%", minInt: "≥20.0 / 60", math: "20 + 40 = 60" },
  { grade: "C", pts: 5, cutoff: "≥50%", minInt: "≥10.0 / 60", math: "10 + 40 = 50" },
  { grade: "P", pts: 4, cutoff: "≥40%", minInt: "≥0.0 / 60", math: "Needs ≥16/40 Ext" },
];

const COLUMN_CARDS = [
  {
    name: "COURSE & High Credit",
    desc: "Your registered KLERP subjects. High Credit highlights ≥4-credit courses where a +1 grade jump moves your SGPA much faster than a 2-credit course.",
  },
  {
    name: "CREDITS",
    desc: "Exact credits officially assigned on KLERP (including .5 values like 4.5 cr). Locked by default so calculations stay accurate. 0 cr · Non-GPA courses only require Pass (40/100) and are excluded from SGPA/CGPA.",
  },
  {
    name: "TARGET GRADE",
    desc: "The planned grade (O=10 down to P=4). Auto-chosen by the solver or manually editable per row or mobile card.",
  },
  {
    name: "MIN INTERNAL (Mobile: Min Int)",
    desc: "Your constant target benchmark for the selected grade (Target % × Internal Max, e.g. 85% of 60 = 51/60). Stays fixed all semester so you always know the ideal internal pace.",
  },
  {
    name: "INTERNAL GAINED (Mobile: Gained)",
    desc: "Live internal marks fetched from KLERP. 'All filled' means all internal components summing to 60/60 (or 50/50) are published; 'X/60 filled' means some components are still pending.",
  },
  {
    name: "MIN EXTERNAL (Mobile: Min Ext · Two-Phase)",
    desc: "Before 60/60 filled: uses MIN INTERNAL (no false Unreachable warnings mid-sem). Once All filled: locks onto INTERNAL GAINED (Total Target − Internal Gained). Always enforces ≥40% external pass (16/40 or 20/50); '>40 Unreachable' means even 40/40 external cannot hit that cutoff.",
  },
  {
    name: "TOTAL TARGET",
    desc: "Overall marks out of 100 required for the selected grade under standard absolute cutoffs.",
  },
];

const CONTROL_ITEMS = [
  {
    name: "Customize Menu",
    desc: "Opens planner controls for 60/40 vs 50/50 split mode, Re-Auto-Balance, Unlock credits, Cutoffs (≥7.5–9.0), and + Add Course — keeping the main view clean on phones and laptops.",
  },
  {
    name: "60/40 | 50/50 (Inside Customize)",
    desc: "Switches the Internal / External split (auto-matched from Course Handout evaluation plans when available; changes the O internal minimum to 40/50 in 50/50 mode).",
  },
  {
    name: "Re-Auto-Balance & Reset",
    desc: "Re-Auto-Balance (inside Customize) clears manual overrides and re-solves for your Target SGPA. Reset in the planner header restores all live KLERP credits, removed/added courses, and grades.",
  },
  {
    name: "Unlock credits & Cutoffs (Inside Customize)",
    desc: "Unlock credits lets you temporarily edit official credits for what-if tests. Cutoffs shows live badges for cumulative CGPA milestones (≥7.5, ≥8.0, ≥8.5, ≥9.0).",
  },
  {
    name: "Achieved vs Target SGPA",
    desc: "Target is what you ask for; Achieved (= Projected Sem SGPA) is the exact credit-weighted SGPA of the grades shown. It can sit slightly above Target (integer grade points) or below Target if filled internals cap subjects.",
  },
  {
    name: "NEW OVERALL CGPA, Equivalent %, total cr",
    desc: "Recalculates your cumulative CGPA across all completed semesters + this semester ((10 × CGPA) − 7.5 for Equivalent %, ≥7.50 = First Class with Distinction).",
  },
  {
    name: "Trash Icon & + Add Course",
    desc: "Exclude a subject from simulation with the trash icon, or add a hypothetical course inside the Customize menu.",
  },
];

export const GradePlannerGuideModal: React.FC<GradePlannerGuideModalProps> = ({
  open,
  onClose,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 p-0 sm:p-6 backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="grade-planner-guide-title"
    >
      <div
        className="w-full max-w-4xl max-h-[90dvh] overflow-y-auto rounded-t-2xl sm:rounded-2xl border border-hairline-strong bg-surface-1 text-ink-primary shadow-2xl pb-[env(safe-area-inset-bottom)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Sticky Modal Header */}
        <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-hairline bg-surface-1/95 px-4 sm:px-5 py-3.5 sm:py-4 backdrop-blur-md">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald/15 text-emerald">
              <BookOpen className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h2
                id="grade-planner-guide-title"
                className="font-display text-base sm:text-lg font-bold text-ink-primary truncate"
              >
                How the Target SGPA &amp; Grade Planner Works
              </h2>
              <p className="font-mono text-[10px] uppercase tracking-wider text-ink-muted">
                KL University Credit-Weighted Engine · Complete Guide
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close guide"
            className="inline-flex items-center justify-center rounded-lg border border-hairline bg-surface-2 min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 sm:p-2 text-ink-secondary hover:text-ink-primary transition-colors shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-4 sm:p-6 space-y-6 text-xs leading-relaxed">
          {/* Section 1: Featured Callout — 10.00 vs 8.42 */}
          <section className="rounded-xl border border-brass/40 bg-brass/10 p-4 sm:p-5 space-y-3.5">
            <div className="flex items-center gap-2">
              <Target className="h-4 w-4 text-brass shrink-0" />
              <h3 className="font-display text-sm sm:text-base font-bold text-ink-primary">
                Why Can One Student&apos;s SGPA Reach 10.00 While Mine Caps at 8.42?
              </h3>
            </div>

            <p className="text-ink-secondary">
              Once all <strong className="text-ink-primary">60/60</strong> (or 50/50) internal marks are uploaded (
              <span className="font-mono text-emerald font-semibold">● All filled</span>), the highest total you can
              score in that subject is{" "}
              <span className="font-mono font-bold text-ink-primary">Internal Gained + 40</span> (assuming a perfect{" "}
              <span className="font-mono">40/40</span> in the End-Sem exam).
            </p>

            {/* Grade Internal Floors Table */}
            <div className="rounded-lg border border-hairline bg-canvas p-3">
              <div className="font-mono text-[10px] uppercase tracking-wider text-ink-muted mb-2">
                Minimum Finalized Internal Gained Needed (60/40 Split)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 font-mono tabular-nums text-[11px]">
                {GRADE_INTERNAL_FLOORS.map((row) => (
                  <div
                    key={row.grade}
                    className="rounded-md border border-hairline bg-surface-1 px-2.5 py-2 flex items-center justify-between gap-2"
                  >
                    <div>
                      <span className="font-bold text-emerald">{row.grade}</span>{" "}
                      <span className="text-ink-muted">({row.pts} · {row.cutoff})</span>
                    </div>
                    <div className="text-right">
                      <div className="font-semibold text-ink-primary">{row.minInt}</div>
                      <div className="text-[9px] text-ink-muted">{row.math}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-lg border border-emerald/35 bg-emerald/10 p-3 space-y-1.5">
                <div className="font-mono text-[11px] font-bold text-emerald">
                  2 Reasons Another Student&apos;s Slider Hits 10.00
                </div>
                <ul className="space-y-1 text-ink-secondary list-disc pl-4">
                  <li>
                    <strong className="text-ink-primary">Higher Finalized Internals (≥50/60):</strong> Every GPA subject
                    has ≥50/60 internals (e.g. 56.0/60), so <span className="font-mono">O (10)</span> is reachable in every course.
                  </li>
                  <li>
                    <strong className="text-ink-primary">Internals Not Fully Uploaded (&lt;60/60 filled):</strong> When
                    components are still pending on KLERP, the planner keeps <span className="font-mono">O (10)</span>{" "}
                    open until all 60/60 marks arrive.
                  </li>
                </ul>
              </div>
              <div className="rounded-lg border border-hairline bg-canvas p-3 space-y-1.5">
                <div className="font-mono text-[11px] font-bold text-brass">
                  What Happens Above Your Cap &amp; Manual Overrides
                </div>
                <p className="text-ink-secondary">
                  Dragging the slider to <span className="font-mono">9.5</span> or <span className="font-mono">10.0</span>{" "}
                  holds <strong className="text-ink-primary">Achieved</strong> &amp;{" "}
                  <strong className="text-ink-primary">Projected Sem SGPA</strong> at your exact maximum reachable SGPA
                  (e.g. <span className="font-mono text-emerald">8.42</span>).
                </p>
                <p className="text-ink-secondary">
                  You can still change any row&apos;s <span className="font-mono">TARGET GRADE</span> dropdown manually
                  to inspect what it would require — unreachable grades show{" "}
                  <span className="font-mono text-status-danger">&gt;40 (Unreachable)</span> in{" "}
                  <span className="font-mono">MIN EXTERNAL</span>.
                </p>
              </div>
            </div>
          </section>

          {/* Section 2: 3-Step Quick Start */}
          <section className="space-y-2.5">
            <h3 className="font-display text-sm font-bold text-ink-primary flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-emerald" />
              <span>3-Step Quick Start</span>
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {[
                {
                  step: "01",
                  title: "Pick a Target SGPA",
                  body: "Drag the slider, type a value, or tap 7.5 / 8.0 / 8.5 / 9.0 / 9.5.",
                },
                {
                  step: "02",
                  title: "Review Auto-Balanced Grades",
                  body: "The solver upgrades High Credit (≥4 cr) courses first while capping finalized subjects that cannot reach higher grades.",
                },
                {
                  step: "03",
                  title: "Simulate Freely",
                  body: "Override any Target Grade dropdown, open Customize to adjust split mode / add courses, or hit Reset anytime. 100% local — never edits KLERP.",
                },
              ].map((item) => (
                <div
                  key={item.step}
                  className="rounded-xl border border-hairline bg-canvas p-3.5 space-y-1"
                >
                  <div className="font-mono text-[10px] font-bold text-brass">STEP {item.step}</div>
                  <div className="font-display text-xs font-bold text-ink-primary">{item.title}</div>
                  <p className="text-[11px] text-ink-secondary">{item.body}</p>
                </div>
              ))}
            </div>
          </section>

          {/* Section 3: Every Column Explained */}
          <section className="space-y-2.5">
            <h3 className="font-display text-sm font-bold text-ink-primary flex items-center gap-2">
              <HelpCircle className="h-4 w-4 text-brass" />
              <span>Every Column Explained</span>
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {COLUMN_CARDS.map((col) => (
                <div
                  key={col.name}
                  className="rounded-xl border border-hairline bg-canvas p-3.5 space-y-1"
                >
                  <div className="font-mono text-[11px] font-bold text-emerald">{col.name}</div>
                  <p className="text-[11px] text-ink-secondary">{col.desc}</p>
                </div>
              ))}
            </div>
          </section>

          {/* Section 4: Every Button, Badge & Summary Readout */}
          <section className="space-y-2.5">
            <h3 className="font-display text-sm font-bold text-ink-primary flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-emerald" />
              <span>Every Button, Badge &amp; Summary Readout</span>
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {CONTROL_ITEMS.map((item) => (
                <div
                  key={item.name}
                  className="rounded-lg border border-hairline bg-canvas px-3.5 py-2.5 space-y-0.5"
                >
                  <div className="font-mono text-[11px] font-semibold text-brass">{item.name}</div>
                  <p className="text-[11px] text-ink-secondary">{item.desc}</p>
                </div>
              ))}
            </div>
          </section>

          {/* Section 5: Exact KL Formulas & Relative Grading Note */}
          <section className="space-y-2.5">
            <h3 className="font-display text-sm font-bold text-ink-primary">
              Exact KL University Formulas
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 font-mono text-[11px] tabular-nums">
              <div className="rounded-lg border border-hairline bg-canvas p-3">
                <div className="text-[10px] uppercase text-ink-muted mb-1">Semester SGPA</div>
                <div className="text-ink-primary font-semibold">
                  Σ(Credits × Grade Points) ÷ Σ(Credits)
                </div>
                <div className="text-[10px] text-ink-muted mt-1">Excludes 0-credit courses</div>
              </div>
              <div className="rounded-lg border border-hairline bg-canvas p-3">
                <div className="text-[10px] uppercase text-ink-muted mb-1">New Overall CGPA</div>
                <div className="text-ink-primary font-semibold">
                  (Prior Pts + Sem Pts) ÷ (Prior Cr + Sem Cr)
                </div>
                <div className="text-[10px] text-ink-muted mt-1">Raw course-level sum</div>
              </div>
              <div className="rounded-lg border border-hairline bg-canvas p-3">
                <div className="text-[10px] uppercase text-ink-muted mb-1">Equivalent %</div>
                <div className="text-ink-primary font-semibold">(10 × CGPA) − 7.5</div>
                <div className="text-[10px] text-ink-muted mt-1">KL conversion rule</div>
              </div>
            </div>
            <p className="rounded-lg border border-hairline bg-surface-2/60 px-3.5 py-2.5 text-[11px] text-ink-secondary">
              <strong className="text-ink-primary">Relative Grading Disclaimer:</strong> All grade targets (
              <span className="font-mono">C–O</span>) use standard absolute cutoffs (
              <span className="font-mono">O≥90, A+≥85, A≥80, B+≥70, B≥60, C≥50, P≥40</span>). Passing rules (≥40%
              external &amp; ≥40% overall) are exact, while final letter grade boundaries may shift slightly under KL
              University&apos;s relative grading.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
};
