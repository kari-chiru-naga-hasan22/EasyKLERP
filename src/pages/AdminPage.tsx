import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Eye,
  EyeOff,
  Lock,
  LogOut,
  Monitor,
  Moon,
  RefreshCw,
  Send,
  ShieldCheck,
  Smartphone,
  Sun,
  Users,
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { applyStudioAccent, getSavedStudioAccent, getSavedTheme, saveTheme } from "@/lib/themes";

type RangeDays = 7 | 14 | 30;
type ThemeMode = "dark" | "light";

interface AdminSessionResponse {
  authenticated: boolean;
  configured: boolean;
  expiresAt: number | null;
}

interface HealthSummary {
  ok: number;
  timeout: number;
  unavailable: number;
  err5xx: number;
  total: number;
  uptimePct: number;
  avgLatencyMs: number;
}

interface DailyPoint {
  date: string;
  label: string;
  visitors: number;
  pageviews: number;
  uniqueStudents: number;
  logins: number;
  apiOk: number;
  apiErrors: number;
  avgLatencyMs: number;
}

interface FeatureRow {
  view: string;
  count: number;
  sharePct: number;
}

interface RecentErrorEvent {
  ts: string;
  method: string;
  path: string;
  status: number;
  exc: string;
  where: string;
  msg: string;
}

interface ErrorRouteCount {
  path: string;
  count: number;
}

interface ActivePageCount {
  page: string;
  count: number;
}

interface RecentSessionItem {
  tag: string;
  mode: "student" | "demo" | "guest";
  current: string;
  trail: string[];
  secondsAgo: number;
  isLive: boolean;
  homeOnly: boolean;
}

interface PagePopularityRow {
  page: string;
  count: number;
  sharePct: number;
}

interface ExplorationDepth {
  studentVisitors: number;
  exploredBeyondHome: number;
  pct: number;
}

interface AdminStatsResponse {
  activeNow: number;
  today: {
    date: string;
    visitors: number;
    pageviews: number;
    uniqueStudents: number;
    logins: number;
    failedLogins: number;
    mobileViews: number;
    desktopViews: number;
  };
  thisMonth: {
    month: string;
    visitors: number;
    uniqueStudents: number;
  };
  allTime: {
    visitors: number;
    pageviews: number;
    uniqueStudents: number;
    logins: number;
    telegramSubscribers: number;
  };
  dailySeries: DailyPoint[];
  featureBreakdown: FeatureRow[];
  allTimeFeatures: FeatureRow[];
  upstreamHealth: {
    today: HealthSummary;
    range: HealthSummary;
  };
  recentErrors?: RecentErrorEvent[];
  errorRoutes?: ErrorRouteCount[];
  activePages?: ActivePageCount[];
  recentSessions?: RecentSessionItem[];
  pagePopularity?: PagePopularityRow[];
  explorationDepth?: ExplorationDepth;
  days: number;
  redisConnected: boolean;
  generatedAt: string;
}

const PAGE_LABELS: Record<string, string> = {
  login: "Login",
  demo: "Demo",
  home: "Home",
  attendance: "Attendance",
  timetable: "Timetable",
  cgpa: "CGPA",
  courses: "Courses",
  exams: "Exams",
  "hall-ticket": "Hall Ticket",
  fees: "Fees",
  library: "Library",
  counselling: "Counselling",
  profile: "Profile",
};

function fmtPageLabel(slug: string): string {
  return PAGE_LABELS[slug] || slug.charAt(0).toUpperCase() + slug.slice(1);
}

function fmtRelativeAgo(secondsAgo: number): string {
  const s = Math.max(0, Math.round(secondsAgo));
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  return `${Math.floor(m / 60)}h ago`;
}

function fmtNum(n: number | undefined | null): string {
  return Number(n || 0).toLocaleString("en-IN");
}

function fmtClock(iso: string | undefined): string {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleTimeString("en-IN", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  } catch {
    return "";
  }
}

