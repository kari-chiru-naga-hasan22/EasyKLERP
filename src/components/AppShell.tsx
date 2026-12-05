import React, { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  Award,
  BookMarked,
  BookOpen,
  Calendar,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Clock,
  CreditCard,
  Download,
  Eye,
  EyeOff,
  FileText,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Moon,
  Palette,
  RefreshCw,
  Search,
  Sun,
  Ticket,
  User,
  X,
} from "lucide-react";
import { formatRelativeTime } from "@/lib/cache";
import { MadeBySunnyBadge } from "@/components/MadeBySunnyBadge";
import { OfflineBanner, useOnlineStatus } from "@/components/OfflineBanner";
import { usePrivacy } from "@/context/PrivacyContext";
import { STUDIO_ACCENTS, type StudioAccentId } from "@/lib/themes";
import type { NavRoute, ProfileSummary, TermOptionsBundle } from "@/lib/types";

export type ThemeMode = "dark" | "light";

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
  children: React.ReactNode;
}

interface NavGroup {
  section: string;
  items: { id: NavRoute; label: string; icon: React.ElementType }[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    section: "Overview",
    items: [{ id: "dashboard", label: "Dashboard", icon: LayoutDashboard }],
  },
  {
    section: "Academics",
    items: [
      { id: "attendance", label: "Attendance Register", icon: CheckSquare },
      { id: "courses", label: "Courses & Internals", icon: BookOpen },
      { id: "timetable", label: "Time Tables", icon: Clock },
      { id: "cgpa", label: "My CGPA", icon: Award },
    ],
  },
  {
    section: "Campus & Finance",
    items: [
      { id: "exams", label: "Exam Section", icon: FileText },
      { id: "fees", label: "Fee Payments & Catalog", icon: CreditCard },
      { id: "library", label: "Library & No-Due", icon: BookMarked },
      { id: "hallticket", label: "Hallticket", icon: Ticket },
    ],
  },
  {
    section: "Records",
    items: [
      { id: "counselling", label: "Counselling Diary", icon: MessageSquare },
      { id: "profile", label: "Student Profile", icon: User },
    ],
  },
];

