import React, { useState, useEffect, useMemo, useRef } from "react";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Filter, Search, Award, Plus, Trash2, Target, Sparkles, CheckCircle2, AlertTriangle, Copy, Check, Lock, Unlock, RotateCcw, BookOpen, ChevronDown, ChevronUp, HelpCircle, SlidersHorizontal } from "lucide-react";
import { AnimatedNumber } from "@/components/AnimatedNumber";
import { GradePlannerGuideModal } from "@/components/GradePlannerGuideModal";
import { usePrivacy } from "@/context/PrivacyContext";
import { launchSubtleConfetti } from "@/lib/confetti";
import { CGPA_MARKS_PREFIX } from "@/lib/cache";
import { copyToClipboard, formatResultsCgpaWhatsApp } from "@/lib/whatsappCopy";
import type { AttendanceSubject, CgpaResponse, ConsolidateMarks, CourseItem } from "@/lib/types";
import { api } from "@/lib/api";
import {
  computeCreditWeightedGpa,
  computeWhatIfProjection,
  formatCredits,
  getDegreeClassification,
  getEquivalentPercentage,
  SELECTABLE_GRADES,
  type KlGrade,
  type WhatIfCourseItem,
} from "@/lib/cgpaMath";
import {
  GRADE_CUTOFFS_PCT,
  computeFilledInternalStats,
  detectCompletedTerm,
  solveGradesForTargetSgpa,
  type SgpaCourseInput,
} from "@/lib/sgpaSolver";

interface CgpaPageProps {
  cgpa: CgpaResponse | null;
  loading: boolean;
  isDemo?: boolean;
  /** University ID; keeps saved marks separate per student. */
  userKey?: string;
  activeSubjects?: AttendanceSubject[];
  activeCourses?: CourseItem[];
  coursesLoading?: boolean;
  studyYear?: number;
  selectedYearLabel?: string;
  selectedSemLabel?: string;
  onSwitchToActiveTerm?: () => void;
  onOpenWrapped?: () => void;
}

const EMPTY_SUBJECTS: AttendanceSubject[] = [];
const EMPTY_COURSES: CourseItem[] = [];

/** A retaken course has one set of marks per term. */
const marksKey = (c: { course_code: string; term?: string }) => `${c.course_code}|${c.term || ""}`;

const hasAnyMark = (m?: ConsolidateMarks | null) =>
  Boolean(m && [m.internal_marks, m.external_marks, m.total_marks].some((v) => v != null));

