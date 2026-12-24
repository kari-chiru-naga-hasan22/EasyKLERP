import React, { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowRight,
  Award,
  BookOpen,
  Check,
  CheckSquare,
  Clock,
  Copy,
  CreditCard,
  FileText,
  LayoutDashboard,
  MessageSquare,
  Search,
  Ticket,
  User,
  X,
} from "lucide-react";
import { hasClasses } from "@/lib/attendanceMath";
import { StatusBadge } from "@/components/StatusBadge";
import type {
  AttendanceSubject,
  ExamsResponse,
  FeeCatalogResponse,
  NavRoute,
  TcbrMode,
} from "@/lib/types";

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onNavigate: (route: NavRoute) => void;
  subjects: AttendanceSubject[];
  tcbrMode: TcbrMode;
  feeCatalog: FeeCatalogResponse | null;
  exams?: ExamsResponse | null;
  onEnsureCatalog: () => void;
  onOpenWrapped?: () => void;
  onOpenFreeSlots?: () => void;
  onTogglePrivacy?: () => void;
  onToggleExamMode?: () => void;
  onToggleTheme?: () => void;
  onCycleAccent?: () => void;
  onExportIcs?: () => void;
  onCopyTodayTimetable?: () => void;
}

interface PaletteEntry {
  id: string;
  group: "Instant Actions" | "Pages" | "Enrolled Subjects" | "Exam Seating" | "Fee Price Catalog";
  title: string;
  subtitle: string;
  action: () => void;
  badge?: React.ReactNode;
  rightText?: string;
  copyValue?: string;
}