function getActiveMeta(route: NavRoute): { section: string; label: string } {
  for (const g of NAV_GROUPS) {
    const found = g.items.find((i) => i.id === route);
    if (found) return { section: g.section, label: found.label };
  }
  return { section: "Overview", label: "Dashboard" };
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
  children,
}) => {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<any>(null);
  const [accentMenuOpen, setAccentMenuOpen] = useState(false);
  const accentMenuRef = useRef<HTMLDivElement>(null);
  const isOnline = useOnlineStatus();
  const { privacyBlur, togglePrivacyBlur } = usePrivacy();
  const activeMeta = getActiveMeta(route);
  const hoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (accentMenuRef.current && !accentMenuRef.current.contains(e.target as Node)) {
        setAccentMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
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

  const sidebarContent = (
    <div className="flex h-full flex-col bg-surface-1 border-r border-hairline">
      {/* Brand Header */}
      <div className="flex h-[60px] items-center justify-between px-4 border-b border-hairline">
        <div className="flex items-center gap-2.5 overflow-hidden">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald text-canvas font-display font-bold text-xs tracking-tight">
            EK
          </div>
          {!collapsed && (
            <div className="min-w-0">
              <div className="font-display text-sm font-bold tracking-tight text-ink-primary truncate">
                EasyKLERP
              </div>
              <div className="font-mono text-[10px] uppercase tracking-wider text-ink-muted truncate">
                KL Command
              </div>
            </div>
          )}
        </div>
        <button
          onClick={() => setCollapsed((c) => !c)}
          className="hidden lg:flex h-7 w-7 items-center justify-center rounded-md border border-transparent text-ink-secondary hover:border-hairline hover:bg-surface-2 hover:text-ink-primary transition-colors"
          title={collapsed ? "Expand rail" : "Collapse rail"}
        >
          {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
        </button>
      </div>

      {/* Grouped Navigation */}
      <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-4">
        {NAV_GROUPS.map((group) => (
          <div key={group.section}>
            {!collapsed && (
              <div className="px-3 pb-1.5 font-mono text-[10px] font-medium uppercase tracking-widest text-ink-muted">
                {group.section}
              </div>
            )}
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = route === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => {
                      onNavigate(item.id);
                      setMobileOpen(false);
                    }}
                    onMouseEnter={() => handleHoverPrefetch(item.id)}
                    onFocus={() => handleHoverPrefetch(item.id)}
                    title={collapsed ? item.label : undefined}
                    className={`relative group flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-[13px] font-medium transition-colors ${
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
              })}
            </div>
          </div>
        ))}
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
                <span className="rounded bg-brass/15 px-1.5 py-0.5 text-[10px] font-semibold text-brass">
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
          onClick={onLogout}
          className="flex w-full items-center justify-center gap-2 rounded-lg border border-hairline bg-surface-2/60 px-3 py-2 text-xs font-medium text-ink-secondary hover:border-status-danger/50 hover:text-status-danger transition-colors"
        >
          <LogOut className="h-3.5 w-3.5" />
          {!collapsed && <span>{demoMode ? "Exit Demo" : "Sign Out"}</span>}
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-canvas text-ink-primary flex">
      {/* Desktop Collapsible Rail (248px / 72px) */}
      <aside
        className={`no-print hidden lg:block shrink-0 transition-all duration-200 ${
          collapsed ? "w-[72px]" : "w-[248px]"
        }`}
      >
        <div className="sticky top-0 h-screen">{sidebarContent}</div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="no-print fixed inset-0 z-50 flex lg:hidden">
          <div className="w-[248px] h-full">{sidebarContent}</div>
          <div
            className="flex-1 bg-black/70 backdrop-blur-sm"
            onClick={() => setMobileOpen(false)}
          >
            <button
              onClick={() => setMobileOpen(false)}
              className="m-4 rounded-lg bg-surface-1 p-2 text-ink-primary border border-hairline"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>
      )}

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Sticky 60px Top Command Bar */}
        <header className="no-print sticky top-0 z-30 flex h-[60px] items-center justify-between gap-3 border-b border-hairline bg-canvas/90 px-4 lg:px-6 backdrop-blur-md">
          <div className="flex items-center gap-3 min-w-0 shrink-0">
            <button
              onClick={() => setMobileOpen(true)}
              className="lg:hidden rounded-lg border border-hairline bg-surface-1 p-2 text-ink-primary"
              aria-label="Open menu"
            >
              <Menu className="h-4 w-4" />
            </button>

            {/* Breadcrumb (Widescreen 2xl+) */}
            <div className="hidden 2xl:flex items-center gap-2 text-xs min-w-0">
              <span className="font-mono uppercase tracking-wider text-ink-muted">
                {activeMeta.section}
              </span>
              <span className="text-ink-muted">/</span>
              <span className="font-display font-semibold text-ink-primary truncate">
                {activeMeta.label}
              </span>
            </div>

            {/* Unified Academic Year & Semester Pill */}
            <div className="flex items-center rounded-lg border border-hairline bg-surface-1 px-2 py-1 gap-1.5">
              <Calendar className="hidden sm:block h-3.5 w-3.5 text-brass ml-1" />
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
          </div>

          {/* Top Middle Space: Centered "Made by Sunny" Signature Credit (>=1280px) */}
          <div className="hidden xl:flex flex-1 items-center justify-center min-w-0 px-2">
            <MadeBySunnyBadge />
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Ctrl+K Command Palette Trigger */}
            <button
              onClick={onOpenCommandPalette}
              className="flex items-center gap-2 rounded-lg border border-hairline bg-surface-1 px-2.5 py-1.5 text-xs text-ink-secondary hover:border-hairline-strong hover:text-ink-primary transition-colors"
              title="Open Quick Search (Ctrl+K)"
            >
              <Search className="h-3.5 w-3.5 text-emerald" />
              <span className="hidden md:inline">Quick Search</span>
              <kbd className="hidden sm:inline-block rounded border border-hairline-strong bg-surface-2 px-1.5 py-0.5 font-mono text-[10px] text-ink-muted">
                Ctrl K
              </kbd>
            </button>

            {demoMode && (
              <span className="hidden sm:inline-flex items-center rounded-md border border-brass/40 bg-brass/15 px-2 py-1 font-mono text-[10px] font-semibold uppercase tracking-wider text-brass">
                Demo
              </span>
            )}

            {/* Sync Status Pill */}
            <div className="hidden md:flex items-center gap-2 rounded-lg border border-hairline bg-surface-1 px-2.5 py-1.5 text-xs text-ink-secondary">
              <span
                className={`h-2 w-2 rounded-full ${
                  refreshing
                    ? "bg-brass animate-pulse"
                    : typeof navigator !== "undefined" && !navigator.onLine
                    ? "bg-zinc-500"
                    : "bg-status-safe"
                }`}
              />
              <span className="font-mono text-[11px] tabular-nums">
                {refreshing
                  ? "Refreshing in background..."
                  : typeof navigator !== "undefined" && !navigator.onLine
                  ? `Offline cache · ${formatRelativeTime(lastSynced)}`
                  : `Synced ${formatRelativeTime(lastSynced)}`}
              </span>
            </div>

            {/* Refresh */}
            <button
              onClick={onRefresh}
              disabled={refreshing || !isOnline}
              title={
                !isOnline
                  ? "Unavailable offline — showing cached data"
                  : "Force refresh from KLERP"
              }
              className="flex items-center gap-1.5 rounded-lg border border-hairline bg-surface-1 px-2.5 py-1.5 text-xs font-medium text-ink-primary hover:border-emerald/50 hover:bg-surface-2 disabled:opacity-50 transition-colors"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin text-emerald" : ""}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>

            {/* Studio Accent Picker */}
            <div className="relative" ref={accentMenuRef}>
              <button
                type="button"
                onClick={() => setAccentMenuOpen((o) => !o)}
                title="Studio Accent Palette"
                aria-label="Studio Accent Palette"
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-hairline bg-surface-1 text-ink-secondary hover:border-hairline-strong hover:text-ink-primary active:scale-95 transition-all"
              >
                <Palette className="h-3.5 w-3.5 text-emerald" />
              </button>
              {accentMenuOpen && (
                <div className="absolute right-0 mt-2 w-56 rounded-xl border border-hairline-strong bg-surface-1 p-2 shadow-2xl z-50 space-y-1">
                  <div className="px-2 py-1 font-mono text-[10px] uppercase tracking-wider text-ink-muted">
                    Studio Accent
                  </div>
                  {STUDIO_ACCENTS.map((pal) => {
                    const swatch = theme === "dark" ? pal.dark.hex : pal.light.hex;
                    const active = accentId === pal.id;
                    return (
                      <button
                        key={pal.id}
                        type="button"
                        onClick={() => {
                          onChangeAccent(pal.id);
                          setAccentMenuOpen(false);
                        }}
                        className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs transition-colors ${
                          active
                            ? "bg-surface-2 text-ink-primary font-semibold"
                            : "text-ink-secondary hover:bg-surface-2/60 hover:text-ink-primary"
                        }`}
                      >
                        <div className="flex items-center gap-2.5">
                          <span
                            className="h-3.5 w-3.5 rounded-full border border-white/20 shrink-0"
                            style={{ backgroundColor: swatch }}
                          />
                          <div>
                            <div className="leading-tight">{pal.name}</div>
                            <div className="text-[10px] text-ink-muted">{pal.subtitle}</div>
                          </div>
                        </div>
                        {active && (
                          <span className="font-mono text-[10px] text-emerald">ACTIVE</span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Privacy Blur Toggle (Shift + P) */}
            <button
              type="button"
              onClick={togglePrivacyBlur}
              title={
                privacyBlur
                  ? "Privacy Blur Active (Shift+P to reveal)"
                  : "Privacy / Shoulder-Surfing Blur (Shift+P)"
              }
              aria-label="Toggle Privacy Blur"
              className={`flex h-8 w-8 items-center justify-center rounded-lg border transition-all active:scale-95 ${
                privacyBlur
                  ? "border-brass/50 bg-brass/15 text-brass"
                  : "border-hairline bg-surface-1 text-ink-secondary hover:border-hairline-strong hover:text-ink-primary"
              }`}
            >
              {privacyBlur ? (
                <EyeOff className="h-3.5 w-3.5" />
              ) : (
                <Eye className="h-3.5 w-3.5" />
              )}
            </button>

            {/* Dark / Light Theme Switcher */}
            <button
              onClick={onToggleTheme}
              title={theme === "dark" ? "Switch to Swiss Archival Light" : "Switch to Carbon Moss Dark"}
              aria-label="Toggle theme"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-hairline bg-surface-1 text-ink-secondary hover:border-hairline-strong hover:text-ink-primary active:scale-95 transition-all"
            >
              {theme === "dark" ? (
                <Sun className="h-3.5 w-3.5 text-brass" />
              ) : (
                <Moon className="h-3.5 w-3.5 text-emerald" />
              )}
            </button>
          </div>
        </header>

        {/* Compact Centered Credit Strip (< 1280px / xl) so top bar never overlaps */}
        <div className="xl:hidden no-print flex items-center justify-center py-1.5 border-b border-hairline/60 bg-surface-1/40">
          <MadeBySunnyBadge />
        </div>

        {/* Offline Exam-Hall Mode Banner */}
        <OfflineBanner />

        {/* 2px Animated Indeterminate Progress Bar */}
        {refreshing && (
          <div className="h-0.5 w-full bg-surface-2 overflow-hidden sticky top-[60px] z-30">
            <div className="h-full bg-emerald animate-indeterminate rounded-full" />
          </div>
        )}

        {/* Main View Canvas */}
        <main className="flex-1 p-4 lg:p-6 xl:p-8 max-w-[1680px] w-full mx-auto">{children}</main>
      </div>
    </div>
  );
};
