import React, { useEffect, useRef, useState } from "react";
import {
  Award, Bell, BookMarked, BookOpen, CheckSquare, ClipboardCheck, Clock, CreditCard, FileText, Home, Menu,
  MessageSquare, Moon, RefreshCw, Search, Send, Settings, Sun, Ticket, User,
} from "lucide-react";
import { ErpStatusBanner } from "@/components/ErpStatusBanner";
import { MadeByBadge } from "@/components/MadeByBadge";
import { AniListAvatarPicker } from "@/components/AniListAvatarPicker";
import { useOnlineStatus } from "@/components/OfflineBanner";
import { MyPicture } from "@/components/StudentPicture";
import { Button, Dialog, Field, IconButton, inputClass, Switch } from "@/components/ui";
import { useErpHealth } from "@/context/ErpHealthContext";
import { usePrivacy } from "@/context/PrivacyContext";
import type { AttendanceDiffRecord } from "@/lib/attendanceDiff";
import { formatRelativeTime } from "@/lib/cache";
import { saveAvatar } from "@/lib/anilistAvatars";
import { chooseCharacter } from "@/lib/characters";
import { studentYears } from "@/lib/terms";
import { readableName } from "@/lib/text";
import { LOOKS, type Look, type ThemeMode } from "@/lib/themes";
import type { NavRoute, ProfileSummary, TermOptionsBundle } from "@/lib/types";

interface AppShellProps {
  route: NavRoute;
  onNavigate: (r: NavRoute) => void;
  onPrefetch?: (r: NavRoute) => void;
  demoMode: boolean;
  profile: ProfileSummary | null;
  studyYear: number;
  termOptions: TermOptionsBundle;
  activeYearId: string;
  yearId: string;
  semId: string;
  onTermChange: (yearId: string, semId: string) => void;
  lastSynced: string | null;
  refreshing: boolean;
  onRefresh: () => void;
  onLogout: () => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  look: Look;
  onChangeLook: (look: Look) => void;
  onOpenCommandPalette: () => void;
  attendanceDiff?: AttendanceDiffRecord | null;
  onDismissDiff?: () => void;
  onOpenWrapped?: () => void;
  onOpenTelegram?: () => void;
  children: React.ReactNode;
}

const NAV: { id: NavRoute; label: string; icon: React.ElementType }[] = [
  { id: "dashboard", label: "Home", icon: Home },
  { id: "attendance", label: "Attendance", icon: CheckSquare },
  { id: "timetable", label: "Timetable", icon: Clock },
  { id: "cgpa", label: "CGPA", icon: Award },
  { id: "courses", label: "Courses and internal", icon: BookOpen },
  { id: "exams", label: "Exams", icon: FileText },
  { id: "hallticket", label: "Hall ticket", icon: Ticket },
  { id: "fees", label: "Fees", icon: CreditCard },
  { id: "library", label: "Library", icon: BookMarked },
  { id: "counselling", label: "Counselling", icon: MessageSquare },
  { id: "feedback", label: "Feedback", icon: ClipboardCheck },
  { id: "profile", label: "Profile", icon: User },
];
const BOTTOM_TABS = NAV.slice(0, 4);
const MORE_ITEMS = NAV.slice(4);

type Sheet = "more" | "updates" | "settings" | "term" | null;

