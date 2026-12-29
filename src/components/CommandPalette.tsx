import React, { useEffect, useMemo, useState } from "react";
import { hasClasses } from "@/lib/attendanceMath";
import { getSeatDateText } from "@/lib/examSeating";
import { readableName } from "@/lib/text";
import type { AttendanceSubject, ExamsResponse, FeeCatalogResponse, NavRoute, TcbrMode } from "@/lib/types";
import { Dialog, inputClass } from "./ui";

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

interface Entry {
  id: string;
  group: string;
  title: string;
  /** Extra words that find this entry. */
  words: string;
  detail?: string;
  run: () => void;
}

const PAGES: [NavRoute, string, string][] = [
  ["dashboard", "Home", "dashboard today"],
  ["attendance", "Attendance", "register percentage tcbr"],
  ["timetable", "Timetable", "schedule classes"],
  ["cgpa", "CGPA", "sgpa grades planner what if"],
  ["courses", "Courses and internal", "internals handout predictor"],
  ["exams", "Exams", "seating results answer scripts question papers"],
  ["hallticket", "Hall ticket", "hallticket exam"],
  ["fees", "Fees", "payments receipts catalog"],
  ["library", "Library", "books no due"],
  ["counselling", "Counselling", "diary counsellor"],
  ["feedback", "Feedback", "faculty rating pending form"],
  ["profile", "Profile", "student details"],
];

const PaletteDialog: React.FC<CommandPaletteProps> = (props) => {
  const { onClose, onNavigate, subjects, tcbrMode, feeCatalog, exams, onEnsureCatalog } = props;
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);

  useEffect(() => onEnsureCatalog(), [onEnsureCatalog]);

  const all = useMemo<Entry[]>(() => {
    const action = (id: string, title: string, words: string, run?: () => void): Entry[] =>
      run ? [{ id, group: "Actions", title, words, run }] : [];
    return [
      ...PAGES.map(([id, title, words]) => ({ id, group: "Pages", title, words, run: () => onNavigate(id) })),
      ...action("skip", "Can I skip today?", "bunk morning attendance", () => {
        onNavigate("dashboard");
        setTimeout(() => document.getElementById("morning-triage-card")?.scrollIntoView({ block: "center" }), 120);
      }),
      ...action("copy", "Copy today's timetable for WhatsApp", "share schedule", props.onCopyTodayTimetable),
      ...action("ics", "Add the timetable to my calendar", "export ics google apple", props.onExportIcs),
      ...action("free", "Find free time with friends", "slots overlap gap", props.onOpenFreeSlots),
      ...action("recap", "Make a semester recap", "wrapped poster share story", props.onOpenWrapped),
      ...action("exam", "Show or hide exam shortcuts", "exam mode week", props.onToggleExamMode),
      ...action("blur", "Hide or show marks and personal details", "privacy blur", props.onTogglePrivacy),
      ...action("theme", "Switch between dark and light", "theme mode", props.onToggleTheme),
      ...action("accent", "Change the colour", "accent theme palette", props.onCycleAccent),
      ...subjects.map((s) => {
        const m = s.modes[tcbrMode];
        return {
          id: `subject:${s.course_code}`,
          group: "Subjects",
          title: readableName(s.course_name) || s.course_code,
          words: s.course_code,
          detail: hasClasses(m) ? `${m.percentage}%` : "No class yet",
          run: () => onNavigate("attendance"),
        };
      }),
      ...(exams?.seating || []).map((seat, i) => ({
        id: `seat:${i}`,
        group: "Exam seats",
        title: readableName(seat.course_name) || seat.course_code || "Exam",
        words: `${seat.course_code} ${seat.room_no} seating`,
        detail: [getSeatDateText(seat), seat.room_no && `room ${seat.room_no}`].filter(Boolean).join(", "),
        run: () => onNavigate("exams"),
      })),
      ...(feeCatalog?.catalog || []).map((fee, i) => ({
        id: `fee:${i}`,
        group: "Fees",
        title: fee.item,
        words: fee.category,
        detail: fee.price === null ? "Price varies" : `₹${fee.price.toLocaleString("en-IN")}`,
        run: () => onNavigate("fees"),
      })),
    ];
  }, [props, onNavigate, subjects, tcbrMode, feeCatalog, exams]);

  const q = query.trim().toLowerCase();
  const matches = all.filter((e) =>
    q ? `${e.title} ${e.words}`.toLowerCase().includes(q) : e.group === "Pages" || e.group === "Actions"
  );
  const perGroup: Record<string, number> = {};
  const shown = matches.filter((e) => (perGroup[e.group] = (perGroup[e.group] || 0) + 1) <= 12);
  const active = Math.min(index, Math.max(0, shown.length - 1));

  const pick = (entry: Entry) => {
    onClose();
    entry.run();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!shown.length) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const next = (active + (e.key === "ArrowDown" ? 1 : -1) + shown.length) % shown.length;
      setIndex(next);
      document.getElementById(`palette-${next}`)?.scrollIntoView({ block: "nearest" });
    } else if (e.key === "Enter") {
      e.preventDefault();
      pick(shown[active]);
    }
  };

  return (
    <Dialog title="Search" flush onClose={onClose} className="h-[85dvh] md:h-[70dvh]">
      <div className="sticky top-0 border-b border-hairline bg-surface-1 p-3">
        <input
          autoFocus
          type="search"
          role="combobox"
          aria-expanded
          aria-controls="palette-list"
          aria-activedescendant={shown.length ? `palette-${active}` : undefined}
          aria-label="Search pages, subjects and fees"
          placeholder="Page, subject, exam or fee"
          className={inputClass}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setIndex(0);
          }}
          onKeyDown={onKeyDown}
        />
      </div>
      {shown.length === 0 && <p className="p-5 text-sm text-ink-secondary">Nothing found for “{query}”.</p>}
      <ul id="palette-list" role="listbox" aria-label="Results" className="p-2">
        {shown.map((entry, i) => (
          <React.Fragment key={entry.id}>
            {entry.group !== shown[i - 1]?.group && (
              <li role="presentation" className="px-3 pb-1 pt-3 text-xs text-ink-secondary">
                {entry.group}
              </li>
            )}
            <li
              id={`palette-${i}`}
              role="option"
              aria-selected={i === active}
              onMouseMove={() => setIndex(i)}
              onClick={() => pick(entry)}
              className={`flex min-h-[44px] cursor-pointer items-center justify-between gap-4 rounded-lg px-3 py-2 ${
                i === active ? "bg-surface-2" : ""
              }`}
            >
              <span className="min-w-0">{entry.title}</span>
              {entry.detail && <span className="shrink-0 text-right text-sm tabular-nums text-ink-secondary">{entry.detail}</span>}
            </li>
          </React.Fragment>
        ))}
      </ul>
    </Dialog>
  );
};

export const CommandPalette: React.FC<CommandPaletteProps> = (props) => (props.open ? <PaletteDialog {...props} /> : null);