export const AdminPage: React.FC = () => {
  const [theme, setTheme] = useState<ThemeMode>(getSavedTheme);
  const toggleTheme = () => {
    const next = theme === "dark" ? "light" : "dark";
    saveTheme(next);
    setTheme(next);
  };

  const [checking, setChecking] = useState(true);
  const [configured, setConfigured] = useState(true);
  const [authenticated, setAuthenticated] = useState(false);

  const [secretInput, setSecretInput] = useState("");
  const [showSecret, setShowSecret] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [lockoutSeconds, setLockoutSeconds] = useState<number>(0);

  const [days, setDays] = useState<RangeDays>(30);
  const [stats, setStats] = useState<AdminStatsResponse | null>(null);
  const [loadingStats, setLoadingStats] = useState(false);
  const [livePoll, setLivePoll] = useState(false);
  const [clearingErrors, setClearingErrors] = useState(false);
  const [statsError, setStatsError] = useState<string | null>(null);

  // Sync theme with EasyKLERP's localStorage key & studio accent
  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    document.documentElement.classList.toggle("dark", theme === "dark");
    applyStudioAccent(theme === "dark" ? "blue" : getSavedStudioAccent(), theme);
  }, [theme]);

  // Inject robots noindex,nofollow meta while mounted
  useEffect(() => {
    const prevTitle = document.title;
    document.title = "Admin · EasyKLERP";
    let meta = document.querySelector('meta[name="robots"]') as HTMLMetaElement | null;
    let created = false;
    const prevContent = meta?.getAttribute("content") ?? null;
    if (!meta) {
      meta = document.createElement("meta");
      meta.name = "robots";
      document.head.appendChild(meta);
      created = true;
    }
    meta.content = "noindex,nofollow";
    return () => {
      document.title = prevTitle;
      if (created && meta?.parentNode) {
        meta.parentNode.removeChild(meta);
      } else if (meta && prevContent !== null) {
        meta.content = prevContent;
      }
    };
  }, []);

  // Countdown timer for 429 rate-limit lockout
  useEffect(() => {
    if (lockoutSeconds <= 0) return;
    const id = window.setInterval(() => {
      setLockoutSeconds((s) => (s > 1 ? s - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, [lockoutSeconds]);

  const checkSession = useCallback(async () => {
    setChecking(true);
    try {
      const res = await fetch("/api/admin/session", {
        credentials: "include",
        cache: "no-store",
      });
      const data = (await res.json().catch(() => null)) as AdminSessionResponse | null;
      if (!data) {
        setAuthenticated(false);
        setConfigured(false);
        return;
      }
      setConfigured(Boolean(data.configured));
      setAuthenticated(Boolean(data.authenticated));
    } catch {
      setAuthError("Unable to reach admin API.");
      setAuthenticated(false);
    } finally {
      setChecking(false);
    }
  }, []);

  const fetchStats = useCallback(async (rangeDays: RangeDays) => {
    setLoadingStats(true);
    setStatsError(null);
    try {
      const res = await fetch(`/api/admin/stats?days=${rangeDays}`, {
        credentials: "include",
        cache: "no-store",
      });
      if (res.status === 401) {
        setAuthenticated(false);
        setStats(null);
        return;
      }
      if (res.status === 503) {
        setConfigured(false);
        setAuthenticated(false);
        return;
      }
      const data = await res.json().catch(() => null);
      if (!res.ok || !data) {
        setStatsError(data?.detail || `Failed to load analytics (${res.status}).`);
        return;
      }
      setStats(data as AdminStatsResponse);
    } catch {
      setStatsError("Network error while loading analytics.");
    } finally {
      setLoadingStats(false);
    }
  }, []);

  useEffect(() => {
    void checkSession();
  }, [checkSession]);

  useEffect(() => {
    if (authenticated) {
      void fetchStats(days);
    }
  }, [authenticated, days, fetchStats]);

  // Opt-in Live (30s) polling — pauses automatically while tab is hidden
  useEffect(() => {
    if (!authenticated || !livePoll) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void fetchStats(days);
      }
    }, 30_000);
    return () => window.clearInterval(id);
  }, [authenticated, livePoll, days, fetchStats]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!secretInput.trim() || lockoutSeconds > 0) return;
    setSubmitting(true);
    setAuthError(null);
    try {
      const res = await fetch("/api/admin/login", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ secret: secretInput }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 503) {
        setConfigured(false);
        setAuthError(data?.detail || "Admin dashboard is not configured.");
        return;
      }
      if (res.status === 429) {
        const retryAfter = Number(data?.retryAfter || res.headers.get("Retry-After") || 60);
        setLockoutSeconds(Math.max(1, Math.ceil(retryAfter)));
        setAuthError(data?.detail || "Too many failed attempts. Please wait.");
        return;
      }
      if (!res.ok) {
        setAuthError(data?.detail || "Invalid admin secret.");
        return;
      }
      setSecretInput("");
      setLockoutSeconds(0);
      setAuthenticated(true);
    } catch {
      setAuthError("Could not reach admin authentication endpoint.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleClearErrors = async () => {
    if (clearingErrors || !stats?.recentErrors?.length) return;
    setClearingErrors(true);
    try {
      const res = await fetch("/api/admin/errors", {
        method: "DELETE",
        credentials: "include",
      });
      if (res.ok) {
        setStats((prev) => (prev ? { ...prev, recentErrors: [] } : prev));
      }
    } catch {
      // Fail open silently
    } finally {
      setClearingErrors(false);
    }
  };

  const handleLogout = async () => {
    try {
      await fetch("/api/admin/logout", {
        method: "POST",
        credentials: "include",
      });
    } catch {
      // Ignore logout network error
    }
    setAuthenticated(false);
    setStats(null);
    setSecretInput("");
  };

  const deviceSplit = useMemo(() => {
    const mobile = stats?.today.mobileViews || 0;
    const desktop = stats?.today.desktopViews || 0;
    const total = mobile + desktop;
    return {
      mobile,
      desktop,
      total,
      mobilePct: total > 0 ? Math.round((mobile / total) * 100) : 0,
      desktopPct: total > 0 ? Math.round((desktop / total) * 100) : 0,
    };
  }, [stats]);

  const maxFeatureCount = useMemo(() => {
    const list = stats?.featureBreakdown || [];
    return list.length > 0 ? Math.max(...list.map((r) => r.count), 1) : 1;
  }, [stats]);

  if (checking) {
    return (
      <div className="min-h-screen bg-canvas text-ink-secondary flex items-center justify-center px-4">
        <div className="flex items-center gap-2.5 tabular-nums text-xs">
          <RefreshCw className="h-4 w-4 animate-spin text-accent" />
          <span>Verifying session…</span>
        </div>
      </div>
    );
  }

  // Gate Screen (Unauthenticated or Unconfigured)
  if (!authenticated) {
    return (
      <div className="min-h-screen bg-canvas text-ink-primary flex flex-col items-center justify-center px-4 py-10">
        <div className="absolute top-4 right-4">
          <button
            type="button"
            onClick={toggleTheme}
            aria-label="Toggle theme"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-hairline bg-surface-1 text-ink-secondary hover:text-ink-primary hover:border-hairline-strong transition-colors"
          >
            {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>

        <div className="w-full max-w-sm panel p-6 sm:p-7 shadow-sm space-y-5">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-hairline bg-surface-2 text-accent">
              <Lock className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-ink-primary">
                EasyKLERP Admin
              </h1>
              <p className="text-xs tabular-nums text-ink-muted">
                Restricted telemetry console
              </p>
            </div>
          </div>

          {!configured ? (
            <div className="rounded-xl border border-status-warn/30 bg-status-warn/10 p-4 text-xs text-ink-primary space-y-1.5">
              <div className="flex items-center gap-2 tabular-nums font-semibold text-status-warn">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>Not Configured</span>
              </div>
              <p className="text-ink-secondary leading-relaxed">
                Set <code className="tabular-nums text-xs text-ink-primary">ADMIN_SECRET</code> (12+
                characters) in your backend environment variables to unlock this dashboard.
              </p>
            </div>
          ) : (
            <form onSubmit={handleLogin} className="space-y-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="admin-secret-input"
                  className="block text-xs tabular-nums text-ink-secondary"
                >
                  Admin Secret
                </label>
                <div className="relative">
                  <input
                    id="admin-secret-input"
                    type={showSecret ? "text" : "password"}
                    value={secretInput}
                    onChange={(e) => setSecretInput(e.target.value)}
                    placeholder="Enter server secret"
                    autoComplete="current-password"
                    disabled={submitting || lockoutSeconds > 0}
                    className="w-full rounded-xl border border-hairline bg-surface-2 px-3.5 py-2.5 pr-10 text-sm tabular-nums text-ink-primary placeholder:text-ink-muted focus:border-accent focus:outline-none disabled:opacity-60"
                  />
                  <button
                    type="button"
                    onClick={() => setShowSecret((v) => !v)}
                    aria-label={showSecret ? "Hide secret" : "Show secret"}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-ink-muted hover:text-ink-primary p-1"
                  >
                    {showSecret ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              {(authError || lockoutSeconds > 0) && (
                <div
                  className={`rounded-lg border px-3 py-2 text-xs tabular-nums ${
                    lockoutSeconds > 0
                      ? "border-status-warn/30 bg-status-warn/10 text-status-warn"
                      : "border-status-danger/30 bg-status-danger/10 text-status-danger"
                  }`}
                >
                  {lockoutSeconds > 0
                    ? `Rate-limited. Retry in ${lockoutSeconds}s.`
                    : authError}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting || !secretInput.trim() || lockoutSeconds > 0}
                className="w-full inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-xs tabular-nums font-bold text-accent-fg hover:opacity-95 transition-opacity disabled:opacity-50"
              >
                {submitting ? (
                  <>
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                    <span>Verifying…</span>
                  </>
                ) : (
                  <>
                    <ShieldCheck className="h-4 w-4" />
                    <span>Unlock Dashboard</span>
                  </>
                )}
              </button>
            </form>
          )}
        </div>
      </div>
    );
  }

  const rangeHealth = stats?.upstreamHealth.range;
  const todayHealth = stats?.upstreamHealth.today;

  return (
    <div className="min-h-screen bg-canvas text-ink-primary">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 py-5 sm:py-7 space-y-6">
        {/* Header */}
        <header className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between border-b border-hairline pb-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-xl sm:text-2xl font-bold text-ink-primary">
                EasyKLERP Admin
              </h1>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-accent/30 bg-accent/10 px-2.5 py-0.5 text-xs tabular-nums font-semibold text-accent">
                <span className="h-1.5 w-1.5 rounded-full bg-accent animate-pulse" />
                {fmtNum(stats?.activeNow)} active now
              </span>
              {stats && !stats.redisConnected && (
                <span className="inline-flex items-center gap-1 rounded-full border border-status-warn/30 bg-status-warn/10 px-2.5 py-0.5 text-xs tabular-nums text-status-warn">
                  <AlertTriangle className="h-3 w-3" />
                  Redis offline
                </span>
              )}
            </div>
            <p className="text-xs tabular-nums text-ink-muted">
              IST telemetry (zero PII)
              {stats?.generatedAt ? ` · Updated ${fmtClock(stats.generatedAt)}` : ""}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Range Tabs */}
            <div className="inline-flex rounded-lg border border-hairline bg-surface-1 p-0.5">
              {([7, 14, 30] as RangeDays[]).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDays(d)}
                  className={`rounded-md px-2.5 py-1.5 text-xs tabular-nums font-semibold transition-colors ${
                    days === d
                      ? "bg-surface-2 text-ink-primary border border-hairline-strong"
                      : "text-ink-muted hover:text-ink-primary border border-transparent"
                  }`}
                >
                  {d}D
                </button>
              ))}
            </div>

            <button
              type="button"
              aria-pressed={livePoll}
              onClick={() => setLivePoll((v) => !v)}
              className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium tabular-nums transition-colors ${
                livePoll
                  ? "border-accent/50 bg-accent/15 text-accent"
                  : "border-hairline bg-surface-1 text-ink-secondary hover:border-hairline-strong hover:text-ink-primary"
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  livePoll ? "bg-accent animate-pulse" : "bg-ink-muted"
                }`}
              />
              <span>Live (30s)</span>
            </button>

            <button
              type="button"
              onClick={() => void fetchStats(days)}
              disabled={loadingStats}
              aria-label="Refresh analytics"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-hairline bg-surface-1 px-2.5 text-xs tabular-nums text-ink-secondary hover:text-ink-primary hover:border-hairline-strong transition-colors disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingStats ? "animate-spin" : ""}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle theme"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-hairline bg-surface-1 text-ink-secondary hover:text-ink-primary hover:border-hairline-strong transition-colors"
            >
              {theme === "dark" ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
            </button>

            <button
              type="button"
              onClick={() => void handleLogout()}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-hairline bg-surface-1 px-2.5 text-xs tabular-nums text-ink-secondary hover:text-status-danger hover:border-status-danger/40 transition-colors"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </header>

        {statsError && (
          <div className="rounded-xl border border-status-danger/30 bg-status-danger/10 px-4 py-3 text-xs tabular-nums text-status-danger flex items-center justify-between gap-3">
            <span>{statsError}</span>
            <button
              type="button"
              aria-pressed={livePoll}
              onClick={() => setLivePoll((v) => !v)}
              className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium tabular-nums transition-colors ${
                livePoll
                  ? "border-accent/50 bg-accent/15 text-accent"
                  : "border-hairline bg-surface-1 text-ink-secondary hover:border-hairline-strong hover:text-ink-primary"
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  livePoll ? "bg-accent animate-pulse" : "bg-ink-muted"
                }`}
              />
              <span>Live (30s)</span>
            </button>

            <button
              type="button"
              onClick={() => void fetchStats(days)}
              className="underline hover:opacity-80 shrink-0"
            >
              Retry
            </button>
          </div>
        )}

        {/* 6-Card KPI Grid */}
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          <div className="panel p-4 space-y-1.5">
            <div className="flex items-center justify-between text-xs tabular-nums text-ink-muted ">
              <span>Live Active (15m)</span>
              <Activity className="h-3.5 w-3.5 text-accent" />
            </div>
            <div className="text-2xl font-bold tabular-nums text-ink-primary">
              {fmtNum(stats?.activeNow)}
            </div>
            <p className="text-xs tabular-nums text-ink-secondary">
              Anonymous visitors active now
            </p>
          </div>

          <div className="panel p-4 space-y-1.5">
            <div className="flex items-center justify-between text-xs tabular-nums text-ink-muted ">
              <span>Today&apos;s Visitors</span>
              <Users className="h-3.5 w-3.5 text-ink-secondary" />
            </div>
            <div className="text-2xl font-bold tabular-nums text-ink-primary">
              {fmtNum(stats?.today.visitors)}
            </div>
            <p className="text-xs tabular-nums text-ink-secondary">
              {fmtNum(stats?.today.pageviews)} pageviews · {stats?.today.date || "IST"}
            </p>
          </div>

          <div className="panel p-4 space-y-1.5">
            <div className="flex items-center justify-between text-xs tabular-nums text-ink-muted ">
              <span>Today&apos;s Logins</span>
              <ShieldCheck className="h-3.5 w-3.5 text-accent" />
            </div>
            <div className="text-2xl font-bold tabular-nums text-ink-primary">
              {fmtNum(stats?.today.uniqueStudents)}
              <span className="ml-1.5 text-xs tabular-nums font-normal text-ink-muted">
                unique
              </span>
            </div>
            <p className="text-xs tabular-nums text-ink-secondary">
              {fmtNum(stats?.today.logins)} total · {fmtNum(stats?.today.failedLogins)} failed
            </p>
          </div>

          <div className="panel p-4 space-y-1.5">
            <div className="flex items-center justify-between text-xs tabular-nums text-ink-muted ">
              <span>All-Time Unique</span>
              <Users className="h-3.5 w-3.5 text-status-warn" />
            </div>
            <div className="text-2xl font-bold tabular-nums text-ink-primary">
              {fmtNum(stats?.allTime.visitors)}
              <span className="ml-1.5 text-xs tabular-nums font-normal text-ink-muted">
                visitors
              </span>
            </div>
            <p className="text-xs tabular-nums text-ink-secondary">
              {fmtNum(stats?.allTime.uniqueStudents)} students · {fmtNum(stats?.thisMonth.uniqueStudents)} this mo · {fmtNum(stats?.allTime.pageviews)} PV
            </p>
          </div>

          <div className="panel p-4 space-y-1.5">
            <div className="flex items-center justify-between text-xs tabular-nums text-ink-muted ">
              <span>Telegram Alerts</span>
              <Send className="h-3.5 w-3.5 text-ink-secondary" />
            </div>
            <div className="text-2xl font-bold tabular-nums text-ink-primary">
              {fmtNum(stats?.allTime.telegramSubscribers)}
            </div>
            <p className="text-xs tabular-nums text-ink-secondary">
              Active bot subscribers
            </p>
          </div>

          <div className="panel p-4 space-y-1.5">
            <div className="flex items-center justify-between text-xs tabular-nums text-ink-muted ">
              <span>KLERP Uptime ({days}D)</span>
              <Activity className="h-3.5 w-3.5 text-accent" />
            </div>
            <div className="text-2xl font-bold tabular-nums text-ink-primary">
              {rangeHealth ? `${rangeHealth.uptimePct.toFixed(1)}%` : "—"}
            </div>
            <p className="text-xs tabular-nums text-ink-secondary">
              {rangeHealth ? `${fmtNum(rangeHealth.avgLatencyMs)} ms avg` : "No requests yet"} ·{" "}
              {fmtNum(rangeHealth?.total)} reqs
            </p>
          </div>
        </section>

        {/* Live Activity, Journeys & Page Popularity */}
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Card 1: Live Activity & Latest Journeys */}
          <div className="panel p-4 sm:p-5 space-y-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-ink-primary">
                  Active right now · last 10m
                </h2>
                <span className="text-xs tabular-nums text-ink-muted">
                  {(stats?.activePages || []).reduce((acc, p) => acc + p.count, 0)} active
                </span>
              </div>
              {(stats?.activePages?.length ?? 0) === 0 ? (
                <p className="text-xs text-ink-muted">
                  No active sessions in the last 10 minutes
                </p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {stats!.activePages!.map((row) => (
                    <span
                      key={row.page}
                      className="inline-flex items-center gap-1.5 rounded-full border border-accent/30 bg-accent/10 px-2.5 py-0.5 text-xs font-medium tabular-nums text-accent"
                    >
                      <span>{fmtPageLabel(row.page)}</span>
                      <span className="opacity-75">· {fmtNum(row.count)}</span>
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-2 border-t border-hairline pt-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-secondary">
                  Latest journeys · last 30m
                </h3>
                <span className="text-xs tabular-nums text-ink-muted">
                  {stats?.recentSessions?.length ?? 0} sessions
                </span>
              </div>

              {(stats?.recentSessions?.length ?? 0) === 0 ? (
                <p className="rounded-lg border border-hairline bg-surface-2/40 px-3 py-5 text-center text-xs text-ink-muted">
                  No recent visitor journeys yet.
                </p>
              ) : (
                <ul className="max-h-72 divide-y divide-hairline overflow-y-auto rounded-lg border border-hairline bg-surface-2/30">
                  {stats!.recentSessions!.map((sess) => {
                    const roleLabel =
                      sess.mode === "student"
                        ? `Student #${sess.tag}`
                        : sess.mode === "demo"
                          ? `Demo #${sess.tag}`
                          : `Guest #${sess.tag}`;
                    const roleBadgeClass =
                      sess.mode === "student"
                        ? "border-accent/35 bg-accent/10 text-accent"
                        : sess.mode === "demo"
                          ? "border-hairline-strong bg-surface-2 text-ink-primary"
                          : "border-hairline bg-surface-2/60 text-ink-muted";
                    return (
                      <li key={sess.tag} className="space-y-1.5 px-3 py-2.5 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span
                              className={`h-2 w-2 shrink-0 rounded-full ${
                                sess.isLive ? "bg-accent" : "bg-ink-muted/60"
                              }`}
                            />
                            <span
                              className={`rounded-full border px-2 py-0.5 font-mono text-[11px] font-medium ${roleBadgeClass}`}
                            >
                              {roleLabel}
                            </span>
                            {sess.homeOnly && (
                              <span className="rounded border border-hairline bg-surface-2 px-1.5 py-0.5 text-[10px] text-ink-muted">
                                Home only
                              </span>
                            )}
                          </div>
                          <span className="font-mono text-[11px] tabular-nums text-ink-muted">
                            {fmtRelativeAgo(sess.secondsAgo)}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1 pl-4 text-[11px]">
                          {sess.trail.map((slug, idx) => {
                            const isCurrent = idx === sess.trail.length - 1;
                            return (
                              <React.Fragment key={`${slug}-${idx}`}>
                                {idx > 0 && <span className="text-ink-muted">→</span>}
                                <span
                                  className={
                                    isCurrent
                                      ? "rounded bg-accent/15 px-1.5 py-0.5 font-semibold text-accent"
                                      : "text-ink-secondary"
                                  }
                                >
                                  {fmtPageLabel(slug)}
                                </span>
                              </React.Fragment>
                            );
                          })}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>

          {/* Card 2: Page Popularity & Post-Login Depth */}
          <div className="panel p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-ink-primary">
                  Page Popularity ({days}D)
                </h2>
                <p className="text-xs text-ink-muted">
                  Allowlisted route visits &amp; post-login exploration
                </p>
              </div>
              <div className="rounded-lg border border-accent/30 bg-accent/10 px-2.5 py-1 text-right tabular-nums">
                <div className="text-xs font-bold text-accent">
                  {(stats?.explorationDepth?.pct ?? 0).toFixed(1)}% explored beyond Home
                </div>
                <div className="text-[10px] text-ink-secondary">
                  {fmtNum(stats?.explorationDepth?.exploredBeyondHome)} /{" "}
                  {fmtNum(stats?.explorationDepth?.studentVisitors)} logged-in visitors
                </div>
              </div>
            </div>

            {(stats?.pagePopularity?.length ?? 0) === 0 ? (
              <p className="py-6 text-center text-xs text-ink-muted">
                No page popularity data recorded for this window yet.
              </p>
            ) : (
              <div className="space-y-2.5">
                {stats!.pagePopularity!.map((row) => {
                  const maxCount = Math.max(
                    ...(stats!.pagePopularity || []).map((r) => r.count),
                    1
                  );
                  const widthPct = Math.max(4, Math.round((row.count / maxCount) * 100));
                  return (
                    <div key={row.page} className="space-y-1">
                      <div className="flex items-center justify-between text-xs tabular-nums">
                        <span className="font-medium text-ink-primary">
                          {fmtPageLabel(row.page)}
                        </span>
                        <span className="text-ink-secondary">
                          {fmtNum(row.count)} ({row.sharePct.toFixed(1)}%)
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-surface-2">
                        <div
                          className="h-full rounded-full bg-accent transition-all"
                          style={{ width: `${widthPct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* Daily Trend Chart */}
        <section className="panel p-4 sm:p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-ink-primary">
                Daily Traffic &amp; Student Activity ({days}D IST)
              </h2>
              <p className="text-xs tabular-nums text-ink-muted">
                HyperLogLog unique visitors, unique student logins, and total pageviews
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs tabular-nums text-ink-secondary">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-accent" />
                Visitors
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-status-warn" />
                Students
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-ink-muted" />
                Pageviews
              </span>
            </div>
          </div>

          <div className="h-64 sm:h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={stats?.dailySeries || []}
                margin={{ top: 8, right: 12, left: -16, bottom: 0 }}
              >
                <defs>
                  <linearGradient id="adminVisitorsFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="rgb(var(--accent-primary))" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="rgb(var(--accent-primary))" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="adminStudentsFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="rgb(var(--status-warn))" stopOpacity={0.24} />
                    <stop offset="95%" stopColor="rgb(var(--status-warn))" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid
                  stroke="var(--border-hairline)"
                  strokeDasharray="3 3"
                  vertical={false}
                />
                <XAxis
                  dataKey="label"
                  tick={{ fill: "rgb(var(--text-muted))", fontSize: 10, fontFamily: "Inter Tight" }}
                  axisLine={false}
                  tickLine={false}
                  minTickGap={18}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fill: "rgb(var(--text-muted))", fontSize: 10, fontFamily: "Inter Tight" }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "rgb(var(--bg-surface-2))",
                    borderColor: "var(--border-strong)",
                    borderRadius: "10px",
                    fontSize: "11px",
                    fontFamily: "Inter Tight, sans-serif",
                    color: "rgb(var(--text-primary))",
                  }}
                  labelStyle={{ color: "rgb(var(--text-secondary))", marginBottom: 4 }}
                />
                <Area
                  type="monotone"
                  dataKey="pageviews"
                  name="Pageviews"
                  stroke="rgb(var(--text-muted))"
                  strokeWidth={1.5}
                  fill="transparent"
                  strokeDasharray="4 3"
                />
                <Area
                  type="monotone"
                  dataKey="visitors"
                  name="Unique Visitors"
                  stroke="rgb(var(--accent-primary))"
                  strokeWidth={2}
                  fill="url(#adminVisitorsFill)"
                />
                <Area
                  type="monotone"
                  dataKey="uniqueStudents"
                  name="Unique Students"
                  stroke="rgb(var(--status-warn))"
                  strokeWidth={2}
                  fill="url(#adminStudentsFill)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* Bottom Grid: Feature Usage + Device Split + Upstream Health */}
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Feature Usage */}
          <div className="panel p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-ink-primary">
                Feature Usage ({days}D)
              </h2>
              <span className="text-xs tabular-nums text-ink-muted">
                Ranked by views
              </span>
            </div>

            {(stats?.featureBreakdown || []).length === 0 ? (
              <p className="text-xs tabular-nums text-ink-muted py-6 text-center">
                No view data recorded for this window yet.
              </p>
            ) : (
              <div className="space-y-2.5">
                {stats!.featureBreakdown.map((row) => {
                  const pctWidth = Math.max(4, Math.round((row.count / maxFeatureCount) * 100));
                  return (
                    <div key={row.view} className="space-y-1">
                      <div className="flex items-center justify-between text-xs tabular-nums">
                        <span className="capitalize text-ink-primary">{row.view}</span>
                        <span className="text-ink-secondary tabular-nums">
                          {fmtNum(row.count)} ({row.sharePct.toFixed(1)}%)
                        </span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-surface-2 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-accent transition-all"
                          style={{ width: `${pctWidth}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Right Column: Device Split + KLERP Upstream Health */}
          <div className="space-y-4">
            {/* Device Split */}
            <div className="panel p-4 sm:p-5 space-y-3.5">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-ink-primary">
                  Device Split (Today)
                </h2>
                <span className="text-xs tabular-nums text-ink-muted">
                  {fmtNum(deviceSplit.total)} views
                </span>
              </div>

              <div className="h-3 w-full rounded-full bg-surface-2 overflow-hidden flex">
                {deviceSplit.total > 0 ? (
                  <>
                    <div
                      className="h-full bg-accent transition-all"
                      style={{ width: `${deviceSplit.mobilePct}%` }}
                    />
                    <div
                      className="h-full bg-status-warn transition-all"
                      style={{ width: `${deviceSplit.desktopPct}%` }}
                    />
                  </>
                ) : null}
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs tabular-nums">
                <div className="flex items-center gap-2 rounded-lg border border-hairline bg-surface-2 px-3 py-2">
                  <Smartphone className="h-3.5 w-3.5 text-accent shrink-0" />
                  <div className="min-w-0">
                    <div className="text-ink-primary font-semibold tabular-nums">
                      {deviceSplit.mobilePct}% Mobile
                    </div>
                    <div className="text-xs text-ink-muted tabular-nums">
                      {fmtNum(deviceSplit.mobile)} views
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 rounded-lg border border-hairline bg-surface-2 px-3 py-2">
                  <Monitor className="h-3.5 w-3.5 text-status-warn shrink-0" />
                  <div className="min-w-0">
                    <div className="text-ink-primary font-semibold tabular-nums">
                      {deviceSplit.desktopPct}% Desktop
                    </div>
                    <div className="text-xs text-ink-muted tabular-nums">
                      {fmtNum(deviceSplit.desktop)} views
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* KLERP Upstream Health */}
            <div className="panel p-4 sm:p-5 space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-ink-primary">
                  KLERP Upstream Health
                </h2>
                <span className="text-xs tabular-nums text-ink-muted">
                  Today: {todayHealth ? `${todayHealth.uptimePct.toFixed(1)}%` : "—"} ·{" "}
                  {todayHealth ? `${fmtNum(todayHealth.avgLatencyMs)} ms` : "0 ms"}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs tabular-nums">
                <div className="rounded-lg border border-hairline bg-surface-2 p-2.5">
                  <div className="text-xs text-ink-muted ">OK</div>
                  <div className="text-sm font-bold text-accent tabular-nums">
                    {fmtNum(rangeHealth?.ok)}
                  </div>
                </div>
                <div className="rounded-lg border border-hairline bg-surface-2 p-2.5">
                  <div className="text-xs text-ink-muted ">Timeout 504</div>
                  <div className="text-sm font-bold text-status-warn tabular-nums">
                    {fmtNum(rangeHealth?.timeout)}
                  </div>
                </div>
                <div className="rounded-lg border border-hairline bg-surface-2 p-2.5">
                  <div className="text-xs text-ink-muted ">Down 503</div>
                  <div className="text-sm font-bold text-status-danger tabular-nums">
                    {fmtNum(rangeHealth?.unavailable)}
                  </div>
                </div>
                <div className="rounded-lg border border-hairline bg-surface-2 p-2.5">
                  <div className="text-xs text-ink-muted ">Err 5xx</div>
                  <div className="text-sm font-bold text-status-danger tabular-nums">
                    {fmtNum(rangeHealth?.err5xx)}
                  </div>
                </div>
              </div>

              <p className="text-xs tabular-nums text-ink-muted">
                Range ({days}D): {fmtNum(rangeHealth?.total)} core ERP requests · Avg latency{" "}
                {fmtNum(rangeHealth?.avgLatencyMs)} ms
              </p>
            </div>
          </div>
        </section>

        {/* 5xx Diagnostics */}
        <section className="panel p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-ink-primary">
                5xx Diagnostics (14D log)
              </h2>
              <p className="text-xs text-ink-muted">
                Zero-PII route crashes &amp; page errors (excludes 503/504 outages)
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleClearErrors()}
              disabled={clearingErrors || (stats?.recentErrors?.length ?? 0) === 0}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-hairline bg-surface-2 px-3 text-xs font-medium text-ink-secondary hover:border-status-danger/40 hover:text-status-danger transition-colors disabled:opacity-40"
            >
              {clearingErrors ? "Clearing…" : "Clear log"}
            </button>
          </div>

          {(stats?.errorRoutes?.length ?? 0) > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {stats!.errorRoutes!.map((r) => (
                <span
                  key={r.path}
                  className="inline-flex items-center gap-1.5 rounded-full border border-status-danger/30 bg-status-danger/10 px-2.5 py-0.5 font-mono text-[11px] tabular-nums text-status-danger"
                >
                  <span>{r.path}</span>
                  <span className="opacity-75">· {fmtNum(r.count)}</span>
                </span>
              ))}
            </div>
          )}

          {(stats?.recentErrors?.length ?? 0) === 0 ? (
            <p className="rounded-lg border border-hairline bg-surface-2/40 px-4 py-6 text-center font-mono text-xs text-ink-muted">
              No 5xx errors recorded — all core ERP routes clean.
            </p>
          ) : (
            <ul className="divide-y divide-hairline overflow-hidden rounded-lg border border-hairline bg-surface-2/30">
              {stats!.recentErrors!.map((err, idx) => (
                <li key={`${err.ts}-${idx}`} className="space-y-1 px-3 py-2.5 font-mono text-[11px]">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded border border-status-danger/40 bg-status-danger/15 px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-status-danger">
                      {err.status}
                    </span>
                    <span className="font-semibold text-ink-primary">
                      {err.method} {err.path}
                    </span>
                    <span className="text-ink-muted tabular-nums">
                      {err.ts.replace("T", " ").slice(0, 19)}
                    </span>
                  </div>
                  <div className="text-ink-secondary">
                    <span className="font-semibold text-ink-primary">{err.exc}</span>
                    {err.where ? ` · ${err.where}` : ""}
                  </div>
                  {err.msg && (
                    <div className="break-words text-ink-muted">{err.msg}</div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Footer Note */}
        <footer className="border-t border-hairline pt-4 text-xs tabular-nums text-ink-muted text-center sm:text-left">
          Vercel Web Analytics (country, referrer, and edge views) is active in your Vercel
          dashboard alongside this anonymized Upstash Redis telemetry.
        </footer>
      </div>
    </div>
  );
};