const ROUTE_LIST: { id: NavRoute; label: string; group: string; icon: React.ElementType }[] = [
  { id: "dashboard", label: "Dashboard", group: "Overview", icon: LayoutDashboard },
  { id: "attendance", label: "Attendance Register", group: "Academics", icon: CheckSquare },
  { id: "courses", label: "Courses & Internals", group: "Academics", icon: BookOpen },
  { id: "timetable", label: "Time Tables", group: "Academics", icon: Clock },
  { id: "cgpa", label: "My CGPA", group: "Academics", icon: Award },
  { id: "exams", label: "Exam Section", group: "Campus & Finance", icon: FileText },
  { id: "fees", label: "Fee Payments & Catalog", group: "Campus & Finance", icon: CreditCard },
  { id: "hallticket", label: "Hallticket", group: "Campus & Finance", icon: Ticket },
  { id: "counselling", label: "Counselling Diary", group: "Records", icon: MessageSquare },
  { id: "profile", label: "Student Profile", group: "Records", icon: User },
];

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  onClose,
  onNavigate,
  subjects,
  tcbrMode,
  feeCatalog,
  exams,
  onEnsureCatalog,
  onOpenWrapped,
  onOpenFreeSlots,
  onTogglePrivacy,
  onToggleExamMode,
  onToggleTheme,
  onCycleAccent,
  onExportIcs,
  onCopyTodayTimetable,
}) => {
  const [query, setQuery] = useState("");
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery("");
      setSelectedIdx(0);
      onEnsureCatalog();
      setTimeout(() => inputRef.current?.focus(), 30);
    }
  }, [open, onEnsureCatalog]);

  const entries = useMemo<PaletteEntry[]>(() => {
    const q = query.trim().toLowerCase();
    const list: PaletteEntry[] = [];

    // 0. Instant Actions
    const instantActions: Array<{
      id: string;
      keywords: string;
      title: string;
      subtitle: string;
      run?: () => void;
      rightText?: string;
    }> = [
      {
        id: "act:skip-today",
        keywords: "skip today bunk morning triage attendance",
        title: "Can I Skip Today? (Morning Triage)",
        subtitle: "Jump to Dashboard Morning Triage",
        rightText: "Dashboard",
        run: () => {
          onNavigate("dashboard");
          setTimeout(() => {
            document.getElementById("morning-triage-card")?.scrollIntoView({ behavior: "smooth" });
          }, 120);
        },
      },
      {
        id: "act:blur",
        keywords: "blur privacy hide shoulder surfing",
        title: "Toggle Privacy Blur Mode",
        subtitle: "Blur CGPA, marks, fees, and identity fields",
        rightText: "Shift + P",
        run: onTogglePrivacy,
      },
      {
        id: "act:wrapped",
        keywords: "wrapped poster share story instagram",
        title: "Open KL Semester Wrapped",
        subtitle: "Generate shareable 1080×1920 / 1080×1350 PNG poster",
        rightText: "Poster",
        run: onOpenWrapped,
      },
      {
        id: "act:free-slots",
        keywords: "free slots friends overlap timetable gap",
        title: "Open Free-Slot Overlap Matcher",
        subtitle: "Compare common breaks with friends via EK1- code",
        rightText: "Matcher",
        run: onOpenFreeSlots,
      },
      {
        id: "act:exam-mode",
        keywords: "exam mode week dashboard seating hallticket",
        title: "Toggle Exam Week Dashboard Mode",
        subtitle: "Switch between regular classwork and exam focus deck",
        rightText: "Dashboard",
        run: onToggleExamMode,
      },
      {
        id: "act:accent",
        keywords: "theme accent palette color moss brass lavender crimson",
        title: "Switch Studio Accent Palette",
        subtitle: "Cycle Carbon Moss, Burnished Brass, Lavender Dusk, Crimson Slate",
        rightText: "Palette",
        run: onCycleAccent,
      },
      {
        id: "act:dark-light",
        keywords: "theme dark light mode appearance",
        title: "Toggle Dark / Light Mode",
        subtitle: "Switch between Carbon Moss Dark and Swiss Archival Light",
        rightText: "Theme",
        run: onToggleTheme,
      },
      {
        id: "act:export-ics",
        keywords: "export ics calendar download timetable",
        title: "Export Timetable (.ics)",
        subtitle: "Download recurring calendar file for Google / Apple Calendar",
        rightText: ".ics",
        run: onExportIcs,
      },
      {
        id: "act:copy-wa",
        keywords: "copy timetable whatsapp schedule today",
        title: "Copy Today's Timetable for WhatsApp",
        subtitle: "Copy formatted schedule snippet to clipboard",
        rightText: "WhatsApp",
        run: onCopyTodayTimetable,
      },
    ];

    instantActions.forEach((act) => {
      if (!act.run) return;
      if (
        !q ||
        act.title.toLowerCase().includes(q) ||
        act.keywords.includes(q) ||
        act.subtitle.toLowerCase().includes(q)
      ) {
        list.push({
          id: act.id,
          group: "Instant Actions",
          title: act.title,
          subtitle: act.subtitle,
          rightText: act.rightText,
          action: () => {
            act.run?.();
            onClose();
          },
        });
      }
    });

    // 1. Pages
    ROUTE_LIST.forEach((r) => {
      if (!q || r.label.toLowerCase().includes(q) || r.group.toLowerCase().includes(q)) {
        list.push({
          id: `page:${r.id}`,
          group: "Pages",
          title: r.label,
          subtitle: r.group,
          action: () => {
            onNavigate(r.id);
            onClose();
          },
        });
      }
    });

    // 2. Subjects
    subjects.forEach((s) => {
      if (
        !q ||
        s.course_code.toLowerCase().includes(q) ||
        s.course_name.toLowerCase().includes(q)
      ) {
        const m = s.modes[tcbrMode];
        list.push({
          id: `subj:${s.course_code}`,
          group: "Enrolled Subjects",
          title: `${s.course_code} · ${s.course_name}`,
          subtitle: `Weighted ${m.weighted_attended}/${m.weighted_conducted} · TCBR ${m.tcbr}h`,
          badge: hasClasses(m) ? (
            <StatusBadge status={m.status} label={`${m.percentage}%`} />
          ) : (
            <StatusBadge status="none" label="No classes yet" />
          ),
          action: () => {
            onNavigate("attendance");
            onClose();
          },
        });
      }
    });

    // 2.5 Exam Seating quick jump
    if (exams?.seating?.length && q) {
      exams.seating.forEach((seat, idx) => {
        const code = String(seat.course_code || seat["Course Code"] || "");
        const name = String(seat.course_name || seat["Course Name"] || "");
        const room = String(seat.room_no || seat["Room No"] || seat["Room"] || "");
        const date = String(seat.exam_date || seat["Exam Date"] || "");
        if (
          "seating".includes(q) ||
          code.toLowerCase().includes(q) ||
          name.toLowerCase().includes(q) ||
          room.toLowerCase().includes(q)
        ) {
          list.push({
            id: `seat:${code}:${idx}`,
            group: "Exam Seating",
            title: `${code}${name ? ` · ${name}` : ""}`,
            subtitle: `${date || "Upcoming"} · Room ${room || "—"}`,
            rightText: room ? `Room ${room}` : "Seating",
            action: () => {
              onNavigate("exams");
              onClose();
            },
          });
        }
      });
    }

    // 3. Fee Price Catalog
    const catalogItems = feeCatalog?.catalog || [];
    const matchingFees = q
      ? catalogItems.filter(
          (item) =>
            item.item.toLowerCase().includes(q) ||
            item.category.toLowerCase().includes(q) ||
            String(item.price ?? "").includes(q)
        )
      : catalogItems.slice(0, 6);

    matchingFees.slice(0, 12).forEach((item, idx) => {
      const priceStr = item.price !== null ? `₹${item.price.toLocaleString("en-IN")}` : "Variable";
      list.push({
        id: `fee:${item.category}:${item.item}:${idx}`,
        group: "Fee Price Catalog",
        title: item.item,
        subtitle: item.category,
        rightText: priceStr,
        copyValue: `${item.item} — ${priceStr}`,
        action: () => {
          onNavigate("fees");
          onClose();
        },
      });
    });

    return list;
  }, [
    query,
    subjects,
    tcbrMode,
    feeCatalog,
    exams,
    onNavigate,
    onClose,
    onOpenWrapped,
    onOpenFreeSlots,
    onTogglePrivacy,
    onToggleExamMode,
    onToggleTheme,
    onCycleAccent,
    onExportIcs,
    onCopyTodayTimetable,
  ]);

  useEffect(() => {
    setSelectedIdx(0);
  }, [query]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelectedIdx((i) => (entries.length ? (i + 1) % entries.length : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelectedIdx((i) => (entries.length ? (i - 1 + entries.length) % entries.length : 0));
    } else if (e.key === "Enter" && entries[selectedIdx]) {
      e.preventDefault();
      entries[selectedIdx].action();
    } else if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    }
  };

  const handleCopy = (e: React.MouseEvent, id: string, text: string) => {
    e.stopPropagation();
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  const grouped = useMemo(() => {
    const groups: Record<string, { entry: PaletteEntry; globalIdx: number }[]> = {};
    entries.forEach((entry, idx) => {
      if (!groups[entry.group]) groups[entry.group] = [];
      groups[entry.group].push({ entry, globalIdx: idx });
    });
    return groups;
  }, [entries]);

  return (
    <AnimatePresence>
      {open && (
        <div
          className="no-print fixed inset-0 z-50 flex items-start justify-center bg-black/70 pt-[10vh] px-4 backdrop-blur-sm"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.98, y: -8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.98, y: -8 }}
            transition={{ duration: 0.14 }}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={handleKeyDown}
            className="w-full max-w-2xl overflow-hidden rounded-xl border border-hairline-strong bg-surface-1 shadow-2xl"
          >
            {/* Search Input */}
            <div className="flex items-center gap-3 border-b border-hairline px-4 py-3.5">
              <Search className="h-4 w-4 text-emerald shrink-0" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Jump to page, search enrolled subject %, or look up fee catalog (e.g. condonation)..."
                className="w-full bg-transparent text-sm text-ink-primary placeholder:text-ink-muted focus:outline-none"
              />
              {query && (
                <button
                  onClick={() => setQuery("")}
                  className="rounded p-1 text-ink-muted hover:text-ink-primary"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
              <kbd className="hidden sm:inline-block rounded border border-hairline-strong bg-surface-2 px-1.5 py-0.5 font-mono text-[10px] text-ink-secondary">
                ESC
              </kbd>
            </div>

            {/* Results */}
            <div className="max-h-[58vh] overflow-y-auto p-2 space-y-3">
              {entries.length === 0 ? (
                <div className="py-10 text-center text-xs text-ink-muted">
                  No matching pages, subjects, or fee catalog items for &ldquo;{query}&rdquo;.
                </div>
              ) : (
                Object.entries(grouped).map(([groupName, items]) => (
                  <div key={groupName}>
                    <div className="px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider text-ink-muted">
                      {groupName}
                    </div>
                    <div className="space-y-0.5">
                      {items.map(({ entry, globalIdx }) => {
                        const active = globalIdx === selectedIdx;
                        return (
                          <button
                            key={entry.id}
                            onMouseEnter={() => setSelectedIdx(globalIdx)}
                            onClick={entry.action}
                            className={`flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left transition-colors ${
                              active ? "bg-surface-2 text-ink-primary" : "text-ink-secondary hover:bg-surface-2/60"
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="truncate text-xs font-medium text-ink-primary">
                                {entry.title}
                              </div>
                              <div className="truncate text-[11px] text-ink-muted">
                                {entry.subtitle}
                              </div>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              {entry.badge}
                              {entry.rightText && (
                                <span className="font-mono text-xs font-semibold tabular-nums text-brass">
                                  {entry.rightText}
                                </span>
                              )}
                              {entry.copyValue && (
                                <span
                                  role="button"
                                  tabIndex={-1}
                                  onClick={(e) => handleCopy(e, entry.id, entry.copyValue!)}
                                  title="Copy fee item"
                                  className="rounded border border-hairline bg-canvas p-1 text-ink-muted hover:text-ink-primary"
                                >
                                  {copiedId === entry.id ? (
                                    <Check className="h-3 w-3 text-status-safe" />
                                  ) : (
                                    <Copy className="h-3 w-3" />
                                  )}
                                </span>
                              )}
                              <ArrowRight
                                className={`h-3.5 w-3.5 transition-opacity ${
                                  active ? "opacity-100 text-emerald" : "opacity-0"
                                }`}
                              />
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Footer */}
            <div className="flex items-center justify-between border-t border-hairline bg-surface-2/50 px-4 py-2 text-[11px] font-mono text-ink-muted">
              <span>↑↓ Navigate · ↵ Open</span>
              <span>
                {subjects.length} subjects · {feeCatalog?.catalog.length ?? 0} fee items
              </span>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
