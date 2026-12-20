import React, { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  Award,
  Bell,
  BookMarked,
  BookOpen,
  Calendar,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Copy,
  CreditCard,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  Home,
  LogOut,
  Menu,
  MessageSquare,
  Moon,
  Palette,
  RefreshCw,
  Search,
  Send,
  Settings,
  Sparkles,
  Sun,
  Ticket,
  User,
  X,
} from "lucide-react";
import { formatRelativeTime } from "@/lib/cache";
import { MadeBySunnyBadge } from "@/components/MadeBySunnyBadge";
import { ErpStatusBanner } from "@/components/ErpStatusBanner";
import { useOnlineStatus } from "@/components/OfflineBanner";
import { useErpHealth } from "@/context/ErpHealthContext";
import { usePrivacy } from "@/context/PrivacyContext";
import { STUDIO_ACCENTS, type StudioAccentId } from "@/lib/themes";
import type { AttendanceDiffRecord } from "@/lib/attendanceDiff";
import type { NavRoute, ProfileSummary, TermOptionsBundle } from "@/lib/types";

export type ThemeMode = "dark" | "light";

export interface TelegramLinkPayload {
  deep_link_url: string;
  tg_app_url: string;
  start_command: string;
  bot_username: string;
  expires_in_seconds: number;
}

interface AppShellProps {
  route: NavRoute;
  onNavigate: (r: NavRoute) => void;
  onPrefetch?: (r: NavRoute) => void;
  demoMode: boolean;
  profile: ProfileSummary | null;
  studyYear: number;
  termOptions: TermOptionsBundle;
  yearId: string;
  semId: string;
  onTermChange: (yearId: string, semId: string) => void;
  lastSynced: string | null;
  refreshing: boolean;
  onRefresh: () => void;
  onLogout: () => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  accentId: StudioAccentId;
  onChangeAccent: (id: StudioAccentId) => void;
  onOpenCommandPalette: () => void;
  attendanceDiff?: AttendanceDiffRecord | null;
  onDismissDiff?: () => void;
  onOpenWrapped?: () => void;
  onOpenTelegramAlerts?: () => Promise<TelegramLinkPayload | string | null> | void;
  children: React.ReactNode;
}

interface NavItem {
  id: NavRoute;
  label: string;
  icon: React.ElementType;
}

const DAILY_NAV_ITEMS: NavItem[] = [
  { id: "dashboard", label: "Home", icon: Home },
  { id: "attendance", label: "Attendance", icon: CheckSquare },
  { id: "timetable", label: "Timetable", icon: Clock },
  { id: "courses", label: "Courses & Marks", icon: BookOpen },
  { id: "cgpa", label: "CGPA", icon: Award },
];

const CAMPUS_NAV_ITEMS: NavItem[] = [
  { id: "exams", label: "Exam Section", icon: FileText },
  { id: "hallticket", label: "Hallticket", icon: Ticket },
  { id: "fees", label: "Fee Payments", icon: CreditCard },
  { id: "library", label: "Library & No-Due", icon: BookMarked },
  { id: "counselling", label: "Counselling Diary", icon: MessageSquare },
  { id: "profile", label: "Profile", icon: User },
];

const MOBILE_BOTTOM_TABS: { id: NavRoute; label: string; icon: React.ElementType }[] = [
  { id: "dashboard", label: "Home", icon: Home },
  { id: "attendance", label: "Attendance", icon: CheckSquare },
  { id: "timetable", label: "Timetable", icon: Clock },
  { id: "cgpa", label: "CGPA", icon: Award },
];

function getPageTitle(route: NavRoute): string {
  const all = [...DAILY_NAV_ITEMS, ...CAMPUS_NAV_ITEMS];
  const found = all.find((i) => i.id === route);
  return found?.label || "Home";
}

function formatCompactTermPill(yearLabel: string, semLabel: string): string {
  const yrShort = yearLabel.replace(/20(\d{2})-20(\d{2})/, "$1-$2");
  const semShort = semLabel
    .replace(/\s*Sem(?:ester)?/i, "")
    .replace(/\s*Term/i, "")
    .trim();
  return `${semShort || semLabel} ${yrShort}`.trim();
}