export const AppShell: React.FC<AppShellProps> = (props) => {
  const { route, onNavigate, onPrefetch, demoMode, profile, studyYear, termOptions, yearId, semId } = props;
  const { lastSynced, refreshing, attendanceDiff } = props;
  const [sheet, setSheet] = useState<Sheet>(null);
  const [installPrompt, setInstallPrompt] = useState<any>(null);
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isOnline = useOnlineStatus();
  const { slowPending } = useErpHealth();
  const { privacyBlur, togglePrivacyBlur } = usePrivacy();
  const changes = attendanceDiff?.items || [];
  const blur = privacyBlur ? "privacy-blur" : "";

  const years = studentYears(termOptions.academic_years, props.activeYearId, studyYear, yearId);
  const termsReady = years.length > 0 && termOptions.semesters.length > 0;
  const yearLabel = years.find((y) => y.id === yearId)?.label || "";
  const semLabel = termOptions.semesters.find((s) => s.id === semId)?.label || "";

  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e);
    };
    const onInstalled = () => setInstallPrompt(null);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const install = async () => {
    try {
      await installPrompt.prompt();
      const choice = await installPrompt.userChoice;
      if (choice?.outcome === "accepted") setInstallPrompt(null);
    } catch {
      setInstallPrompt(null);
    }
  };

  const prefetch = (target: NavRoute) => {
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
    hoverTimer.current = setTimeout(() => onPrefetch?.(target), 80);
  };
  /** Closes the open sheet first, then does the thing. */
  const leave = (action?: () => void) => () => {
    setSheet(null);
    action?.();
  };

  const selects = (stacked: boolean) => {
    const year = (
      <select value={yearId} disabled={!termsReady} onChange={(e) => props.onTermChange(e.target.value, semId)}>
        {!termsReady && <option value="">Loading</option>}
        {years.map((y) => (
          <option key={y.id} value={y.id}>
            {y.label}
          </option>
        ))}
      </select>
    );
    const sem = (
      <select value={semId} disabled={!termsReady} onChange={(e) => props.onTermChange(yearId, e.target.value)}>
        {!termsReady && <option value="">Loading</option>}
        {termOptions.semesters.map((s) => (
          <option key={s.id} value={s.id}>
            {s.label}
          </option>
        ))}
      </select>
    );
    if (stacked) {
      return (
        <div className="space-y-4">
          <Field label="Academic year">{year}</Field>
          <Field label="Semester">{sem}</Field>
        </div>
      );
    }
    const inline = { className: `${inputClass} !w-auto !rounded-full !bg-transparent pr-2` };
    return (
      <>
        {React.cloneElement(year, { ...inline, "aria-label": "Academic year" })}
        {React.cloneElement(sem, { ...inline, "aria-label": "Semester" })}
      </>
    );
  };

  const settings = (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm">Appearance</p>
        <div className="inline-flex rounded-full border border-hairline-strong bg-surface-2 p-0.5">
          <button
            type="button"
            aria-pressed={props.theme === "light"}
            onClick={() => props.theme !== "light" && props.onToggleTheme()}
            className={`inline-flex min-h-[32px] items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-colors ${
              props.theme === "light" ? "bg-accent text-accent-fg" : "text-ink-secondary hover:text-ink-primary"
            }`}
          >
            <Sun className="h-3.5 w-3.5" aria-hidden />
            Light
          </button>
          <button
            type="button"
            aria-pressed={props.theme === "dark"}
            onClick={() => props.theme !== "dark" && props.onToggleTheme()}
            className={`inline-flex min-h-[32px] items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-colors ${
              props.theme === "dark" ? "bg-accent text-accent-fg" : "text-ink-secondary hover:text-ink-primary"
            }`}
          >
            <Moon className="h-3.5 w-3.5" aria-hidden />
            Dark
          </button>
        </div>
      </div>
      <div>
        <p className="text-sm">Colour</p>
        <div className="mt-2 grid grid-cols-2 gap-2">
          {LOOKS.map((look) => (
            <button
              key={look.id}
              type="button"
              aria-pressed={props.look === look.id}
              onClick={() => props.onChangeLook(look.id)}
              className={`flex min-h-[44px] items-center gap-2.5 rounded-full border px-3.5 text-sm transition-colors ${
                props.look === look.id ? "border-accent bg-accent/10 font-semibold text-accent" : "border-hairline-strong text-ink-secondary hover:text-ink-primary"
              }`}
            >
              <span className="h-5 w-5 rounded-full border border-hairline-strong" style={{ backgroundColor: look.swatch }} />
              {look.name}
            </button>
          ))}
        </div>
      </div>
      <AniListAvatarPicker />
      <Switch
        label="Hide marks and personal details"
        hint="Shift + P"
        checked={privacyBlur}
        onChange={togglePrivacyBlur}
      />
      <div className="border-t border-hairline pt-3">
        <Button
          look="quiet"
          className="w-full !justify-center !text-xs text-ink-secondary hover:text-status-danger"
          onClick={() => {
            saveAvatar(null);
            chooseCharacter(null);
            props.onChangeLook("blue");
            try {
              localStorage.removeItem("easyklerp_theme_v2");
            } catch {
              // Ignore
            }
            const prefersDark =
              typeof window !== "undefined" &&
              typeof window.matchMedia === "function" &&
              window.matchMedia("(prefers-color-scheme: dark)").matches;
            const target = prefersDark ? "dark" : "light";
            if (props.theme !== target) props.onToggleTheme();
          }}
        >
          Reset to default
        </Button>
      </div>
    </div>
  );

  const extras = (
    <div className="grid gap-2">
      {props.onOpenTelegram && <Button onClick={leave(props.onOpenTelegram)}>Telegram alerts</Button>}
      {props.onOpenWrapped && <Button onClick={leave(props.onOpenWrapped)}>Semester recap</Button>}
      {installPrompt && <Button onClick={() => void install()}>Install the app</Button>}
    </div>
  );

  const synced = !isOnline
    ? "Offline"
    : refreshing
      ? slowPending
        ? "The ERP is slow, still loading"
        : "Updating"
      : `Updated ${formatRelativeTime(lastSynced).toLowerCase()}`;

  return (
    <div className="flex min-h-[100dvh] bg-canvas text-ink-primary">
      <aside className="no-print sticky top-0 hidden h-[100dvh] w-60 shrink-0 flex-col border-r border-hairline bg-surface-1 lg:flex">
        <div className="px-5 pb-3 pt-5">
          <p className="text-2xl font-medium tracking-[-0.04em]">EasyKLERP</p>
          <MadeByBadge size="sm" className="mt-1.5" />
        </div>
        <nav aria-label="Pages" className="scroll-quiet flex-1 space-y-0.5 overflow-y-auto px-3">
          {NAV.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              aria-current={route === id ? "page" : undefined}
              onClick={() => onNavigate(id)}
              onMouseEnter={() => prefetch(id)}
              onFocus={() => prefetch(id)}
              className={`flex min-h-[40px] w-full items-center gap-3 rounded-full px-4 [@media(max-height:700px)]:min-h-[34px] text-left text-sm transition-colors ${
                route === id
                  ? "bg-accent font-medium text-accent-fg"
                  : "text-ink-secondary hover:bg-surface-2 hover:text-accent"
              }`}
            >
              <Icon className={"h-[18px] w-[18px] shrink-0"} aria-hidden />
              {label}
            </button>
          ))}
        </nav>
        <div className="space-y-2 p-3">
          <div role="group" aria-label="Colour" className="flex items-center gap-1 pb-1 [@media(max-height:700px)]:hidden">
            {LOOKS.map((look) => (
              <button
                key={look.id}
                type="button"
                title={look.name}
                aria-label={look.name}
                aria-pressed={props.look === look.id}
                onClick={() => props.onChangeLook(look.id)}
                className={`grid h-9 w-9 place-items-center rounded-full border-2 ${
                  props.look === look.id ? "border-accent" : "border-transparent hover:border-hairline-strong"
                }`}
              >
                <span className="h-5 w-5 rounded-full border border-hairline-strong" style={{ backgroundColor: look.swatch }} />
              </button>
            ))}
            <button
              type="button"
              onClick={props.onToggleTheme}
              title={props.theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
              aria-label={props.theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
              className="ml-auto grid h-9 w-9 place-items-center rounded-full border border-hairline-strong text-ink-secondary hover:border-accent hover:text-accent transition-colors"
            >
              {props.theme === "dark" ? <Sun className="h-4 w-4" aria-hidden /> : <Moon className="h-4 w-4" aria-hidden />}
            </button>
          </div>
          {profile && (
            <button
              type="button"
              onClick={() => onNavigate("profile")}
              className="flex w-full items-center gap-3 rounded-xl p-2 text-left text-sm hover:bg-surface-2"
            >
              <span className="block h-11 w-[37px] shrink-0 overflow-hidden rounded-lg bg-surface-2 text-sm">
                <MyPicture profile={profile} />
              </span>
              <span className="min-w-0">
                <span className="block truncate font-medium">{readableName(profile.name)}</span>
                <span className={`block text-xs tabular-nums text-ink-secondary ${blur}`}>{profile.university_id}</span>
              </span>
            </button>
          )}
          <Button look="quiet" className="w-full !justify-start !px-2" onClick={props.onLogout}>
            {demoMode ? "Leave the demo" : "Sign out"}
          </Button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-30 flex h-14 items-center gap-1 bg-canvas/95 px-3 md:px-6">
          <button
            type="button"
            onClick={() => setSheet("term")}
            aria-label={`Semester: ${semLabel} ${yearLabel}. Change`}
            className="min-h-[44px] min-w-0 truncate rounded-lg px-1 text-left text-sm font-medium underline decoration-hairline-strong underline-offset-4 lg:hidden"
          >
            {termsReady ? `${semLabel} ${yearLabel}` : "Loading"}
          </button>
          <div className="hidden items-center gap-2 lg:flex">{selects(false)}</div>
          <p className="ml-auto hidden px-2 text-xs text-ink-secondary sm:block" role="status">
            {demoMode ? "Demo data" : synced}
          </p>
          <div className="ml-auto flex items-center gap-1 sm:ml-0">
            <IconButton label="Search (Ctrl K)" onClick={props.onOpenCommandPalette}>
              <Search className="h-5 w-5" />
            </IconButton>
            <IconButton
              label={changes.length ? `${changes.length} attendance changes` : "Attendance changes"}
              className="relative"
              onClick={() => setSheet("updates")}
            >
              <Bell className="h-5 w-5" />
              {changes.length > 0 && <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-accent" />}
            </IconButton>
            {props.onOpenTelegram && (
              <button
                type="button"
                onClick={props.onOpenTelegram}
                aria-label="Telegram alerts"
                title="Telegram alerts"
                className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full border border-hairline-strong bg-surface-1 px-3 text-xs font-medium text-ink-primary transition-colors hover:border-accent hover:text-accent md:h-[36px]"
              >
                <Send className="h-3.5 w-3.5 text-accent" aria-hidden />
                <span className="hidden sm:inline">Alerts</span>
              </button>
            )}
            <IconButton label="Refresh from the ERP" disabled={refreshing || !isOnline} onClick={props.onRefresh}>
              <RefreshCw className={`h-5 w-5 ${refreshing ? "animate-spin" : ""}`} />
            </IconButton>
            <IconButton label="Settings" className="hidden lg:inline-flex" onClick={() => setSheet("settings")}>
              <Settings className="h-5 w-5" />
            </IconButton>
          </div>
        </header>
        {refreshing && (
          <div className="sticky top-14 z-30 -mt-0.5 h-0.5 overflow-hidden" aria-hidden>
            <div className="h-full animate-indeterminate bg-accent" />
          </div>
        )}
        <ErpStatusBanner lastSynced={lastSynced} />
        <main
          className={`mx-auto w-full flex-1 px-4 pb-32 pt-5 md:px-6 ${
            route === "timetable"
              ? "max-w-[1800px] lg:pb-16 lg:pt-8 xl:pb-3 xl:pt-1"
              : "max-w-[1160px] lg:pb-16 lg:pt-8"
          }`}
        >
          {props.children}
        </main>
      </div>

      <nav
        aria-label="Main pages"
        className="slab no-print fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-40 mx-auto grid max-w-md grid-cols-5 rounded-full p-1.5 ring-1 ring-white/20 shadow-[0_12px_32px_-8px_rgb(0_0_0/0.45)] lg:hidden"
      >
        {BOTTOM_TABS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            aria-current={route === id ? "page" : undefined}
            onClick={() => onNavigate(id)}
            className={`flex h-[52px] flex-col items-center justify-center gap-0.5 rounded-full text-[11px] transition-colors ${
              route === id ? "bg-accent font-medium text-accent-fg" : "text-ink-secondary"
            }`}
          >
            <Icon className="h-5 w-5" aria-hidden />
            {label}
          </button>
        ))}
        <button
          type="button"
          onClick={() => setSheet("more")}
          className={`flex h-[52px] flex-col items-center justify-center gap-0.5 rounded-full text-[11px] transition-colors ${
            MORE_ITEMS.some((i) => i.id === route) ? "bg-accent font-medium text-accent-fg" : "text-ink-secondary"
          }`}
        >
          <Menu className="h-5 w-5" aria-hidden />
          More
        </button>
      </nav>

      {sheet === "term" && (
        <Dialog title="Semester" size="sm" onClose={leave()} footer={<Button look="primary" onClick={leave()}>Done</Button>}>
          {selects(true)}
        </Dialog>
      )}

      {sheet === "updates" && (
        <Dialog
          title="Attendance changes"
          size="sm"
          onClose={leave()}
          footer={changes.length > 0 && props.onDismissDiff && <Button onClick={leave(props.onDismissDiff)}>Clear</Button>}
        >
          {changes.length === 0 ? (
            <p className="text-sm text-ink-secondary">Nothing has changed since your last visit.</p>
          ) : (
            <ul className="divide-y divide-hairline text-sm">
              {changes.map((item) => (
                <li
                  key={item.key}
                  className={`py-2.5 ${
                    item.sentiment === "positive"
                      ? "text-status-safe"
                      : item.sentiment === "negative"
                        ? "text-status-danger"
                        : ""
                  }`}
                >
                  {item.summaryText}
                </li>
              ))}
            </ul>
          )}
        </Dialog>
      )}

      {sheet === "settings" && (
        <Dialog title="Settings" size="sm" onClose={leave()}>
          <div className="space-y-5">
            {settings}
            {extras}
          </div>
        </Dialog>
      )}

      {sheet === "more" && (
        <Dialog title={readableName(profile?.name) || "More"} note={synced} size="sm" onClose={leave()}>
          <div className="space-y-5">
            <ul className="-mx-2">
              {MORE_ITEMS.map(({ id, label, icon: Icon }) => (
                <li key={id}>
                  <button
                    type="button"
                    onClick={leave(() => onNavigate(id))}
                    className="flex min-h-[48px] w-full items-center gap-3 rounded-lg px-2 text-left hover:bg-surface-2"
                  >
                    <Icon className={`h-5 w-5 ${route === id ? "text-accent" : "text-ink-secondary"}`} aria-hidden />
                    {label}
                  </button>
                </li>
              ))}
            </ul>
            {settings}
            {extras}
            <Button look="danger" className="w-full" onClick={leave(props.onLogout)}>
              {demoMode ? "Leave the demo" : "Sign out"}
            </Button>
          </div>
        </Dialog>
      )}
    </div>
  );
};