function readSavedMarks(storageKey: string | null): Record<string, ConsolidateMarks> {
  if (!storageKey) return {};
  try {
    const parsed = JSON.parse(localStorage.getItem(storageKey) || "{}");
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

const InfoTip: React.FC<{ text: string; align?: "left" | "right" }> = ({ text, align = "left" }) => {
  const [open, setOpen] = useState(false);
  return (
    <span className="relative inline-flex items-center align-middle ml-1">
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
        onBlur={() => setOpen(false)}
        aria-label={text}
        className="inline-flex h-3.5 w-3.5 items-center justify-center rounded-full text-ink-muted hover:text-emerald focus:outline-none focus:text-emerald"
      >
        <HelpCircle className="h-3 w-3" />
      </button>
      {open && (
        <span
          role="tooltip"
          className={`absolute bottom-full mb-1.5 z-30 w-56 max-w-[min(14rem,calc(100vw-2rem))] rounded-lg border border-hairline-strong bg-surface-1 px-2.5 py-2 text-[10px] font-sans font-normal normal-case tracking-normal text-ink-secondary shadow-xl leading-relaxed pointer-events-none ${
            align === "right" ? "right-0" : "left-1/2 -translate-x-1/2"
          }`}
        >
          {text}
        </span>
      )}
    </span>
  );
};

export const CgpaPage: React.FC<CgpaPageProps> = ({ cgpa, loading, ...rest }) => {
  if (!cgpa) {
    return (
      <div className="rounded-xl border border-hairline bg-surface-1 p-8 text-xs font-mono text-ink-secondary">
        {loading ? "Loading CGPA & semester history..." : "CGPA data unavailable."}
      </div>
    );
  }
  return <CgpaContent key={rest.userKey || "none"} cgpa={cgpa} {...rest} />;
};

// Only rendered once CGPA data exists, so none of its hooks can be skipped between renders.
const CgpaContent: React.FC<Omit<CgpaPageProps, "loading" | "cgpa"> & { cgpa: CgpaResponse }> = ({
  cgpa,
  isDemo = false,
  userKey = "",
  activeSubjects = EMPTY_SUBJECTS,
  activeCourses = EMPTY_COURSES,
  coursesLoading = false,
  studyYear = 3,
  selectedYearLabel,
  selectedSemLabel,
  onSwitchToActiveTerm,
  onOpenWrapped,
}) => {
  const { privacyBlur } = usePrivacy();
  const [copiedWa, setCopiedWa] = useState(false);
  const [unlockCredits, setUnlockCredits] = useState(false);
  const [targetSemSgpa, setTargetSemSgpa] = useState<number>(8.5);
  const [defaultSplit, setDefaultSplit] = useState<"60/40" | "50/50">("60/40");
  const [manualGrades, setManualGrades] = useState<Record<string, KlGrade>>({});
  const [guideOpen, setGuideOpen] = useState(false);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [capBreakdownOpen, setCapBreakdownOpen] = useState(false);
  const [quickGuideOpen, setQuickGuideOpen] = useState(false);
  const [simulateCompletedAnyway, setSimulateCompletedAnyway] = useState(false);
  const celebratedRef = useRef<{ p75: boolean; p90: boolean }>({ p75: false, p90: false });
  const prevProjRef = useRef<number | null>(null);

  const buildOfficialWhatIfList = (prevList: WhatIfCourseItem[] = []): WhatIfCourseItem[] => {
    const prevByCode = new Map<string, WhatIfCourseItem>();
    for (const item of prevList) {
      prevByCode.set(item.course_code.trim().toUpperCase(), item);
    }

    const publishedCodes = new Set(
      (cgpa?.courses || []).map((c) => c.course_code.trim().toUpperCase())
    );

    const officialByCode = new Map<string, CourseItem>();
    for (const c of activeCourses) {
      officialByCode.set(c.course_code.trim().toUpperCase(), c);
    }

    const seen = new Set<string>();
    const list: WhatIfCourseItem[] = [];

    for (const c of activeCourses) {
      const code = c.course_code.trim().toUpperCase();
      if (!code || seen.has(code)) continue;
      seen.add(code);
      const prev = prevByCode.get(code);
      const officialCr =
        typeof c.credits === "number" && !Number.isNaN(c.credits) ? c.credits : null;
      list.push({
        course_code: c.course_code,
        course_name: c.course_name,
        credits:
          unlockCredits && prev && prev.credits !== null ? prev.credits : officialCr,
        officialCredits: officialCr,
        grade: prev?.grade || "A+",
        isOfficial: officialCr !== null,
        isPublished: publishedCodes.has(code),
      });
    }

    for (const s of activeSubjects) {
      const code = s.course_code.trim().toUpperCase();
      if (!code || seen.has(code)) continue;
      seen.add(code);
      const prev = prevByCode.get(code);
      const official = officialByCode.get(code);
      const officialCr =
        typeof official?.credits === "number" && !Number.isNaN(official.credits)
          ? official.credits
          : null;
      list.push({
        course_code: s.course_code,
        course_name: s.course_name,
        credits:
          unlockCredits && prev && prev.credits !== null ? prev.credits : officialCr,
        officialCredits: officialCr,
        grade: prev?.grade || "A+",
        isOfficial: officialCr !== null,
        isPublished: publishedCodes.has(code),
      });
    }

    for (const prev of prevList) {
      if (prev.isCustom) {
        list.push(prev);
      }
    }

    return list;
  };

  // Course-level What-If Semester Planner
  const [whatIfCourses, setWhatIfCourses] = useState<WhatIfCourseItem[]>(() =>
    buildOfficialWhatIfList([])
  );

  useEffect(() => {
    setWhatIfCourses((prev) => buildOfficialWhatIfList(prev));
  }, [activeSubjects, activeCourses, cgpa.courses, unlockCredits]);

  const [newCourseCode, setNewCourseCode] = useState("");
  const [newCourseName, setNewCourseName] = useState("");
  const [newCourseCredits, setNewCourseCredits] = useState<number>(3);

  // Filter & Search states
  const [selectedTerm, setSelectedTerm] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState<string>("");

  // Persistent marks cache & progressive hydration status
  const marksStorageKey = isDemo || !userKey ? null : `${CGPA_MARKS_PREFIX}${userKey}`;
  const [marksCache, setMarksCache] = useState<Record<string, ConsolidateMarks>>(() =>
    readSavedMarks(marksStorageKey)
  );
  const [hydratingTerms, setHydratingTerms] = useState<Set<string>>(new Set());
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});

  // Distinct terms from course grades list, sorted newest-first by term_sort_key
  const availableTerms = useMemo(() => {
    if (!cgpa?.courses) return [];
    const termKeyMap = new Map<string, number>();
    cgpa.courses.forEach((c) => {
      const label = c.term_label || c.term;
      if (label) {
        const key = c.term_sort_key ?? 0;
        if (!termKeyMap.has(label) || key > (termKeyMap.get(label) ?? 0)) {
          termKeyMap.set(label, key);
        }
      }
    });
    return Array.from(termKeyMap.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([label]) => label);
  }, [cgpa?.courses]);

  // Progressive Hydration: Fetch internal/external marks per semester in background
  useEffect(() => {
    if (!cgpa?.courses || cgpa.courses.length === 0) return;

    // Group courses by term
    const termGroups: Record<string, typeof cgpa.courses> = {};
    cgpa.courses.forEach((c) => {
      const t = c.term || "Semester";
      if (!termGroups[t]) termGroups[t] = [];
      termGroups[t].push(c);
    });

    Object.entries(termGroups).forEach(([termName, coursesInTerm]) => {
      // Find courses that don't have marks cached yet
      const missing = coursesInTerm.filter(
        (c) =>
          !marksCache[marksKey(c)] &&
          (c.internal_marks === undefined || c.internal_marks === null) &&
          (c.detail_url || isDemo)
      );

      if (missing.length === 0 || hydratingTerms.has(termName)) return;

      setHydratingTerms((prev) => new Set(prev).add(termName));

      api
        .cgpaMarks(missing.map((c) => ({ detail_url: c.detail_url })), isDemo)
        .then((res) => {
          // Keep only courses with real marks, so the empty ones are asked for again next time
          const found: Record<string, ConsolidateMarks> = {};
          missing.forEach((c, i) => {
            const marks = res.marks[i];
            if (marks && hasAnyMark(marks)) found[marksKey(c)] = marks;
          });
          if (Object.keys(found).length === 0) return;
          setMarksCache((prev) => ({ ...prev, ...found }));
          if (marksStorageKey) {
            try {
              localStorage.setItem(
                marksStorageKey,
                JSON.stringify({ ...readSavedMarks(marksStorageKey), ...found })
              );
            } catch {
              // Storage full or blocked: the marks still show for this visit
            }
          }
        })
        .catch(() => {})
        .finally(() => {
          setHydratingTerms((prev) => {
            const next = new Set(prev);
            next.delete(termName);
            return next;
          });
        });
    });
  }, [cgpa?.courses, isDemo]);

  // The university's own CGPA comes first; the course list is only used when it is missing
  const rawBase = computeCreditWeightedGpa(cgpa.courses || []);
  const effectiveBaseCgpa = cgpa.overall_cgpa > 0 ? cgpa.overall_cgpa : rawBase.gpa;
  const effectiveBaseCredits = rawBase.totalCredits > 0 ? rawBase.totalCredits : cgpa.total_credits;

  const splitCfg =
    defaultSplit === "50/50"
      ? { internalMax: 50, externalMax: 50 }
      : { internalMax: 60, externalMax: 40 };

  const activeCourseByCode = new Map<string, CourseItem>();
  for (const ac of activeCourses) {
    activeCourseByCode.set(ac.course_code.trim().toUpperCase(), ac);
  }

  const solverInputs: SgpaCourseInput[] = whatIfCourses.map((wc) => {
    const ac = activeCourseByCode.get(wc.course_code.trim().toUpperCase());
    const stats = computeFilledInternalStats(ac?.components);
    const liveInternalGained =
      stats.internalGained !== null
        ? stats.internalGained
        : ac && ac.total_weighted > 0
          ? ac.total_weighted
          : null;
    return {
      course_code: wc.course_code,
      course_name: wc.course_name,
      credits: wc.credits,
      internalScored: liveInternalGained,
      filledInternalWeight: stats.filledInternalWeight,
      internalMax: ac?.evaluation_plan?.internal_max || null,
      externalMax: ac?.evaluation_plan?.external_max || null,
    };
  });

  const solverResult = solveGradesForTargetSgpa(
    solverInputs,
    targetSemSgpa,
    splitCfg,
    Object.keys(manualGrades).length > 0 ? manualGrades : undefined
  );
  const solvedByCode = new Map(
    solverResult.courses.map((sc) => [sc.course_code.trim().toUpperCase(), sc])
  );

  // Compute max mathematically reachable SGPA ceiling (Target = 10.00, no manual overrides)
  const maxReachableResult = solveGradesForTargetSgpa(solverInputs, 10, splitCfg);
  const maxReachableSgpa = maxReachableResult.achievedSgpa;
  const isSgpaCapped =
    maxReachableResult.gpaCredits > 0 && targetSemSgpa > maxReachableSgpa + 0.005;

  const NEXT_HIGHER_GRADE: Partial<Record<KlGrade, KlGrade>> = {
    P: "C",
    C: "B",
    B: "B+",
    "B+": "A",
    A: "A+",
    "A+": "O",
  };
  const cappedSubjects = maxReachableResult.courses
    .filter((c) => (c.credits ?? 0) > 0 && c.isInternalComplete && c.grade !== "O")
    .map((c) => {
      const gained = c.internalGained ?? 0;
      const maxTotal = Math.round((gained + c.externalMax) * 10) / 10;
      const nextG = NEXT_HIGHER_GRADE[c.grade] || "O";
      const nextCutoff = GRADE_CUTOFFS_PCT[nextG] ?? 90;
      const shortBy = Math.max(0, Math.round((nextCutoff - maxTotal) * 10) / 10);
      return {
        ...c,
        gained,
        maxTotal,
        nextG,
        shortBy,
      };
    });

  // Single source of truth: sync projection directly from solverResult grades
  const effectiveWhatIfCourses: WhatIfCourseItem[] = whatIfCourses.map((wc) => {
    if (wc.credits === 0) {
      return { ...wc, grade: "P" };
    }
    const solved = solvedByCode.get(wc.course_code.trim().toUpperCase());
    return {
      ...wc,
      grade: solved?.grade || wc.grade,
    };
  });

  const whatIfProj = computeWhatIfProjection(
    cgpa.courses || [],
    effectiveWhatIfCourses,
    cgpa.overall_cgpa,
    cgpa.total_credits
  );

  // Subtle confetti celebration once when What-If CGPA crosses 7.50 or 9.00
  const projVal = whatIfProj.newCgpa;
  useEffect(() => {
    const prev = prevProjRef.current;
    prevProjRef.current = projVal;
    if (prev === null || projVal === prev) return;
    if (prev < 7.5 && projVal >= 7.5 && !celebratedRef.current.p75) {
      celebratedRef.current.p75 = true;
      launchSubtleConfetti();
    } else if (prev < 9.0 && projVal >= 9.0 && !celebratedRef.current.p90) {
      celebratedRef.current.p90 = true;
      launchSubtleConfetti();
    }
  }, [projVal]);

  // Leave room below the lowest semester; a fixed 6-10 axis hid anything under 6
  const trend = cgpa.trend || [];
  const lowestPoint = Math.min(6.5, ...trend.flatMap((t) => [t.sgpa, t.cgpa]));
  const trendFloor = Math.max(0, Math.floor(lowestPoint - 0.5));

  const eqPct = getEquivalentPercentage(effectiveBaseCgpa);
  const degreeClass = getDegreeClassification(effectiveBaseCgpa);

  const completedTerm = detectCompletedTerm(
    selectedYearLabel,
    selectedSemLabel,
    cgpa.courses || [],
    cgpa.trend || []
  );

  const addCustomWhatIfCourse = (e: React.FormEvent) => {
    e.preventDefault();
    const code = newCourseCode.trim().toUpperCase();
    if (!code) return;
    setWhatIfCourses((prev) => [
      ...prev,
      {
        course_code: code,
        course_name: newCourseName.trim() || `Course ${code}`,
        credits: Math.max(0, Number.isFinite(newCourseCredits) ? newCourseCredits : 3),
        grade: "A+",
        isCustom: true,
      },
    ]);
    setNewCourseCode("");
    setNewCourseName("");
    setNewCourseCredits(3);
  };

  // Filtered courses based on selected term & search
  const filteredCourses = (cgpa.courses || []).filter((c) => {
    const label = c.term_label || c.term;
    if (selectedTerm !== "ALL" && label !== selectedTerm) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      const code = (c.course_code || "").toLowerCase();
      const name = (c.course_name || "").toLowerCase();
      const grade = (c.grade || "").toLowerCase();
      return code.includes(q) || name.includes(q) || grade.includes(q);
    }
    return true;
  });

  // Group filtered courses chronologically (newest-first) with precomputed or derived SGPA
  const semesterGroups = useMemo(() => {
    const summaryByLabel = new Map(
      (cgpa.semester_summaries || []).map((s) => [s.term_label, s])
    );
    const map = new Map<string, { sortKey: number; items: typeof filteredCourses }>();
    for (const c of filteredCourses) {
      const label = c.term_label || c.term || "Other / Unmapped";
      const existing = map.get(label);
      const sortKey = c.term_sort_key ?? 0;
      if (existing) {
        existing.items.push(c);
        if (sortKey > existing.sortKey) existing.sortKey = sortKey;
      } else {
        map.set(label, { sortKey, items: [c] });
      }
    }
    return Array.from(map.entries())
      .sort((a, b) => b[1].sortKey - a[1].sortKey)
      .map(([termLabel, { sortKey, items }]) => {
        const pre = summaryByLabel.get(termLabel);
        const totalCr = items.reduce((acc, i) => acc + (i.credits || 0), 0);
        const weighted = items.reduce((acc, i) => acc + (i.credits || 0) * (i.grade_points || 0), 0);
        const sgpa = pre ? pre.sgpa : totalCr > 0 ? Math.round((weighted / totalCr) * 100) / 100 : 0;
        return {
          termLabel,
          sortKey,
          items,
          courseCount: items.length,
          credits: pre && !searchQuery.trim() ? pre.credits : Math.round(totalCr * 10) / 10,
          sgpa,
        };
      });
  }, [filteredCourses, cgpa.semester_summaries, searchQuery]);

  const allGroupsExpanded =
    semesterGroups.length > 0 &&
    semesterGroups.every((g, idx) =>
      expandedGroups[g.termLabel] !== undefined ? expandedGroups[g.termLabel] : idx === 0
    );

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3 pb-4 border-b border-hairline">
        <div>
          <div className="font-mono text-[10px] uppercase tracking-widest text-ink-muted">
            Academic Trajectory · KL Credit-Weighted Engine
          </div>
          <h1 className="mt-1 font-display text-2xl lg:text-3xl font-bold tracking-tight text-ink-primary">
            My CGPA &amp; Grade Planner
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2 font-mono text-xs tabular-nums">
          {onOpenWrapped && (
            <button
              type="button"
              onClick={onOpenWrapped}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald/40 bg-emerald/10 px-3 py-1.5 text-emerald font-semibold hover:bg-emerald/20 active:scale-95 transition-all"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>KL Wrapped</span>
            </button>
          )}
          <button
            type="button"
            onClick={async () => {
              const latestSgpa = cgpa.trend?.length ? cgpa.trend[cgpa.trend.length - 1].sgpa : null;
              const ok = await copyToClipboard(
                formatResultsCgpaWhatsApp({
                  title: "KL CGPA & Academic Summary",
                  cgpa: effectiveBaseCgpa,
                  sgpa: latestSgpa,
                  cgpaData: cgpa,
                })
              );
              if (ok) {
                setCopiedWa(true);
                setTimeout(() => setCopiedWa(false), 2000);
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-hairline bg-surface-1 px-3 py-1.5 text-ink-primary hover:bg-surface-2 active:scale-95 transition-all"
            title="Copy CGPA summary for WhatsApp"
          >
            {copiedWa ? <Check className="h-3.5 w-3.5 text-emerald" /> : <Copy className="h-3.5 w-3.5" />}
            <span>{copiedWa ? "Copied!" : "WhatsApp"}</span>
          </button>
          <span className={`rounded-lg border border-brass/40 bg-brass/10 px-3 py-1.5 text-brass ${privacyBlur ? "privacy-blur" : ""}`}>
            CGPA: <strong><AnimatedNumber value={effectiveBaseCgpa} decimals={2} /></strong> ({effectiveBaseCredits} cr)
          </span>
          <span className={`rounded-lg border border-hairline bg-surface-1 px-3 py-1.5 text-ink-primary ${privacyBlur ? "privacy-blur" : ""}`}>
            Eq: <strong><AnimatedNumber value={eqPct} decimals={2} suffix="%" /></strong>
          </span>
          <span className="rounded-lg border border-emerald/40 bg-emerald/10 px-3 py-1.5 text-emerald font-semibold">
            {degreeClass}
          </span>
        </div>
      </div>

      {/* SGPA vs Cumulative CGPA Trend */}
      <section className="rounded-xl border border-hairline bg-surface-1 p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display text-base font-semibold text-ink-primary">
              SGPA vs Cumulative CGPA Trend
            </h2>
            <span className="font-mono text-[11px] text-ink-muted">
              {trend.length} {trend.length === 1 ? "Semester" : "Semesters"}
            </span>
          </div>

          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={trend} margin={{ top: 10, right: 20, left: 0, bottom: 5 }}>
                <defs>
                  <linearGradient id="cgpaAreaGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="rgb(var(--accent-primary))" stopOpacity={0.22} />
                    <stop offset="95%" stopColor="rgb(var(--accent-primary))" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="var(--border-hairline)" strokeDasharray="3 3" />
                <XAxis
                  dataKey="term"
                  stroke="rgb(var(--text-secondary))"
                  fontSize={11}
                  tickLine={false}
                />
                <YAxis
                  domain={[trendFloor, 10]}
                  stroke="rgb(var(--text-secondary))"
                  fontSize={11}
                  tickLine={false}
                />
                <Tooltip
                  cursor={{ stroke: "var(--border-strong)", strokeDasharray: "3 3" }}
                  contentStyle={{
                    backgroundColor: "rgb(var(--bg-surface-1))",
                    borderColor: "var(--border-strong)",
                    borderRadius: "8px",
                    color: "rgb(var(--text-primary))",
                    fontSize: "12px",
                    fontFamily: '"JetBrains Mono", monospace',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: "12px" }} />
                <Area
                  type="monotone"
                  dataKey="cgpa"
                  name="Cumulative CGPA"
                  stroke="rgb(var(--accent-primary))"
                  fill="url(#cgpaAreaGrad)"
                  strokeWidth={2.5}
                  dot={{ r: 4, fill: "rgb(var(--accent-primary))" }}
                />
                <Line
                  type="monotone"
                  dataKey="sgpa"
                  name="Semester SGPA"
                  stroke="rgb(var(--accent-brass))"
                  strokeWidth={2.5}
                  dot={{ r: 4, fill: "rgb(var(--accent-brass))" }}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </section>

      {/* Course-Level Current Semester "What-If" & Target SGPA Grade Planner */}
      <section className="rounded-xl border border-hairline bg-surface-1 p-5 space-y-4">
        {completedTerm.isCompleted && !simulateCompletedAnyway ? (
          <div className="rounded-xl border border-emerald/35 bg-emerald/10 p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="rounded-md bg-emerald px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-canvas">
                  Term Already Completed
                </span>
                <span className="font-mono text-xs text-ink-secondary">
                  {completedTerm.termLabel}
                </span>
              </div>
              <div className="font-display text-lg font-bold text-ink-primary">
                Official Earned SGPA:{" "}
                <span className={`font-mono text-emerald tabular-nums ${privacyBlur ? "privacy-blur" : ""}`}>
                  {completedTerm.earnedSgpa !== null ? completedTerm.earnedSgpa.toFixed(2) : "—"}
                </span>{" "}
                <span className="font-mono text-xs font-normal text-ink-secondary tabular-nums">
                  ({formatCredits(completedTerm.earnedCredits)} credits · Updated CGPA {effectiveBaseCgpa.toFixed(2)})
                </span>
              </div>
              <p className="text-xs text-ink-secondary">
                End-semester grades for this term are already published in your CGPA transcript.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {onSwitchToActiveTerm && (
                <button
                  type="button"
                  onClick={onSwitchToActiveTerm}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald px-3.5 py-2 font-mono text-xs font-bold text-canvas hover:opacity-90 active:scale-95 transition-all"
                >
                  <Target className="h-3.5 w-3.5" />
                  <span>Plan Next / Active Semester</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setSimulateCompletedAnyway(true)}
                className="rounded-lg border border-hairline-strong bg-surface-1 px-3 py-2 font-mono text-xs text-ink-secondary hover:text-ink-primary"
              >
                Simulate hypotheticals anyway
              </button>
            </div>
          </div>
        ) : (
        <>
        {completedTerm.isCompleted && simulateCompletedAnyway && (
          <div className="flex items-center justify-between rounded-lg border border-brass/35 bg-brass/10 px-3.5 py-2 text-xs font-mono text-brass">
            <span>Simulating hypotheticals on completed term ({completedTerm.termLabel}).</span>
            <button
              type="button"
              onClick={() => setSimulateCompletedAnyway(false)}
              className="underline hover:text-ink-primary"
            >
              Hide Planner
            </button>
          </div>
        )}

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-hairline">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <Sparkles className="h-4 w-4 text-brass shrink-0" />
              <h2 className="font-display text-base font-semibold text-ink-primary">
                Current Semester &ldquo;What-If&rdquo; Grade Planner
              </h2>
              <span className="font-mono text-xs text-ink-secondary tabular-nums">
                · {formatCredits(whatIfProj.semCredits)} cr
              </span>
            </div>
            <p className="text-xs text-ink-secondary mt-0.5">
              Pick a Target SGPA to balance grades &amp; compute Min Internal / Min External marks.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setGuideOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-brass/50 bg-brass/15 px-3 py-2 min-h-[44px] sm:min-h-0 sm:py-1.5 font-mono text-xs sm:text-[11px] font-semibold text-brass hover:bg-brass/25 active:scale-95 transition-all"
              title="Open complete guide for Target SGPA & Grade Planner"
            >
              <BookOpen className="h-3.5 w-3.5" />
              <span>How It Works</span>
            </button>

            <button
              type="button"
              onClick={() => setCustomizeOpen((v) => !v)}
              aria-expanded={customizeOpen}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 min-h-[44px] sm:min-h-0 sm:py-1.5 font-mono text-xs sm:text-[11px] font-medium transition-colors ${
                customizeOpen
                  ? "border-emerald/50 bg-emerald/10 text-emerald"
                  : "border-hairline bg-surface-2 text-ink-primary hover:border-emerald/40"
              }`}
              title="Split mode, Re-Auto-Balance, Unlock credits, Cutoffs & Add Course"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>Customize</span>
              {customizeOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            </button>

            <button
              type="button"
              onClick={() => {
                setUnlockCredits(false);
                setManualGrades({});
                setWhatIfCourses(buildOfficialWhatIfList([]));
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-hairline bg-surface-2 px-3 py-2 min-h-[44px] sm:min-h-0 sm:py-1.5 font-mono text-xs sm:text-[11px] text-ink-secondary hover:text-ink-primary"
              title="Reset grades and official KLERP credits"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset</span>
            </button>
          </div>
        </div>

        {/* Collapsible Customize Drawer (Split Mode, Re-Auto-Balance, Unlock Credits, Cutoffs, Add Course) */}
        {customizeOpen && (
          <div className="rounded-xl border border-hairline bg-canvas p-3.5 sm:p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-lg border border-hairline bg-surface-1 p-0.5 font-mono text-xs">
                  {(["60/40", "50/50"] as const).map((sp) => (
                    <button
                      key={sp}
                      type="button"
                      onClick={() => setDefaultSplit(sp)}
                      className={`rounded-md px-2.5 py-1.5 min-h-[38px] sm:min-h-0 sm:py-1 transition-colors ${
                        defaultSplit === sp
                          ? "bg-emerald text-canvas font-bold"
                          : "text-ink-secondary hover:text-ink-primary"
                      }`}
                    >
                      {sp}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setManualGrades({});
                    const nextCourses = buildOfficialWhatIfList([]);
                    const nextSolved = solveGradesForTargetSgpa(
                      nextCourses.map((wc) => ({
                        course_code: wc.course_code,
                        course_name: wc.course_name,
                        credits: wc.credits,
                      })),
                      targetSemSgpa,
                      splitCfg
                    );
                    const map = new Map(
                      nextSolved.courses.map((sc) => [sc.course_code.trim().toUpperCase(), sc.grade])
                    );
                    setWhatIfCourses(
                      nextCourses.map((wc) => ({
                        ...wc,
                        grade: map.get(wc.course_code.trim().toUpperCase()) || wc.grade,
                      }))
                    );
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald/40 bg-emerald/10 px-2.5 py-1.5 min-h-[40px] sm:min-h-0 sm:py-1 font-mono text-[11px] font-semibold text-emerald hover:bg-emerald/20 transition-colors"
                  title="Re-auto-balance grades to hit Target SGPA"
                >
                  <Target className="h-3.5 w-3.5" />
                  <span>Re-Auto-Balance</span>
                </button>

                <button
                  type="button"
                  onClick={() => setUnlockCredits((u) => !u)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 min-h-[40px] sm:min-h-0 sm:py-1 font-mono text-[11px] transition-colors ${
                    unlockCredits
                      ? "border-brass/50 bg-brass/15 text-brass"
                      : "border-hairline bg-surface-1 text-ink-secondary hover:text-ink-primary"
                  }`}
                  title="Unlock official KLERP credits for hypothetical editing"
                >
                  {unlockCredits ? <Unlock className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
                  <span>{unlockCredits ? "Credits Unlocked" : "Unlock credits"}</span>
                </button>
              </div>

              {/* Placement Cutoff Badges */}
              <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] tabular-nums">
                <span className="text-ink-muted mr-1 inline-flex items-center">
                  Cutoffs
                  <InfoTip text="Live milestone checks showing which cumulative CGPA thresholds your New Overall CGPA clears." />
                  :
                </span>
                {[7.5, 8.0, 8.5, 9.0].map((cutoff) => {
                  const met = whatIfProj.newCgpa >= cutoff;
                  return (
                    <span
                      key={cutoff}
                      className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-semibold ${
                        met
                          ? "border-status-safe/40 bg-status-safe/10 text-status-safe"
                          : "border-hairline bg-surface-1 text-ink-muted"
                      }`}
                    >
                      {met && <CheckCircle2 className="h-3 w-3" />}
                      ≥{cutoff.toFixed(1)}
                    </span>
                  );
                })}
              </div>
            </div>

            {/* + Add Custom Course */}
            <form
              onSubmit={addCustomWhatIfCourse}
              className="flex flex-wrap items-center gap-2 pt-3 border-t border-hairline text-xs"
            >
              <input
                type="text"
                value={newCourseCode}
                onChange={(e) => setNewCourseCode(e.target.value)}
                placeholder="Code (e.g. 24CS01)"
                className="w-32 rounded-lg border border-hairline bg-surface-1 px-2.5 py-2 min-h-[44px] sm:min-h-0 sm:py-1.5 font-mono text-base sm:text-xs text-ink-primary focus:border-emerald focus:outline-none"
                required
              />
              <input
                type="text"
                value={newCourseName}
                onChange={(e) => setNewCourseName(e.target.value)}
                placeholder="Course name (optional)"
                className="flex-1 min-w-[140px] rounded-lg border border-hairline bg-surface-1 px-2.5 py-2 min-h-[44px] sm:min-h-0 sm:py-1.5 text-base sm:text-xs text-ink-primary focus:border-emerald focus:outline-none"
              />
              <input
                type="number"
                min={1}
                max={10}
                step={0.5}
                value={newCourseCredits}
                onChange={(e) => setNewCourseCredits(Number(e.target.value) || 3)}
                className="w-20 rounded-lg border border-hairline bg-surface-1 px-2.5 py-2 min-h-[44px] sm:min-h-0 sm:py-1.5 font-mono text-base sm:text-xs text-center text-ink-primary focus:border-emerald focus:outline-none"
                title="Credits"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald px-3.5 py-2 min-h-[44px] sm:min-h-0 sm:py-1.5 font-mono text-xs font-semibold text-canvas hover:bg-emerald/90 transition-colors"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add Course</span>
              </button>
            </form>
          </div>
        )}

        {/* Full-Width Top Summary Grid: Target SGPA Slider + Projected Sem SGPA & New Overall CGPA */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
          <div className="lg:col-span-7 rounded-xl border border-hairline bg-canvas p-4 flex flex-col justify-between gap-3">
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <span className="font-mono text-xs font-semibold text-ink-primary">
                  Target Semester SGPA
                </span>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={4}
                    max={10}
                    step={0.05}
                    value={targetSemSgpa}
                    onChange={(e) => {
                      const val = Math.min(10, Math.max(4, Number(e.target.value) || 4));
                      setTargetSemSgpa(val);
                      setManualGrades({});
                    }}
                    className="w-24 rounded-lg border border-hairline bg-surface-1 px-2.5 py-1.5 min-h-[44px] sm:min-h-0 sm:w-20 sm:py-1 text-right font-mono text-base sm:text-xs font-bold text-brass focus:border-emerald focus:outline-none tabular-nums"
                  />
                  <span className="font-mono text-[11px] text-ink-muted tabular-nums inline-flex items-center">
                    Achieved: <strong className="text-emerald ml-1">{whatIfProj.semSgpa.toFixed(2)}</strong>
                    <InfoTip
                      align="right"
                      text="Exact credit-weighted SGPA of the grades currently shown in the table. May sit slightly above Target (whole integer grade points) or below Target if filled internals cap subjects."
                    />
                  </span>
                </div>
              </div>
              <input
                type="range"
                min={4}
                max={10}
                step={0.05}
                value={targetSemSgpa}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setTargetSemSgpa(val);
                  setManualGrades({});
                }}
                className="w-full accent-emerald"
              />
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {[7.5, 8.0, 8.5, 9.0, 9.5].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => {
                    setTargetSemSgpa(preset);
                    setManualGrades({});
                  }}
                  className={`rounded-md border px-2.5 py-1 font-mono text-xs transition-colors tabular-nums ${
                    Math.abs(targetSemSgpa - preset) < 0.03
                      ? "border-emerald bg-emerald text-canvas font-bold"
                      : "border-hairline bg-surface-1 text-ink-secondary hover:text-ink-primary"
                  }`}
                >
                  {preset.toFixed(1)}
                </button>
              ))}
            </div>

            {isSgpaCapped && (
              <div className="rounded-lg border border-brass/45 bg-brass/10 p-3 space-y-2">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex items-center gap-1.5 font-mono text-xs font-bold text-brass">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      <span>
                        Capped at {maxReachableSgpa.toFixed(2)} SGPA — max possible with your filled internals
                      </span>
                    </div>
                    <p className="text-[11px] text-ink-secondary leading-relaxed">
                      Even scoring full {splitCfg.externalMax}/{splitCfg.externalMax} in Externals, subjects with
                      &ldquo;All filled&rdquo; internals below{" "}
                      {Math.round(0.9 * (splitCfg.internalMax + splitCfg.externalMax) - splitCfg.externalMax)}/
                      {splitCfg.internalMax} cannot reach an O (90%) under absolute cutoffs.
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono">
                  {cappedSubjects.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setCapBreakdownOpen((v) => !v)}
                      className="inline-flex items-center gap-1 text-brass hover:underline font-semibold"
                    >
                      {capBreakdownOpen ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                      <span>See why (per-subject cap)</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setGuideOpen(true)}
                    className="inline-flex items-center gap-1 text-emerald hover:underline font-semibold"
                  >
                    <span>How It Works →</span>
                  </button>
                </div>
                {capBreakdownOpen && cappedSubjects.length > 0 && (
                  <div className="mt-1.5 space-y-1.5 border-t border-brass/25 pt-2 font-mono text-[11px] tabular-nums">
                    {cappedSubjects.map((cs) => (
                      <div key={cs.course_code} className="text-ink-primary leading-relaxed">
                        <span className="font-bold text-brass">{cs.course_code}</span> ({formatCredits(cs.credits)} cr) ·{" "}
                        {cs.gained.toFixed(1)}/{cs.internalMax} filled + {cs.externalMax} max ext ={" "}
                        <span className="font-semibold">{cs.maxTotal.toFixed(1)}/{cs.internalMax + cs.externalMax}</span>{" "}
                        → <span className="text-emerald font-bold">Max {cs.grade} ({cs.gradePoints})</span> · short of{" "}
                        {cs.nextG} by {cs.shortBy.toFixed(1)} marks
                      </div>
                    ))}
                    <p className="font-sans text-[10px] text-ink-muted pt-1">
                      Note: This uses KL University&apos;s official absolute cutoffs (O≥90, A+≥80, A≥70). If relative grading lowers a
                      subject&apos;s cutoff after End-Sems, your actual grade can still be higher.
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="lg:col-span-5 rounded-xl border border-emerald/40 bg-emerald/10 p-4 flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between border-b border-emerald/20 pb-2.5">
              <div>
                <div className="font-mono text-[10px] uppercase tracking-wider text-ink-secondary">
                  Projected Sem SGPA
                </div>
                <div className="font-mono text-2xl font-bold text-brass tabular-nums mt-0.5">
                  {whatIfProj.semSgpa.toFixed(2)}
                </div>
              </div>
              <div className="text-right">
                <div className="font-mono text-[10px] uppercase tracking-wider text-ink-secondary">
                  Sem Credits
                </div>
                <div className="font-mono text-lg font-bold text-ink-primary tabular-nums mt-0.5">
                  {formatCredits(whatIfProj.semCredits)}
                </div>
              </div>
            </div>

            <div>
              <div className="flex items-baseline justify-between gap-2">
                <div>
                  <div className="font-mono text-[10px] uppercase tracking-wider text-ink-secondary">
                    New Overall CGPA
                  </div>
                  <div className="font-mono text-3xl font-extrabold text-emerald tabular-nums">
                    {whatIfProj.newCgpa.toFixed(2)}
                  </div>
                </div>
                <div className="text-right">
                  <span
                    className={`inline-block rounded px-2 py-0.5 font-mono text-xs font-semibold tabular-nums ${
                      whatIfProj.delta >= 0
                        ? "bg-status-safe/20 text-status-safe"
                        : "bg-status-danger/20 text-status-danger"
                    }`}
                  >
                    {whatIfProj.delta >= 0 ? "+" : ""}
                    {whatIfProj.delta.toFixed(2)}
                  </span>
                  <div className="mt-1 text-[11px] font-medium text-emerald">
                    {whatIfProj.classification}
                  </div>
                </div>
              </div>
              <div className="mt-1.5 font-mono text-[11px] text-ink-secondary tabular-nums">
                Equivalent %: <strong className="text-ink-primary">{whatIfProj.equivalentPct.toFixed(2)}%</strong> ·{" "}
                {formatCredits(whatIfProj.baseCredits + whatIfProj.semCredits)} total cr
              </div>
            </div>
          </div>
        </div>

        {/* Full-Width 7-Column Course Table */}
        <div className="space-y-3">
          {effectiveWhatIfCourses.length === 0 ? (
            <div className="rounded-lg border border-hairline bg-canvas p-6 text-center text-xs text-ink-muted space-y-2">
              <p>No active semester courses loaded yet. Open Customize to add a custom course and simulate your SGPA &amp; CGPA.</p>
              <button
                type="button"
                onClick={() => setCustomizeOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald px-3 py-2 min-h-[44px] sm:min-h-0 font-mono text-xs font-semibold text-canvas hover:bg-emerald/90"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add Custom Course</span>
              </button>
            </div>
          ) : (
            <>
              {/* Desktop 7-Column Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-hairline font-mono text-[10px] uppercase text-ink-muted">
                      <th className="py-2 pr-2 font-medium">
                        Course
                        <InfoTip text="High Credit highlights ≥4-credit courses where a +1 grade jump moves your SGPA fastest." />
                      </th>
                      <th className="py-2 px-2 font-medium text-center">
                        Credits
                        <InfoTip text="Exact credits assigned in KLERP (including .5). 0 cr Non-GPA courses only need Pass (40/100) and are excluded from SGPA." />
                      </th>
                      <th className="py-2 px-2 font-medium text-center">Target Grade</th>
                      <th className="py-2 px-2 font-medium text-right">
                        Min Internal
                        <InfoTip text="Constant target benchmark for the selected grade (Target % × Internal Max). Never overwritten by live marks." />
                      </th>
                      <th className="py-2 px-2 font-medium text-right">
                        Internal Gained
                        <InfoTip text="Live internal marks from KLERP. '• All filled' means 60/60 (or 50/50) components are graded." />
                      </th>
                      <th className="py-2 px-2 font-medium text-right">
                        Min External
                        <InfoTip
                          align="right"
                          text="Uses Min Internal until 60/60 filled, then switches to Internal Gained. Always enforces ≥40% external pass (16/40 or 20/50)."
                        />
                      </th>
                      <th className="py-2 px-2 font-medium text-right">
                        Total Target
                        <InfoTip
                          align="right"
                          text="Overall marks out of 100 required for the selected Target Grade under standard absolute cutoffs."
                        />
                      </th>
                      <th className="py-2 pl-2 font-medium text-right"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-hairline font-mono tabular-nums">
                    {effectiveWhatIfCourses.map((wc, idx) => {
                      const code = wc.course_code.trim().toUpperCase();
                      const crNum = wc.credits ?? 0;
                      const isHighLeverage = crNum >= 4;
                      const isZeroCredit = wc.credits === 0;
                      const isEditable = unlockCredits || Boolean(wc.isCustom) || wc.credits === null;
                      const req = solvedByCode.get(code);
                      const displayGrade: KlGrade = isZeroCredit ? "P" : (req?.grade ?? wc.grade);

                      return (
                        <tr key={`${wc.course_code}-${idx}`} className="hover:bg-surface-2/40">
                          <td className="py-2.5 pr-2">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-bold text-brass">{wc.course_code}</span>
                              {isHighLeverage && (
                                <span className="rounded border border-emerald/40 bg-emerald/10 px-1.5 py-0.5 text-[9px] font-semibold text-emerald">
                                  High Credit
                                </span>
                              )}
                              {wc.isPublished && (
                                <span className="rounded border border-hairline bg-surface-2 px-1.5 py-0.5 text-[9px] text-ink-muted">
                                  Published
                                </span>
                              )}
                            </div>
                            <div className="font-sans text-[11px] text-ink-secondary truncate max-w-[240px]">
                              {wc.course_name}
                            </div>
                          </td>
                          <td className="py-2.5 px-2 text-center">
                            {coursesLoading && wc.credits === null && !wc.isCustom ? (
                              <span className="inline-block h-5 w-14 animate-pulse rounded bg-surface-2 align-middle" />
                            ) : isZeroCredit && !isEditable ? (
                              <span
                                className="inline-flex items-center gap-1 rounded-md border border-hairline bg-surface-2 px-2 py-0.5 text-[10px] text-ink-muted"
                                title="Exact credits assigned in KLERP (Non-GPA)"
                              >
                                0 cr · Non-GPA
                              </span>
                            ) : wc.isOfficial && wc.credits !== null && !isEditable ? (
                              <span
                                className="inline-flex items-center gap-1.5 rounded-md border border-emerald/30 bg-emerald/10 px-2 py-0.5 text-[11px] font-semibold text-emerald"
                                title="Exact credits assigned in KLERP"
                              >
                                <span className="h-1.5 w-1.5 rounded-full bg-emerald" />
                                {formatCredits(wc.credits)} cr
                              </span>
                            ) : (
                              <input
                                type="number"
                                min={0}
                                max={10}
                                step={0.5}
                                value={wc.credits ?? ""}
                                placeholder="—"
                                onChange={(e) => {
                                  const raw = e.target.value;
                                  const val = raw === "" ? null : Math.max(0, Number(raw) || 0);
                                  setWhatIfCourses((prev) =>
                                    prev.map((item, i) => (i === idx ? { ...item, credits: val } : item))
                                  );
                                }}
                                className="w-16 rounded border border-hairline bg-canvas px-2 py-1 text-center text-xs text-ink-primary focus:border-emerald focus:outline-none"
                              />
                            )}
                          </td>
                          <td className="py-2.5 px-2 text-center">
                            {isZeroCredit ? (
                              <span className="inline-block rounded border border-hairline bg-surface-2 px-2 py-1 text-[10px] text-ink-muted">
                                Pass (40/100)
                              </span>
                            ) : (
                              <select
                                value={displayGrade}
                                onChange={(e) => {
                                  const g = e.target.value as KlGrade;
                                  const nextManual: Record<string, KlGrade> = {};
                                  for (const item of effectiveWhatIfCourses) {
                                    const cKey = item.course_code.trim().toUpperCase();
                                    nextManual[cKey] = cKey === code ? g : item.grade;
                                  }
                                  setManualGrades(nextManual);
                                  setWhatIfCourses((prev) =>
                                    prev.map((item, i) => (i === idx ? { ...item, grade: g } : item))
                                  );
                                }}
                                className="rounded border border-hairline bg-canvas px-2.5 py-1 text-xs font-bold text-emerald cursor-pointer focus:border-emerald focus:outline-none"
                              >
                                {SELECTABLE_GRADES.map((g) => (
                                  <option key={g} value={g} className="bg-surface-1 text-ink-primary">
                                    {g}
                                  </option>
                                ))}
                              </select>
                            )}
                          </td>
                          {(() => {
                            if (isZeroCredit || !req) {
                              return (
                                <>
                                  <td className="py-2.5 px-2 text-right text-[11px] text-ink-muted">—</td>
                                  <td className="py-2.5 px-2 text-right text-[11px] text-ink-muted">—</td>
                                  <td className="py-2.5 px-2 text-right text-[11px] text-ink-muted">—</td>
                                  <td className="py-2.5 px-2 text-right text-[11px] text-ink-muted">40/100 · Non-GPA</td>
                                </>
                              );
                            }
                            return (
                              <>
                                {/* MIN INTERNAL — Constant benchmark */}
                                <td
                                  className="py-2.5 px-2 text-right text-[11px] text-ink-primary"
                                  title={`Constant internal benchmark for ${displayGrade} (${req.totalTargetMarks}/${req.internalMax + req.externalMax})`}
                                >
                                  {req.minInternalTarget}/{req.internalMax}
                                </td>
                                {/* INTERNAL GAINED — Live KLERP progress */}
                                <td className="py-2.5 px-2 text-right text-[11px]">
                                  {req.internalGained !== null ? (
                                    <div>
                                      <span className={req.isInternalComplete ? "text-emerald font-semibold" : "text-ink-primary font-semibold"}>
                                        {req.internalGained.toFixed(1)}/{req.internalMax}
                                      </span>
                                      <div className={`text-[9px] ${req.isInternalComplete ? "text-emerald" : "text-ink-muted"}`}>
                                        {req.isInternalComplete ? "● All filled" : `${req.filledInternalWeight}/${req.internalMax} filled`}
                                      </div>
                                    </div>
                                  ) : (
                                    <div>
                                      <span className="text-ink-muted">—/{req.internalMax}</span>
                                      <div className="text-[9px] text-ink-muted">Not uploaded</div>
                                    </div>
                                  )}
                                </td>
                                {/* MIN EXTERNAL — Two-phase */}
                                <td
                                  className={`py-2.5 px-2 text-right text-[11px] font-semibold ${
                                    req.unreachable
                                      ? "text-status-danger"
                                      : req.isMinPassExternal
                                        ? "text-emerald"
                                        : "text-brass"
                                  }`}
                                  title={`Min External pass floor: ≥${req.minExternalPass}/${req.externalMax}`}
                                >
                                  {req.unreachable ? (
                                    `>${req.externalMax} (Unreachable)`
                                  ) : req.isMinPassExternal ? (
                                    <span>
                                      {req.minExternalTarget}/{req.externalMax}{" "}
                                      <span className="text-[9px] font-normal">Min Pass</span>
                                    </span>
                                  ) : (
                                    `${req.minExternalTarget}/${req.externalMax}`
                                  )}
                                </td>
                                {/* TOTAL TARGET */}
                                <td className="py-2.5 px-2 text-right text-[11px] text-ink-secondary">
                                  {req.totalTargetMarks}/{req.internalMax + req.externalMax}
                                </td>
                              </>
                            );
                          })()}
                          <td className="py-2.5 pl-2 text-right">
                            <button
                              type="button"
                              onClick={() =>
                                setWhatIfCourses((prev) => prev.filter((_, i) => i !== idx))
                              }
                              title="Remove course"
                              className="rounded p-1 text-ink-muted hover:text-status-danger transition-colors"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile Cards (<md) */}
              <div className="md:hidden space-y-2.5 font-mono tabular-nums">
                {effectiveWhatIfCourses.map((wc, idx) => {
                  const code = wc.course_code.trim().toUpperCase();
                  const crNum = wc.credits ?? 0;
                  const isHighLeverage = crNum >= 4;
                  const isZeroCredit = wc.credits === 0;
                  const req = solvedByCode.get(code);
                  const displayGrade: KlGrade = isZeroCredit ? "P" : (req?.grade ?? wc.grade);
                  return (
                    <div key={`${wc.course_code}-m-${idx}`} className="rounded-xl border border-hairline bg-canvas p-3.5 space-y-2.5 text-xs">
                      <div className="flex items-start justify-between gap-2.5">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-bold text-brass">{wc.course_code}</span>
                            {wc.isPublished && (
                              <span className="rounded border border-hairline bg-surface-2 px-1.5 py-0.5 text-[9px] text-ink-muted">
                                Published
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 font-sans text-xs font-medium text-ink-primary truncate">
                            {wc.course_name}
                          </div>
                          <div className="mt-0.5 text-[11px] text-ink-muted">
                            {isZeroCredit
                              ? "0 cr · Non-GPA"
                              : `${formatCredits(wc.credits)} cr${isHighLeverage ? " · High Credit" : ""}`}
                          </div>
                        </div>
                        {isZeroCredit ? (
                          <span className="rounded-lg border border-hairline bg-surface-2 px-2.5 py-2 text-[10px] text-ink-muted shrink-0">
                            Pass (40/100)
                          </span>
                        ) : (
                          <select
                            aria-label={`Target grade for ${wc.course_code}`}
                            value={displayGrade}
                            onChange={(e) => {
                              const g = e.target.value as KlGrade;
                              const nextManual: Record<string, KlGrade> = {};
                              for (const item of effectiveWhatIfCourses) {
                                const cKey = item.course_code.trim().toUpperCase();
                                nextManual[cKey] = cKey === code ? g : item.grade;
                              }
                              setManualGrades(nextManual);
                              setWhatIfCourses((prev) =>
                                prev.map((item, i) => (i === idx ? { ...item, grade: g } : item))
                              );
                            }}
                            className="rounded-lg border border-hairline bg-surface-1 px-3 py-2 min-h-[44px] text-base font-bold text-emerald shrink-0 focus:border-emerald focus:outline-none"
                          >
                            {SELECTABLE_GRADES.map((g) => (
                              <option key={g} value={g}>{g}</option>
                            ))}
                          </select>
                        )}
                      </div>
                      {!isZeroCredit && req && (
                        <>
                          <div className="grid grid-cols-3 gap-2 pt-2 border-t border-hairline text-[11px]">
                            <div>
                              <div className="text-[10px] uppercase text-ink-muted">Min Int</div>
                              <div className="font-semibold text-ink-primary">
                                {req.minInternalTarget}/{req.internalMax}
                              </div>
                            </div>
                            <div>
                              <div className="text-[10px] uppercase text-ink-muted">Gained</div>
                              <div className={req.isInternalComplete ? "text-emerald font-semibold" : "text-ink-primary font-semibold"}>
                                {req.internalGained !== null ? `${req.internalGained.toFixed(1)}/${req.internalMax}` : `—/${req.internalMax}`}
                              </div>
                              <div className={`text-[9px] ${req.isInternalComplete ? "text-emerald" : "text-ink-muted"}`}>
                                {req.internalGained !== null
                                  ? req.isInternalComplete
                                    ? "All filled"
                                    : `${req.filledInternalWeight}/${req.internalMax} filled`
                                  : "Not uploaded"}
                              </div>
                            </div>
                            <div className="text-right">
                              <div className="text-[10px] uppercase text-ink-muted">Min Ext</div>
                              <div
                                className={`font-semibold ${
                                  req.unreachable
                                    ? "text-status-danger"
                                    : req.isMinPassExternal
                                      ? "text-emerald"
                                      : "text-brass"
                                }`}
                              >
                                {req.unreachable
                                  ? `>${req.externalMax} Unreachable`
                                  : req.isMinPassExternal
                                    ? `${req.minExternalTarget}/${req.externalMax} Min`
                                    : `${req.minExternalTarget}/${req.externalMax}`}
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center justify-between pt-1.5 border-t border-hairline/60 text-[11px] text-ink-secondary">
                            <span>
                              Target: {req.totalTargetMarks}/{req.internalMax + req.externalMax}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setWhatIfCourses((prev) => prev.filter((_, i) => i !== idx))
                              }
                              aria-label={`Remove ${wc.course_code}`}
                              className="inline-flex items-center justify-center rounded-lg min-h-[44px] min-w-[44px] -mr-2 text-ink-muted hover:text-status-danger transition-colors"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>

        {/* Compact Collapsible Quick Guide Strip */}
        <div className="rounded-lg border border-hairline bg-canvas/80 px-3.5 py-2.5 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setQuickGuideOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-0 font-mono text-xs sm:text-[11px] font-semibold text-ink-secondary hover:text-ink-primary transition-colors"
            >
              {quickGuideOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
              <span>Quick Guide: Why SGPA caps &amp; Two-Phase Min External</span>
            </button>
            <button
              type="button"
              onClick={() => setGuideOpen(true)}
              className="font-mono text-[11px] font-semibold text-emerald hover:underline"
            >
              Open Full Guide →
            </button>
          </div>
          {quickGuideOpen && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 pt-2 border-t border-hairline text-[11px] text-ink-secondary leading-relaxed">
              <div>
                <strong className="text-ink-primary font-mono">Why SGPA Caps:</strong> Once 60/60 internals are filled, max total is{" "}
                <span className="font-mono">Internal Gained + 40</span>. An <span className="font-mono">O (90)</span> requires ≥50/60 internals.
              </div>
              <div>
                <strong className="text-ink-primary font-mono">Two-Phase Min External:</strong> Uses <span className="font-mono">Min Internal</span> until 60/60 filled, then locks onto <span className="font-mono">Internal Gained</span> (with ≥16/40 external pass floor).
              </div>
              <div>
                <strong className="text-ink-primary font-mono">Formulas:</strong>{" "}
                <span className="font-mono">SGPA = Σ(Cr×GP)÷ΣCr</span> ·{" "}
                <span className="font-mono">Eq% = (10×CGPA)−7.5</span>. Official KLU cutoffs (<span className="font-mono">O≥90, A+≥80, A≥70...</span>).
              </div>
            </div>
          )}
        </div>
        </>
        )}
      </section>

      {/* Completed Course Grades Table with Internal & External Marks */}
      <div className="rounded-xl border border-hairline bg-surface-1 overflow-hidden space-y-0">
        <div className="border-b border-hairline bg-surface-2/80 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="font-display text-sm font-semibold text-ink-primary flex items-center gap-2">
              <Award className="h-4 w-4 text-emerald" />
              <span>Completed Course Grades &amp; Marks Breakdown</span>
            </div>
            <p className="text-[11px] text-ink-secondary mt-0.5">
              Comprehensive grade card with internal marks, external marks, theory/lab splits, and grade points.
            </p>
          </div>

          {/* Course Search */}
          <div className="relative w-full sm:w-64">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-ink-muted" />
            <input
              type="text"
              placeholder="Search code, course, grade..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full rounded-lg border border-hairline bg-surface-1 pl-8 pr-3 py-2 min-h-[44px] sm:min-h-0 sm:py-1.5 text-base sm:text-xs text-ink-primary placeholder:text-ink-muted focus:border-emerald/60 focus:outline-none"
            />
          </div>
        </div>

        {/* Quick Term Filter Pill Bar */}
        {availableTerms.length > 0 && (
          <div className="px-4 py-2.5 border-b border-hairline bg-surface-1 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar text-xs min-w-0">
              <span className="text-[11px] font-mono uppercase tracking-wider text-ink-muted shrink-0 flex items-center gap-1 mr-1">
                <Filter className="h-3 w-3" />
                <span className="hidden sm:inline">Term:</span>
              </span>
              <button
                type="button"
                onClick={() => setSelectedTerm("ALL")}
                className={`rounded-lg px-2.5 py-1.5 min-h-[36px] sm:min-h-0 sm:py-1 font-mono text-xs font-medium border transition-colors shrink-0 ${
                  selectedTerm === "ALL"
                    ? "bg-emerald text-canvas border-emerald font-bold"
                    : "bg-surface-2 text-ink-secondary border-hairline hover:text-ink-primary"
                }`}
              >
                All ({cgpa.courses.length})
              </button>
              {availableTerms.map((t) => {
                const count = cgpa.courses.filter((c) => (c.term_label || c.term) === t).length;
                const isSelected = selectedTerm === t;
                const isHydrating = cgpa.courses.some(
                  (c) => (c.term_label || c.term) === t && hydratingTerms.has(c.term || "Semester")
                );
                const shortLabel = t.replace(/\s+(Sem|Term)$/i, "");
                return (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setSelectedTerm(t)}
                    className={`rounded-lg px-2.5 py-1.5 min-h-[36px] sm:min-h-0 sm:py-1 font-mono text-xs font-medium border transition-colors shrink-0 flex items-center gap-1.5 whitespace-nowrap ${
                      isSelected
                        ? "bg-emerald text-canvas border-emerald font-bold"
                        : "bg-surface-2 text-ink-secondary border-hairline hover:text-ink-primary"
                    }`}
                  >
                    <span>{shortLabel}</span>
                    <span className={`text-[10px] ${isSelected ? "text-canvas/80" : "text-ink-muted"}`}>
                      ({count})
                    </span>
                    {isHydrating && (
                      <span className="h-1.5 w-1.5 rounded-full bg-brass animate-pulse" title="Hydrating marks..." />
                    )}
                  </button>
                );
              })}
            </div>
            {selectedTerm === "ALL" && semesterGroups.length > 1 && !searchQuery.trim() && (
              <button
                type="button"
                onClick={() => {
                  const nextState = !allGroupsExpanded;
                  const next: Record<string, boolean> = {};
                  semesterGroups.forEach((g) => {
                    next[g.termLabel] = nextState;
                  });
                  setExpandedGroups(next);
                }}
                className="hidden sm:inline-flex shrink-0 items-center gap-1 rounded-lg border border-hairline bg-surface-2 px-2.5 py-1 font-mono text-[11px] text-ink-secondary hover:text-ink-primary transition-colors"
              >
                {allGroupsExpanded ? "Collapse All" : "Expand All"}
              </button>
            )}
          </div>
        )}

        {/* Grouped Collapsible Semester Sections */}
        {semesterGroups.length === 0 ? (
          <div className="px-4 py-8 text-center text-xs text-ink-muted">
            No courses match the current filter.
          </div>
        ) : (
          <div className="divide-y divide-hairline">
            {semesterGroups.map((group, gIdx) => {
              const isSearching = Boolean(searchQuery.trim());
              const isDirectTerm = selectedTerm !== "ALL";
              const isOpen =
                isSearching ||
                isDirectTerm ||
                (expandedGroups[group.termLabel] !== undefined
                  ? expandedGroups[group.termLabel]
                  : gIdx === 0);

              return (
                <div key={group.termLabel} className="bg-surface-1">
                  {!isDirectTerm && (
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedGroups((prev) => ({
                          ...prev,
                          [group.termLabel]: !isOpen,
                        }))
                      }
                      aria-expanded={isOpen}
                      className="flex w-full items-center justify-between gap-3 px-4 py-3 min-h-[48px] text-left hover:bg-surface-2/50 transition-colors"
                    >
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0">
                        <span className="font-display text-sm font-bold text-ink-primary">
                          {group.termLabel}
                        </span>
                        <span className="font-mono text-[11px] text-ink-muted tabular-nums">
                          {group.courseCount} {group.courseCount === 1 ? "course" : "courses"} · {formatCredits(group.credits)} cr
                        </span>
                      </div>
                      <div className="flex items-center gap-2.5 shrink-0">
                        <span className="rounded-md border border-emerald/40 bg-emerald/10 px-2 py-0.5 font-mono text-xs font-bold text-emerald tabular-nums">
                          SGPA {group.sgpa.toFixed(2)}
                        </span>
                        {isOpen ? (
                          <ChevronUp className="h-4 w-4 text-ink-secondary" />
                        ) : (
                          <ChevronDown className="h-4 w-4 text-ink-secondary" />
                        )}
                      </div>
                    </button>
                  )}

                  {isOpen && (
                    <>
                      {/* Desktop Table (>= 768px) */}
                      <div className="hidden md:block overflow-x-auto border-t border-hairline/60">
                        <table className="w-full text-left text-xs">
                          <thead>
                            <tr className="border-b border-hairline bg-surface-2/40 text-ink-muted font-mono uppercase text-[10px]">
                              <th className="px-4 py-2.5 font-medium whitespace-nowrap">Code</th>
                              <th className="px-4 py-2.5 font-medium whitespace-nowrap min-w-[200px]">Course Name</th>
                              <th className="px-4 py-2.5 font-medium whitespace-nowrap text-right">Internal</th>
                              <th className="px-4 py-2.5 font-medium whitespace-nowrap text-right">External</th>
                              <th className="px-4 py-2.5 font-medium whitespace-nowrap text-right">Total</th>
                              <th className="px-4 py-2.5 font-medium whitespace-nowrap text-right">Credits</th>
                              <th className="px-4 py-2.5 font-medium whitespace-nowrap text-center">Grade</th>
                              <th className="px-4 py-2.5 font-medium whitespace-nowrap text-right">Points</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-hairline font-mono tabular-nums">
                            {group.items.map((c, idx) => {
                              const cachedMarks = marksCache[marksKey(c)] || {};
                              const internal =
                                c.internal_marks !== undefined && c.internal_marks !== null
                                  ? c.internal_marks
                                  : cachedMarks.internal_marks;
                              const external =
                                c.external_marks !== undefined && c.external_marks !== null
                                  ? c.external_marks
                                  : cachedMarks.external_marks;
                              const total =
                                c.total_marks !== undefined && c.total_marks !== null
                                  ? c.total_marks
                                  : cachedMarks.total_marks;
                              const theoryMarks =
                                c.external_theory_marks !== undefined && c.external_theory_marks !== null
                                  ? c.external_theory_marks
                                  : cachedMarks.external_theory_marks;
                              const theoryStatus =
                                c.external_theory_status || cachedMarks.external_theory_status || "";
                              const labMarks =
                                c.external_labs_marks !== undefined && c.external_labs_marks !== null
                                  ? c.external_labs_marks
                                  : cachedMarks.external_labs_marks;
                              const labStatus =
                                c.external_labs_status || cachedMarks.external_labs_status || "";

                              const isHydrating = hydratingTerms.has(c.term || "Semester");
                              const hasSplit =
                                (theoryMarks !== null && theoryMarks !== undefined) ||
                                (labMarks !== null && labMarks !== undefined);

                              const isOutstanding = c.grade === "O";
                              const isA = c.grade.startsWith("A");
                              const isB = c.grade.startsWith("B");
                              const isFail = c.grade === "F" || c.grade === "FAIL";

                              return (
                                <tr key={`${c.course_code}-${idx}`} className="hover:bg-surface-2/60 transition-colors">
                                  <td className="px-4 py-3">
                                    <span className="font-semibold text-brass px-2 py-0.5 rounded bg-surface-2 border border-hairline">
                                      {c.course_code}
                                    </span>
                                  </td>
                                  <td className="px-4 py-3 font-sans text-ink-primary font-medium text-xs leading-snug">
                                    {c.course_name}
                                  </td>
                                  <td className="px-4 py-3 text-right font-bold text-ink-primary">
                                    {internal !== undefined && internal !== null ? (
                                      internal
                                    ) : isHydrating ? (
                                      <span className="inline-block h-3 w-6 rounded bg-surface-2 animate-pulse" />
                                    ) : (
                                      <span className="text-ink-muted">—</span>
                                    )}
                                  </td>
                                  <td className="px-4 py-3 text-right">
                                    <div className="flex flex-col items-end">
                                      <span className="font-bold text-ink-primary">
                                        {external !== undefined && external !== null ? (
                                          external
                                        ) : isHydrating ? (
                                          <span className="inline-block h-3 w-6 rounded bg-surface-2 animate-pulse" />
                                        ) : (
                                          <span className="text-ink-muted">—</span>
                                        )}
                                      </span>
                                      {hasSplit && (
                                        <div
                                          className="text-[10px] font-mono text-ink-muted flex items-center gap-1 mt-0.5"
                                          title={`Theory: ${theoryMarks ?? "—"} (${theoryStatus || "—"}), Lab: ${labMarks ?? "—"} (${labStatus || "—"})`}
                                        >
                                          {theoryMarks !== null && theoryMarks !== undefined && (
                                            <span>{theoryMarks}T</span>
                                          )}
                                          {theoryMarks !== null && labMarks !== null && <span>+</span>}
                                          {labMarks !== null && labMarks !== undefined && (
                                            <span>{labMarks}L</span>
                                          )}
                                        </div>
                                      )}
                                    </div>
                                  </td>
                                  <td className="px-4 py-3 text-right font-bold">
                                    {total !== undefined && total !== null ? (
                                      <span className="text-emerald">{total}</span>
                                    ) : isHydrating ? (
                                      <span className="inline-block h-3 w-6 rounded bg-surface-2 animate-pulse" />
                                    ) : (
                                      <span className="text-ink-muted">—</span>
                                    )}
                                  </td>
                                  <td className="px-4 py-3 text-right text-ink-primary">{c.credits}</td>
                                  <td className="px-4 py-3 text-center">
                                    <span
                                      className={`inline-flex items-center px-2 py-0.5 rounded font-mono text-xs font-bold border ${
                                        isOutstanding
                                          ? "bg-emerald/20 text-emerald border-emerald/50"
                                          : isA
                                          ? "bg-emerald/15 text-emerald border-emerald/40"
                                          : isB
                                          ? "bg-brass/20 text-brass border-brass/50"
                                          : isFail
                                          ? "bg-red-500/15 text-red-500 border-red-500/40"
                                          : "bg-surface-2 text-ink-primary border-hairline"
                                      }`}
                                    >
                                      {c.grade}
                                    </span>
                                  </td>
                                  <td className="px-4 py-3 text-right text-ink-primary font-bold">
                                    {c.grade_points}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>

                      {/* Mobile Cards (< 768px) */}
                      <div className="md:hidden space-y-2 p-3 border-t border-hairline/60 bg-canvas/40 font-mono tabular-nums">
                        {group.items.map((c, idx) => {
                          const cachedMarks = marksCache[marksKey(c)] || {};
                          const internal =
                            c.internal_marks !== undefined && c.internal_marks !== null
                              ? c.internal_marks
                              : cachedMarks.internal_marks;
                          const external =
                            c.external_marks !== undefined && c.external_marks !== null
                              ? c.external_marks
                              : cachedMarks.external_marks;
                          const total =
                            c.total_marks !== undefined && c.total_marks !== null
                              ? c.total_marks
                              : cachedMarks.total_marks;
                          const theoryMarks =
                            c.external_theory_marks !== undefined && c.external_theory_marks !== null
                              ? c.external_theory_marks
                              : cachedMarks.external_theory_marks;
                          const labMarks =
                            c.external_labs_marks !== undefined && c.external_labs_marks !== null
                              ? c.external_labs_marks
                              : cachedMarks.external_labs_marks;
                          const hasSplit =
                            (theoryMarks !== null && theoryMarks !== undefined) ||
                            (labMarks !== null && labMarks !== undefined);
                          const isOutstanding = c.grade === "O";
                          const isA = c.grade.startsWith("A");
                          const isB = c.grade.startsWith("B");
                          const isFail = c.grade === "F" || c.grade === "FAIL";

                          return (
                            <div
                              key={`${c.course_code}-mob-${idx}`}
                              className="rounded-xl border border-hairline bg-surface-1 p-3 space-y-2 text-xs"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <span className="font-bold text-brass">{c.course_code}</span>
                                  <div className="font-sans text-xs font-medium text-ink-primary truncate mt-0.5">
                                    {c.course_name}
                                  </div>
                                </div>
                                <span
                                  className={`inline-flex items-center px-2 py-0.5 rounded font-mono text-xs font-bold border shrink-0 ${
                                    isOutstanding
                                      ? "bg-emerald/20 text-emerald border-emerald/50"
                                      : isA
                                      ? "bg-emerald/15 text-emerald border-emerald/40"
                                      : isB
                                      ? "bg-brass/20 text-brass border-brass/50"
                                      : isFail
                                      ? "bg-red-500/15 text-red-500 border-red-500/40"
                                      : "bg-surface-2 text-ink-primary border-hairline"
                                  }`}
                                >
                                  {c.grade} ({c.grade_points})
                                </span>
                              </div>
                              <div className="grid grid-cols-[minmax(0,0.85fr)_minmax(0,1.55fr)_minmax(0,0.95fr)_minmax(0,0.65fr)] gap-2 items-start pt-1.5 border-t border-hairline/70 text-[11px]">
                                <div>
                                  <div className="text-[9px] uppercase text-ink-muted">Int</div>
                                  <div className="font-semibold text-ink-primary">
                                    {internal !== undefined && internal !== null ? internal : "—"}
                                  </div>
                                </div>
                                <div>
                                  <div className="text-[9px] uppercase text-ink-muted">Ext</div>
                                  <div className="font-semibold text-ink-primary">
                                    {external !== undefined && external !== null ? external : "—"}
                                  </div>
                                  {hasSplit && (
                                    <div className="text-[10px] leading-tight font-mono tabular-nums text-ink-muted whitespace-nowrap mt-0.5">
                                      {theoryMarks !== null && theoryMarks !== undefined ? `${theoryMarks}T` : ""}
                                      {theoryMarks !== null && theoryMarks !== undefined && labMarks !== null && labMarks !== undefined
                                        ? " + "
                                        : ""}
                                      {labMarks !== null && labMarks !== undefined ? `${labMarks}L` : ""}
                                    </div>
                                  )}
                                </div>
                                <div>
                                  <div className="text-[9px] uppercase text-ink-muted">Total</div>
                                  <div className="font-semibold text-emerald">
                                    {total !== undefined && total !== null ? total : "—"}
                                  </div>
                                </div>
                                <div className="text-right">
                                  <div className="text-[9px] uppercase text-ink-muted">Cr</div>
                                  <div className="font-semibold text-ink-primary">{c.credits}</div>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
      <GradePlannerGuideModal open={guideOpen} onClose={() => setGuideOpen(false)} />
    </div>
  );
};