export const AppShell: React.FC<AppShellProps> = ({
  route,
  onNavigate,
  onPrefetch,
  demoMode,
  profile,
  studyYear,
  termOptions,
  yearId,
  semId,
  onTermChange,
  lastSynced,
  refreshing,
  onRefresh,
  onLogout,
  theme,
  onToggleTheme,
  accentId,
  onChangeAccent,
  onOpenCommandPalette,
  attendanceDiff,
  onDismissDiff,
  onOpenWrapped,
  onOpenTelegramAlerts,
  children,
}) => {
  const [collapsed, setCollapsed] = useState(false);
  const [tgLoading, setTgLoading] = useState(false);
  const [tgError, setTgError] = useState<string | null>(null);
  const [tgLink, setTgLink] = useState<TelegramLinkPayload | null>(null);
  const [tgCopied, setTgCopied] = useState(false);
  const [campusOpen, setCampusOpen] = useState(() =>
    CAMPUS_NAV_ITEMS.some((i) => i.id === route)
  );
  const [moreOpen, setMoreOpen] = useState(false);
  const [termMenuOpen, setTermMenuOpen] = useState(false);
  const [updatesOpen, setUpdatesOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<any>(null);

  const termMenuRef = useRef<HTMLDivElement>(null);
  const updatesMenuRef = useRef<HTMLDivElement>(null);
  const settingsMenuRef = useRef<HTMLDivElement>(null);
  const hoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const isOnline = useOnlineStatus();
  const { slowPending } = useErpHealth();
  const { privacyBlur, togglePrivacyBlur } = usePrivacy();
  const pageTitle = getPageTitle(route);
  const diffCount = attendanceDiff?.items?.length || 0;

  const currentYearLabel =
    termOptions.academic_years.find((y) => y.id === yearId)?.label || "";
  const currentSemLabel =
    termOptions.semesters.find((s) => s.id === semId)?.label || "";

  useEffect(() => {
    if (CAMPUS_NAV_ITEMS.some((i) => i.id === route)) {
      setCampusOpen(true);
    }
  }, [route]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (termMenuRef.current && !termMenuRef.current.contains(target)) {
        setTermMenuOpen(false);
      }
      if (updatesMenuRef.current && !updatesMenuRef.current.contains(target)) {
        setUpdatesOpen(false);
      }
      if (settingsMenuRef.current && !settingsMenuRef.current.contains(target)) {
        setSettingsOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMoreOpen(false);
        setTermMenuOpen(false);
        setUpdatesOpen(false);
        setSettingsOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  useEffect(() => {
    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e);
    };
    const handleAppInstalled = () => {
      setInstallPrompt(null);
    };
    window.addEventListener("beforeinstallprompt", handleBeforeInstall);
    window.addEventListener("appinstalled", handleAppInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstall);
      window.removeEventListener("appinstalled", handleAppInstalled);
    };
  }, []);

  const handleInstallClick = async () => {
    if (!installPrompt) return;
    try {
      await installPrompt.prompt();
      const choice = await installPrompt.userChoice;
      if (choice?.outcome === "accepted") {
        setInstallPrompt(null);
      }
    } catch {
      // Ignore
    }
  };

  const handleHoverPrefetch = (target: NavRoute) => {
    if (!onPrefetch) return;
    if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current);
    hoverTimerRef.current = setTimeout(() => {
      onPrefetch(target);
    }, 80);
  };

  const renderNavButton = (item: NavItem) => {
    const Icon = item.icon;
    const active = route === item.id;
    return (
      <button
        key={item.id}
        type="button"
        onClick={() => onNavigate(item.id)}
        onMouseEnter={() => handleHoverPrefetch(item.id)}
        onFocus={() => handleHoverPrefetch(item.id)}
        title={collapsed ? item.label : undefined}
        className={`relative group flex w-full min-h-[40px] items-center gap-3 rounded-lg px-3 py-2 text-left text-[13px] font-medium transition-colors ${
          active
            ? "text-ink-primary"
            : "text-ink-secondary hover:bg-surface-2/70 hover:text-ink-primary"
        }`}
      >
        {active && (
          <motion.span
            layoutId="nav-active-pill"
            transition={{ type: "spring", stiffness: 380, damping: 32 }}
            className="absolute inset-0 rounded-lg bg-emerald/12 border border-emerald/35"
          />
        )}
        <Icon
          className={`relative z-10 h-4 w-4 shrink-0 ${
            active ? "text-emerald" : "text-ink-muted group-hover:text-ink-primary"
          }`}
        />
        {!collapsed && <span className="relative z-10 truncate">{item.label}</span>}
      </button>
    );
  };

  const isMoreRouteActive =
    route === "courses" || CAMPUS_NAV_ITEMS.some((i) => i.id === route);

  return (
    <div className="min-h-[100dvh] overflow-x-hidden bg-canvas text-ink-primary flex">
      {/* Desktop Collapsible Rail (248px / 72px) */}
      <aside
        className={`no-print hidden lg:block shrink-0 transition-all duration-200 ${
          collapsed ? "w-[72px]" : "w-[248px]"
        }`}
      >
        <div className="sticky top-0 h-[100dvh] flex flex-col bg-surface-1 border-r border-hairline">
          {/* Brand Header with permanent Made by Sunny lockup */}
          <div
            className={`flex h-14 items-center border-b border-hairline ${
              collapsed ? "justify-center gap-1 px-2" : "justify-between px-4"
            }`}
          >
            <div className="flex items-center gap-2.5 overflow-hidden">
              <div
                className={`flex shrink-0 items-center justify-center rounded-lg bg-emerald text-canvas font-display font-bold tracking-tight ${
                  collapsed ? "h-7 w-7 text-[11px]" : "h-8 w-8 text-xs"
                }`}
              >
                EK
              </div>
              {!collapsed && (
                <div className="min-w-0">
                  <div className="font-display text-sm font-bold tracking-tight text-ink-primary truncate leading-tight">
                    EasyKLERP
                  </div>
                  <MadeBySunnyBadge className="mt-0.5" />
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => setCollapsed((c) => !c)}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-transparent text-ink-secondary hover:border-hairline hover:bg-surface-2 hover:text-ink-primary transition-colors"
              title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            >
              {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
            </button>
          </div>

          {/* Grouped Navigation */}
          <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-4">
            {/* Pinned Daily Group */}
            <div className="space-y-0.5">{DAILY_NAV_ITEMS.map(renderNavButton)}</div>

            {/* Collapsible Campus & Records Group */}
            <div className="pt-2 border-t border-hairline/70">
              {!collapsed ? (
                <button
                  type="button"
                  onClick={() => setCampusOpen((o) => !o)}
                  className="flex w-full items-center justify-between px-3 py-1.5 font-mono text-[10px] font-medium uppercase tracking-widest text-ink-muted hover:text-ink-primary"
                >
                  <span>Campus &amp; Records</span>
                  {campusOpen ? (
                    <ChevronUp className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" />
                  )}
                </button>
              ) : null}
              {(campusOpen || collapsed) && (
                <div className="mt-1 space-y-0.5">{CAMPUS_NAV_ITEMS.map(renderNavButton)}</div>
              )}
            </div>
          </nav>

          {/* Footer Student Identity Dossier */}
          <div className="border-t border-hairline p-3 space-y-2">
            {!collapsed && profile && (
              <div className="rounded-lg bg-canvas border border-hairline px-3 py-2.5 flex items-center gap-2.5">
                <div
                  className={`h-8 w-8 rounded-full border border-emerald/50 bg-surface-2 flex items-center justify-center shrink-0 overflow-hidden font-mono text-xs font-bold text-emerald ${
                    privacyBlur ? "privacy-blur" : ""
                  }`}
                >
                  {profile.photo_url ? (
                    <img
                      key={`${profile.university_id}-${profile.photo_url}`}
                      src={profile.photo_url}
                      alt={profile.name}
                      className="h-full w-full object-cover"
                      onError={(e) => {
                        (e.currentTarget as HTMLElement).style.display = "none";
                      }}
                    />
                  ) : (
                    profile.name?.charAt(0) || "K"
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold text-ink-primary truncate">{profile.name}</div>
                  <div className="mt-0.5 flex items-center justify-between text-[11px] font-mono text-ink-secondary tabular-nums">
                    <span className={privacyBlur ? "privacy-blur" : ""}>{profile.university_id}</span>
                    <span className="text-[10px] font-semibold text-brass">
                      YR {studyYear}
                    </span>
                  </div>
                </div>
              </div>
            )}
            {installPrompt && (
              <button
                type="button"
                onClick={handleInstallClick}
                className="flex w-full items-center justify-center gap-2 rounded-lg border border-emerald/40 bg-emerald/10 px-3 py-2 text-xs font-medium text-emerald hover:bg-emerald/20 transition-colors"
                title="Install EasyKLERP as an app"
              >
                <Download className="h-3.5 w-3.5" />
                {!collapsed && <span>Install App</span>}
              </button>
            )}
            <button
              type="button"
              onClick={onLogout}
              className="flex w-full items-center justify-center gap-2 rounded-lg border border-hairline bg-surface-2/60 px-3 py-2 text-xs font-medium text-ink-secondary hover:border-status-danger/50 hover:text-status-danger transition-colors"
            >
              <LogOut className="h-3.5 w-3.5" />
              {!collapsed && <span>{demoMode ? "Exit Demo" : "Sign Out"}</span>}
            </button>
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Slim Sticky 56px Top Bar */}
        <header className="no-print sticky top-0 z-30 flex h-14 items-center justify-between gap-2 border-b border-hairline bg-canvas/92 px-3.5 sm:px-5 lg:px-6 backdrop-blur-md">
          {/* Left: Mobile Brand Lockup (<lg) | Desktop Page Title (>=lg) */}
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex lg:hidden items-center gap-2 min-w-0">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald text-canvas font-display font-bold text-xs tracking-tight">
                EK
              </div>
              <div className="min-w-0">
                <div className="font-display text-sm font-bold tracking-tight text-ink-primary leading-tight truncate">
                  EasyKLERP
                </div>
                <MadeBySunnyBadge />
              </div>
            </div>

            <div className="hidden lg:flex items-center gap-3 min-w-0">
              {collapsed && (
                <div className="flex items-center gap-2 pr-3 border-r border-hairline shrink-0">
                  <MadeBySunnyBadge />
                </div>
              )}
              <h1 className="font-display text-base font-bold tracking-tight text-ink-primary truncate">
                {pageTitle}
              </h1>
            </div>
          </div>

          {/* Right Controls */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {/* Mobile Compact Term Pill (<md) + Popover Picker */}
            <div className="relative lg:hidden" ref={termMenuRef}>
              <button
                type="button"
                onClick={() => setTermMenuOpen((o) => !o)}
                aria-label="Select Academic Term"
                className="flex min-h-[44px] items-center gap-1.5 rounded-lg border border-hairline bg-surface-1 px-2.5 py-1.5 font-mono text-[11px] font-medium text-ink-primary hover:border-hairline-strong"
              >
                <span className="truncate max-w-[100px]">
                  {formatCompactTermPill(currentYearLabel, currentSemLabel)}
                </span>
                <ChevronDown className="h-3 w-3 text-ink-muted shrink-0" />
              </button>
              {termMenuOpen && (
                <div className="absolute right-0 mt-2 w-60 rounded-xl border border-hairline-strong bg-surface-1 p-3 shadow-2xl z-50 space-y-2.5">
                  <div className="font-mono text-[10px] uppercase tracking-wider text-ink-muted">
                    Academic Term
                  </div>
                  <select
                    value={yearId}
                    onChange={(e) => onTermChange(e.target.value, semId)}
                    aria-label="Academic Year"
                    className="w-full min-h-[44px] rounded-lg border border-hairline bg-canvas px-2.5 py-2 text-base font-mono text-ink-primary focus:border-emerald focus:outline-none"
                  >
                    {termOptions.academic_years.map((y) => (
                      <option key={y.id} value={y.id}>
                        {y.label}
                      </option>
                    ))}
                  </select>
                  <select
                    value={semId}
                    onChange={(e) => {
                      onTermChange(yearId, e.target.value);
                      setTermMenuOpen(false);
                    }}
                    aria-label="Semester"
                    className="w-full min-h-[44px] rounded-lg border border-hairline bg-canvas px-2.5 py-2 text-base font-medium text-ink-primary focus:border-emerald focus:outline-none"
                  >
                    {termOptions.semesters.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {/* Desktop Inline Term Dropdown (>=lg) */}
            <div className="hidden lg:flex items-center rounded-lg border border-hairline bg-surface-1 px-2 py-1 gap-1.5">
              <Calendar className="h-3.5 w-3.5 text-brass ml-1" />
              <select
                value={yearId}
                onChange={(e) => onTermChange(e.target.value, semId)}
                aria-label="Academic Year"
                className="bg-transparent px-1.5 py-0.5 text-xs font-mono text-ink-primary focus:outline-none cursor-pointer"
              >
                {termOptions.academic_years.map((y) => (
                  <option key={y.id} value={y.id} className="bg-surface-1 text-ink-primary">
                    {y.label}
                  </option>
                ))}
              </select>
              <span className="h-3.5 w-px bg-hairline-strong" />
              <select
                value={semId}
                onChange={(e) => onTermChange(yearId, e.target.value)}
                aria-label="Semester"
                className="bg-transparent px-1.5 py-0.5 text-xs font-medium text-ink-primary focus:outline-none cursor-pointer"
              >
                {termOptions.semesters.map((s) => (
                  <option key={s.id} value={s.id} className="bg-surface-1 text-ink-primary">
                    {s.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Desktop Quick Search Trigger */}
            <button
              type="button"
              onClick={onOpenCommandPalette}
              className="hidden lg:flex min-h-[36px] items-center gap-2 rounded-lg border border-hairline bg-surface-1 px-2.5 py-1.5 text-xs text-ink-secondary hover:border-hairline-strong hover:text-ink-primary transition-colors"
              title="Open Quick Search (Ctrl+K)"
              aria-label="Search"
            >
              <Search className="h-3.5 w-3.5 text-emerald" />
              <kbd className="rounded border border-hairline-strong bg-surface-2 px-1.5 py-0.5 font-mono text-[10px] text-ink-muted">
                Ctrl K
              </kbd>
            </button>

            {/* Updates Bell Popover (Replaces inline RECENT UPDATES strip) */}
            <div className="relative" ref={updatesMenuRef}>
              <button
                type="button"
                onClick={() => setUpdatesOpen((o) => !o)}
                title="Attendance Updates"
                aria-label="Attendance Updates"
                className="relative flex min-h-[44px] min-w-[44px] lg:min-h-[36px] lg:min-w-[36px] items-center justify-center rounded-lg border border-hairline bg-surface-1 text-ink-secondary hover:border-hairline-strong hover:text-ink-primary transition-colors"
              >
                <Bell className="h-4 w-4" />
                {diffCount > 0 && (
                  <span className="absolute top-2 right-2 lg:top-1.5 lg:right-1.5 flex h-2 w-2 rounded-full bg-emerald ring-2 ring-surface-1" />
                )}
              </button>
              {updatesOpen && (
                <div className="absolute right-0 mt-2 w-72 max-w-[calc(100vw-2rem)] rounded-xl border border-hairline-strong bg-surface-1 p-3 shadow-2xl z-50 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-ink-muted">
                      Attendance Updates
                    </span>
                    {diffCount > 0 && onDismissDiff && (
                      <button
                        type="button"
                        onClick={() => {
                          onDismissDiff();
                          setUpdatesOpen(false);
                        }}
                        className="font-mono text-[10px] text-ink-muted hover:text-ink-primary underline"
                      >
                        Dismiss all
                      </button>
                    )}
                  </div>
                  {diffCount > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {attendanceDiff!.items.map((item) => (
                        <span
                          key={item.key}
                          className={`inline-flex items-center rounded-md border px-2 py-1 font-mono text-[11px] tabular-nums ${
                            item.sentiment === "positive"
                              ? "border-status-safe/40 bg-status-safe/15 text-status-safe"
                              : item.sentiment === "negative"
                                ? "border-status-danger/40 bg-status-danger/15 text-status-danger"
                                : "border-hairline bg-surface-2 text-ink-primary"
                          }`}
                        >
                          {item.summaryText}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-ink-muted py-1">
                      No new attendance changes since your last sync.
                    </p>
                  )}
                </div>
              )}
            </div>

            {/* Telegram Alerts (hidden in demo mode) */}
            {!demoMode && onOpenTelegramAlerts && (
              <div className="relative">
                <button
                  type="button"
                  onClick={async () => {
                    if (tgLoading) return;
                    if (tgLink) {
                      setTgLink(null);
                      return;
                    }
                    setTgLoading(true);
                    setTgError(null);
                    setTgCopied(false);
                    try {
                      const result = await onOpenTelegramAlerts();
                      if (typeof result === "string" && result) {
                        setTgError(result);
                      } else if (result && typeof result === "object") {
                        setTgLink(result);
                      }
                    } finally {
                      setTgLoading(false);
                    }
                  }}
                  disabled={tgLoading || !isOnline}
                  title="Connect Telegram Alerts (8:30 PM IST)"
                  aria-label="Telegram Alerts"
                  className="flex min-h-[44px] min-w-[44px] lg:min-h-[36px] lg:min-w-0 lg:px-2.5 items-center justify-center gap-1.5 rounded-lg border border-hairline bg-surface-1 text-xs font-medium text-ink-primary hover:border-emerald/50 hover:bg-surface-2 disabled:opacity-50 transition-colors"
                >
                  <Send className={`h-4 w-4 lg:h-3.5 lg:w-3.5 ${tgLoading ? "animate-pulse text-emerald" : ""}`} />
                  <span className="hidden lg:inline">Alerts</span>
                </button>

                {tgError && (
                  <div className="absolute right-0 mt-2 w-64 rounded-xl border border-hairline-strong bg-surface-1 p-3 shadow-2xl z-50 text-xs text-ink-primary">
                    <div className="flex items-start justify-between gap-2">
                      <p className="leading-snug">{tgError}</p>
                      <button
                        type="button"
                        onClick={() => setTgError(null)}
                        aria-label="Dismiss"
                        className="text-ink-muted hover:text-ink-primary"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                )}

                {tgLink && (
                  <div className="fixed inset-x-3 top-16 sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-80 rounded-xl border border-hairline-strong bg-surface-1 p-4 shadow-2xl z-50 text-xs text-ink-primary space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 font-semibold text-sm text-ink-primary">
                        <Send className="h-4 w-4 text-emerald shrink-0" />
                        <span>Connect Telegram Alerts</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setTgLink(null)}
                        aria-label="Close"
                        className="text-ink-muted hover:text-ink-primary"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>

                    <div className="flex flex-col gap-2">
                      <a
                        href={tgLink.tg_app_url}
                        className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-emerald px-3 py-2.5 text-xs font-semibold text-canvas hover:opacity-90 transition-opacity"
                      >
                        <Send className="h-3.5 w-3.5" />
                        <span>Open in Telegram App</span>
                      </a>
                      <a
                        href={tgLink.deep_link_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-hairline bg-surface-2 px-3 py-2 text-xs font-medium text-ink-secondary hover:border-hairline-strong hover:text-ink-primary transition-colors"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        <span>Open via t.me</span>
                      </a>
                    </div>

                    <div className="rounded-lg border border-hairline bg-canvas/60 p-2.5 space-y-2">
                      <p className="text-[11px] leading-snug text-ink-secondary">
                        If the button doesn&apos;t open on college Wi-Fi, open{" "}
                        <span className="font-mono font-semibold text-ink-primary">
                          @{tgLink.bot_username || "EasyKLERPBot"}
                        </span>{" "}
                        in Telegram and send this:
                      </p>
                      <div className="flex items-center gap-1.5">
                        <code className="flex-1 truncate rounded-md border border-hairline bg-surface-2 px-2 py-1.5 font-mono text-[11px] text-ink-primary select-all">
                          {tgLink.start_command}
                        </code>
                        <button
                          type="button"
                          onClick={() => {
                            void navigator.clipboard?.writeText(tgLink.start_command);
                            setTgCopied(true);
                            setTimeout(() => setTgCopied(false), 2000);
                          }}
                          className="inline-flex shrink-0 items-center gap-1 rounded-md border border-hairline bg-surface-1 px-2.5 py-1.5 text-[11px] font-medium text-ink-primary hover:border-emerald/50 transition-colors"
                        >
                          {tgCopied ? (
                            <>
                              <Check className="h-3 w-3 text-emerald" />
                              <span>Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" />
                              <span>Copy</span>
                            </>
                          )}
                        </button>
                      </div>
                      <p className="text-[10px] text-ink-muted">
                        Link expires in {Math.round((tgLink.expires_in_seconds || 600) / 60)} min · single use
                      </p>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Refresh */}
            <button
              type="button"
              onClick={onRefresh}
              disabled={refreshing || !isOnline}
              title={
                !isOnline
                  ? "Unavailable offline — showing cached data"
                  : "Force refresh from KLERP"
              }
              aria-label="Refresh from KLERP"
              className="flex min-h-[44px] min-w-[44px] lg:min-h-[36px] lg:min-w-0 lg:px-2.5 items-center justify-center gap-1.5 rounded-lg border border-hairline bg-surface-1 text-xs font-medium text-ink-primary hover:border-emerald/50 hover:bg-surface-2 disabled:opacity-50 transition-colors"
            >
              <RefreshCw className={`h-4 w-4 lg:h-3.5 lg:w-3.5 ${refreshing ? "animate-spin text-emerald" : ""}`} />
              <span className="hidden lg:inline">Refresh</span>
            </button>

            {/* Desktop Unified Settings Popover (>=lg) */}
            <div className="relative hidden lg:block" ref={settingsMenuRef}>
              <button
                type="button"
                onClick={() => setSettingsOpen((o) => !o)}
                title="Preferences & Sync Status"
                aria-label="Preferences"
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-hairline bg-surface-1 text-ink-secondary hover:border-hairline-strong hover:text-ink-primary transition-colors"
              >
                <Settings className="h-4 w-4" />
              </button>
              {settingsOpen && (
                <div className="absolute right-0 mt-2 w-64 rounded-xl border border-hairline-strong bg-surface-1 p-3 shadow-2xl z-50 space-y-3">
                  <div className="flex items-center justify-between text-[11px] font-mono text-ink-secondary pb-2 border-b border-hairline">
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className={`h-2 w-2 rounded-full ${
                          refreshing ? "bg-brass animate-pulse" : isOnline ? "bg-status-safe" : "bg-zinc-500"
                        }`}
                      />
                      {refreshing
                        ? "Syncing..."
                        : isOnline
                          ? `Synced ${formatRelativeTime(lastSynced)}`
                          : `Offline · ${formatRelativeTime(lastSynced)}`}
                    </span>
                    {demoMode && (
                      <span className="font-bold uppercase text-brass">Demo</span>
                    )}
                  </div>

                  {/* Dark / Light Toggle */}
                  <button
                    type="button"
                    onClick={onToggleTheme}
                    className="flex w-full items-center justify-between rounded-lg border border-hairline bg-canvas px-3 py-2 text-xs text-ink-primary hover:border-hairline-strong"
                  >
                    <span className="inline-flex items-center gap-2">
                      {theme === "dark" ? (
                        <Sun className="h-3.5 w-3.5 text-brass" />
                      ) : (
                        <Moon className="h-3.5 w-3.5 text-emerald" />
                      )}
                      <span>{theme === "dark" ? "Light Mode (Archival)" : "Dark Mode (Carbon)"}</span>
                    </span>
                  </button>

                  {/* Privacy Blur Toggle */}
                  <button
                    type="button"
                    onClick={togglePrivacyBlur}
                    className="flex w-full items-center justify-between rounded-lg border border-hairline bg-canvas px-3 py-2 text-xs text-ink-primary hover:border-hairline-strong"
                  >
                    <span className="inline-flex items-center gap-2">
                      {privacyBlur ? (
                        <EyeOff className="h-3.5 w-3.5 text-brass" />
                      ) : (
                        <Eye className="h-3.5 w-3.5 text-ink-secondary" />
                      )}
                      <span>Privacy Blur (Shift+P)</span>
                    </span>
                    <span className="font-mono text-[10px] text-emerald">
                      {privacyBlur ? "ON" : "OFF"}
                    </span>
                  </button>

                  {/* Studio Accent Palette */}
                  <div className="space-y-1.5 pt-1 border-t border-hairline">
                    <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-ink-muted">
                      <Palette className="h-3 w-3 text-emerald" />
                      <span>Studio Accent</span>
                    </div>
                    <div className="grid grid-cols-1 gap-1">
                      {STUDIO_ACCENTS.map((pal) => {
                        const swatch = theme === "dark" ? pal.dark.hex : pal.light.hex;
                        const active = accentId === pal.id;
                        return (
                          <button
                            key={pal.id}
                            type="button"
                            onClick={() => onChangeAccent(pal.id)}
                            className={`flex items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors ${
                              active
                                ? "bg-surface-2 text-ink-primary font-semibold"
                                : "text-ink-secondary hover:bg-surface-2/60"
                            }`}
                          >
                            <span className="inline-flex items-center gap-2">
                              <span
                                className="h-3 w-3 rounded-full border border-white/20 shrink-0"
                                style={{ backgroundColor: swatch }}
                              />
                              <span>{pal.name}</span>
                            </span>
                            {active && <span className="font-mono text-[10px] text-emerald">ACTIVE</span>}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Unified ERP Health / Offline Banner (hidden when healthy) */}
        <ErpStatusBanner lastSynced={lastSynced} />

        {/* 2px Animated Indeterminate Progress Bar */}
        {refreshing && (
          <div className="sticky top-14 z-30">
            <div className="h-0.5 w-full bg-surface-2 overflow-hidden">
              <div className="h-full bg-emerald animate-indeterminate rounded-full" />
            </div>
            {slowPending && (
              <div className="border-b border-hairline bg-surface-1/95 px-4 py-1 text-center font-mono text-[11px] text-brass backdrop-blur-sm">
                Official KL ERP is responding slowly — waiting for newerp.kluniversity.in...
              </div>
            )}
          </div>
        )}

        {/* Main View Canvas (with bottom safe-area clearance on mobile) */}
        <main className="flex-1 px-4 pt-4 pb-24 lg:p-6 lg:pb-8 max-w-6xl w-full mx-auto">
          {children}
        </main>
      </div>

      {/* Mobile 5-Tab Bottom Navigation Bar (<1024px) */}
      <nav
        aria-label="Primary Mobile Navigation"
        className="no-print fixed bottom-0 inset-x-0 z-40 lg:hidden border-t border-hairline bg-surface-1/95 backdrop-blur-md pb-[env(safe-area-inset-bottom)]"
      >
        <div className="grid grid-cols-5 h-16 px-1">
          {MOBILE_BOTTOM_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = route === tab.id && !moreOpen;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  onNavigate(tab.id);
                }}
                onMouseEnter={() => handleHoverPrefetch(tab.id)}
                className={`flex min-h-[44px] flex-col items-center justify-center gap-1 rounded-lg text-[10px] font-medium transition-colors ${
                  active ? "text-emerald font-semibold" : "text-ink-muted hover:text-ink-primary"
                }`}
              >
                <Icon className="h-5 w-5 shrink-0" />
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setMoreOpen((o) => !o)}
            className={`flex min-h-[44px] flex-col items-center justify-center gap-1 rounded-lg text-[10px] font-medium transition-colors ${
              moreOpen || isMoreRouteActive
                ? "text-emerald font-semibold"
                : "text-ink-muted hover:text-ink-primary"
            }`}
          >
            <Menu className="h-5 w-5 shrink-0" />
            <span>More</span>
          </button>
        </div>
      </nav>

      {/* Mobile "More" Slide-Up Bottom Sheet */}
      {moreOpen && (
        <div
          className="no-print fixed inset-0 z-50 flex items-end justify-center bg-black/70 backdrop-blur-sm lg:hidden"
          onClick={() => setMoreOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="More Navigation and Settings"
        >
          <div
            className="w-full max-h-[85dvh] overflow-y-auto rounded-t-2xl border-t border-hairline-strong bg-surface-1 p-5 pb-[calc(1.5rem+env(safe-area-inset-bottom))] space-y-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-hairline pb-3">
              <div className="min-w-0">
                <div className="font-display text-base font-bold text-ink-primary">
                  {profile?.name || "Student Menu"}
                </div>
                <div className="font-mono text-[11px] text-ink-muted flex items-center gap-2">
                  {profile?.university_id && (
                    <span className={privacyBlur ? "privacy-blur" : ""}>{profile.university_id}</span>
                  )}
                  <span>· YR {studyYear}</span>
                  <span>· {isOnline ? `Synced ${formatRelativeTime(lastSynced)}` : "Offline"}</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMoreOpen(false)}
                aria-label="Close menu"
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-hairline bg-surface-2 text-ink-primary"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Section 1: Academics (Courses & Internals pinned #1) */}
            <div className="space-y-2">
              <div className="font-mono text-[10px] font-bold uppercase tracking-widest text-ink-muted">
                Academics
              </div>
              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  onNavigate("courses");
                }}
                className="flex min-h-[48px] w-full items-center justify-between rounded-xl border border-emerald/45 bg-emerald/12 px-4 py-3 text-left"
              >
                <span className="flex items-center gap-3">
                  <BookOpen className="h-5 w-5 text-emerald shrink-0" />
                  <span>
                    <span className="block font-display text-sm font-bold text-ink-primary">
                      Courses &amp; Internals
                    </span>
                    <span className="block text-[11px] text-ink-secondary">
                      Handouts, evaluation plans &amp; marks predictor
                    </span>
                  </span>
                </span>
                <ChevronRight className="h-4 w-4 text-emerald shrink-0" />
              </button>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { id: "exams" as NavRoute, label: "Exam Section", icon: FileText },
                  { id: "hallticket" as NavRoute, label: "Hallticket", icon: Ticket },
                ].map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setMoreOpen(false);
                        onNavigate(item.id);
                      }}
                      className="flex min-h-[44px] items-center gap-2.5 rounded-xl border border-hairline bg-canvas px-3.5 py-2.5 text-xs font-medium text-ink-primary"
                    >
                      <Icon className="h-4 w-4 text-brass shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Section 2: Campus & Records */}
            <div className="space-y-2">
              <div className="font-mono text-[10px] font-bold uppercase tracking-widest text-ink-muted">
                Campus &amp; Records
              </div>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { id: "fees" as NavRoute, label: "Fee Payments", icon: CreditCard },
                  { id: "library" as NavRoute, label: "Library & No-Due", icon: BookMarked },
                  { id: "counselling" as NavRoute, label: "Counselling Diary", icon: MessageSquare },
                  { id: "profile" as NavRoute, label: "Profile", icon: User },
                ].map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setMoreOpen(false);
                        onNavigate(item.id);
                      }}
                      className="flex min-h-[44px] items-center gap-2.5 rounded-xl border border-hairline bg-canvas px-3.5 py-2.5 text-xs font-medium text-ink-primary"
                    >
                      <Icon className="h-4 w-4 text-emerald shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
                {onOpenWrapped && (
                  <button
                    type="button"
                    onClick={() => {
                      setMoreOpen(false);
                      onOpenWrapped();
                    }}
                    className="col-span-2 flex min-h-[44px] items-center justify-between rounded-xl border border-brass/35 bg-brass/10 px-3.5 py-2.5 text-xs font-semibold text-brass"
                  >
                    <span className="flex items-center gap-2.5">
                      <Sparkles className="h-4 w-4 shrink-0" />
                      <span>KL Wrapped Summary</span>
                    </span>
                    <ChevronRight className="h-4 w-4 shrink-0" />
                  </button>
                )}
              </div>
            </div>

            {/* Section 3: App Controls */}
            <div className="space-y-2.5 pt-2 border-t border-hairline">
              <div className="font-mono text-[10px] font-bold uppercase tracking-widest text-ink-muted">
                App Controls
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={onToggleTheme}
                  className="flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-hairline bg-canvas px-3 py-2 text-xs font-medium text-ink-primary"
                >
                  {theme === "dark" ? (
                    <Sun className="h-4 w-4 text-brass" />
                  ) : (
                    <Moon className="h-4 w-4 text-emerald" />
                  )}
                  <span>{theme === "dark" ? "Light Theme" : "Dark Theme"}</span>
                </button>
                <button
                  type="button"
                  onClick={togglePrivacyBlur}
                  className="flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-hairline bg-canvas px-3 py-2 text-xs font-medium text-ink-primary"
                >
                  {privacyBlur ? (
                    <EyeOff className="h-4 w-4 text-brass" />
                  ) : (
                    <Eye className="h-4 w-4 text-ink-secondary" />
                  )}
                  <span>Blur: {privacyBlur ? "ON" : "OFF"}</span>
                </button>
              </div>

              <div className="flex items-center justify-between gap-2 rounded-xl border border-hairline bg-canvas px-3 py-2.5">
                <span className="font-mono text-[11px] text-ink-secondary">Studio Palette</span>
                <div className="flex items-center gap-2">
                  {STUDIO_ACCENTS.map((pal) => {
                    const swatch = theme === "dark" ? pal.dark.hex : pal.light.hex;
                    const active = accentId === pal.id;
                    return (
                      <button
                        key={pal.id}
                        type="button"
                        onClick={() => onChangeAccent(pal.id)}
                        aria-label={pal.name}
                        className={`h-7 w-7 rounded-full border-2 transition-transform ${
                          active ? "border-ink-primary scale-110" : "border-transparent opacity-70"
                        }`}
                        style={{ backgroundColor: swatch }}
                      />
                    );
                  })}
                </div>
              </div>

              {installPrompt && (
                <button
                  type="button"
                  onClick={handleInstallClick}
                  className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-emerald/40 bg-emerald/10 px-4 py-2.5 text-xs font-semibold text-emerald"
                >
                  <Download className="h-4 w-4" />
                  <span>Install App</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  onLogout();
                }}
                className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-status-danger/40 bg-status-danger/10 px-4 py-2.5 text-xs font-semibold text-status-danger"
              >
                <LogOut className="h-4 w-4" />
                <span>{demoMode ? "Exit Demo" : "Sign Out"}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
