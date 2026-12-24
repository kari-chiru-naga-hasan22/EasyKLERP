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
import { applyStudioAccent, getSavedStudioAccent } from "@/lib/themes";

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
  days: number;
  redisConnected: boolean;
  generatedAt: string;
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
  const [theme, setTheme] = useState<ThemeMode>(() => {
    try {
      return localStorage.getItem("easyklerp_theme") === "light" ? "light" : "dark";
    } catch {
      return "dark";
    }
  });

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
  const [statsError, setStatsError] = useState<string | null>(null);

  // Sync theme with EasyKLERP's localStorage key & studio accent
  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    document.documentElement.classList.toggle("dark", theme === "dark");
    applyStudioAccent(getSavedStudioAccent(), theme);
    try {
      localStorage.setItem("easyklerp_theme", theme);
    } catch {
      // Ignore storage errors
    }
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
        <div className="flex items-center gap-2.5 font-mono text-xs">
          <RefreshCw className="h-4 w-4 animate-spin text-emerald" />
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
            onClick={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}
            aria-label="Toggle theme"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-hairline bg-surface-1 text-ink-secondary hover:text-ink-primary hover:border-hairline-strong transition-colors"
          >
            {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>

        <div className="w-full max-w-sm rounded-2xl border border-hairline bg-surface-1 p-6 sm:p-7 shadow-sm space-y-5">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-hairline bg-surface-2 text-emerald">
              <Lock className="h-5 w-5" />
            </div>
            <div>
              <h1 className="font-display text-lg font-bold tracking-tight text-ink-primary">
                EasyKLERP Admin
              </h1>
              <p className="text-[11px] font-mono text-ink-muted">
                Restricted telemetry console
              </p>
            </div>
          </div>

          {!configured ? (
            <div className="rounded-xl border border-brass/30 bg-brass/10 p-4 text-xs text-ink-primary space-y-1.5">
              <div className="flex items-center gap-2 font-mono font-semibold text-brass">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>Not Configured</span>
              </div>
              <p className="text-ink-secondary leading-relaxed">
                Set <code className="font-mono text-[11px] text-ink-primary">ADMIN_SECRET</code> (12+
                characters) in your backend environment variables to unlock this dashboard.
              </p>
            </div>
          ) : (
            <form onSubmit={handleLogin} className="space-y-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="admin-secret-input"
                  className="block text-[11px] font-mono uppercase tracking-wider text-ink-secondary"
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
                    className="w-full rounded-xl border border-hairline bg-surface-2 px-3.5 py-2.5 pr-10 text-sm font-mono text-ink-primary placeholder:text-ink-muted focus:border-emerald focus:outline-none disabled:opacity-60"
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
                  className={`rounded-lg border px-3 py-2 text-xs font-mono ${
                    lockoutSeconds > 0
                      ? "border-brass/30 bg-brass/10 text-brass"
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
                className="w-full inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl bg-emerald px-4 py-2.5 text-xs font-mono font-bold text-[var(--accent-fg)] hover:opacity-95 transition-opacity disabled:opacity-50"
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
              <h1 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-ink-primary">
                EasyKLERP Admin
              </h1>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald/30 bg-emerald/10 px-2.5 py-0.5 text-[11px] font-mono font-semibold text-emerald tabular-nums">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald animate-pulse" />
                {fmtNum(stats?.activeNow)} active now
              </span>
              {stats && !stats.redisConnected && (
                <span className="inline-flex items-center gap-1 rounded-full border border-brass/30 bg-brass/10 px-2.5 py-0.5 text-[11px] font-mono text-brass">
                  <AlertTriangle className="h-3 w-3" />
                  Redis offline
                </span>
              )}
            </div>
            <p className="text-[11px] font-mono text-ink-muted">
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
                  className={`rounded-md px-2.5 py-1.5 text-[11px] font-mono font-semibold transition-colors ${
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
              onClick={() => void fetchStats(days)}
              disabled={loadingStats}
              aria-label="Refresh analytics"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-hairline bg-surface-1 px-2.5 text-[11px] font-mono text-ink-secondary hover:text-ink-primary hover:border-hairline-strong transition-colors disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingStats ? "animate-spin" : ""}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>

            <button
              type="button"
              onClick={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}
              aria-label="Toggle theme"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-hairline bg-surface-1 text-ink-secondary hover:text-ink-primary hover:border-hairline-strong transition-colors"
            >
              {theme === "dark" ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
            </button>

            <button
              type="button"
              onClick={() => void handleLogout()}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-hairline bg-surface-1 px-2.5 text-[11px] font-mono text-ink-secondary hover:text-status-danger hover:border-status-danger/40 transition-colors"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </header>

        {statsError && (
          <div className="rounded-xl border border-status-danger/30 bg-status-danger/10 px-4 py-3 text-xs font-mono text-status-danger flex items-center justify-between gap-3">
            <span>{statsError}</span>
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
          <div className="rounded-xl border border-hairline bg-surface-1 p-4 space-y-1.5">
            <div className="flex items-center justify-between text-[11px] font-mono text-ink-muted uppercase tracking-wider">
              <span>Live Active (15m)</span>
              <Activity className="h-3.5 w-3.5 text-emerald" />
            </div>
            <div className="font-display text-2xl font-bold tabular-nums text-ink-primary">
              {fmtNum(stats?.activeNow)}
            </div>
            <p className="text-[11px] font-mono text-ink-secondary">
              Anonymous visitors active now
            </p>
          </div>

          <div className="rounded-xl border border-hairline bg-surface-1 p-4 space-y-1.5">
            <div className="flex items-center justify-between text-[11px] font-mono text-ink-muted uppercase tracking-wider">
              <span>Today&apos;s Visitors</span>
              <Users className="h-3.5 w-3.5 text-ink-secondary" />
            </div>
            <div className="font-display text-2xl font-bold tabular-nums text-ink-primary">
              {fmtNum(stats?.today.visitors)}
            </div>
            <p className="text-[11px] font-mono text-ink-secondary tabular-nums">
              {fmtNum(stats?.today.pageviews)} pageviews · {stats?.today.date || "IST"}
            </p>
          </div>

          <div className="rounded-xl border border-hairline bg-surface-1 p-4 space-y-1.5">
            <div className="flex items-center justify-between text-[11px] font-mono text-ink-muted uppercase tracking-wider">
              <span>Today&apos;s Logins</span>
              <ShieldCheck className="h-3.5 w-3.5 text-emerald" />
            </div>
            <div className="font-display text-2xl font-bold tabular-nums text-ink-primary">
              {fmtNum(stats?.today.uniqueStudents)}
              <span className="ml-1.5 text-xs font-mono font-normal text-ink-muted">
                unique
              </span>
            </div>
            <p className="text-[11px] font-mono text-ink-secondary tabular-nums">
              {fmtNum(stats?.today.logins)} total · {fmtNum(stats?.today.failedLogins)} failed
            </p>
          </div>

          <div className="rounded-xl border border-hairline bg-surface-1 p-4 space-y-1.5">
            <div className="flex items-center justify-between text-[11px] font-mono text-ink-muted uppercase tracking-wider">
              <span>All-Time Unique</span>
              <Users className="h-3.5 w-3.5 text-brass" />
            </div>
            <div className="font-display text-2xl font-bold tabular-nums text-ink-primary">
              {fmtNum(stats?.allTime.visitors)}
              <span className="ml-1.5 text-xs font-mono font-normal text-ink-muted">
                visitors
              </span>
            </div>
            <p className="text-[11px] font-mono text-ink-secondary tabular-nums">
              {fmtNum(stats?.allTime.uniqueStudents)} students · {fmtNum(stats?.allTime.pageviews)} PV
            </p>
          </div>

          <div className="rounded-xl border border-hairline bg-surface-1 p-4 space-y-1.5">
            <div className="flex items-center justify-between text-[11px] font-mono text-ink-muted uppercase tracking-wider">
              <span>Telegram Alerts</span>
              <Send className="h-3.5 w-3.5 text-ink-secondary" />
            </div>
            <div className="font-display text-2xl font-bold tabular-nums text-ink-primary">
              {fmtNum(stats?.allTime.telegramSubscribers)}
            </div>
            <p className="text-[11px] font-mono text-ink-secondary tabular-nums">
              Active subscribers · {fmtNum(stats?.thisMonth.uniqueStudents)} students this mo
            </p>
          </div>

          <div className="rounded-xl border border-hairline bg-surface-1 p-4 space-y-1.5">
            <div className="flex items-center justify-between text-[11px] font-mono text-ink-muted uppercase tracking-wider">
              <span>KLERP Uptime ({days}D)</span>
              <Activity className="h-3.5 w-3.5 text-emerald" />
            </div>
            <div className="font-display text-2xl font-bold tabular-nums text-ink-primary">
              {rangeHealth ? `${rangeHealth.uptimePct.toFixed(1)}%` : "—"}
            </div>
            <p className="text-[11px] font-mono text-ink-secondary tabular-nums">
              {rangeHealth ? `${fmtNum(rangeHealth.avgLatencyMs)} ms avg` : "No requests yet"} ·{" "}
              {fmtNum(rangeHealth?.total)} reqs
            </p>
          </div>
        </section>

        {/* Daily Trend Chart */}
        <section className="rounded-xl border border-hairline bg-surface-1 p-4 sm:p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <h2 className="font-display text-sm font-bold text-ink-primary">
                Daily Traffic &amp; Student Activity ({days}D IST)
              </h2>
              <p className="text-[11px] font-mono text-ink-muted">
                HyperLogLog unique visitors, unique student logins, and total pageviews
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono text-ink-secondary">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-emerald" />
                Visitors
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-brass" />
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
                    <stop offset="5%" stopColor="var(--accent)" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="var(--accent)" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="adminStudentsFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="rgb(var(--accent-brass))" stopOpacity={0.24} />
                    <stop offset="95%" stopColor="rgb(var(--accent-brass))" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid
                  stroke="var(--border-hairline)"
                  strokeDasharray="3 3"
                  vertical={false}
                />
                <XAxis
                  dataKey="label"
                  tick={{ fill: "rgb(var(--text-muted))", fontSize: 10, fontFamily: "JetBrains Mono" }}
                  axisLine={false}
                  tickLine={false}
                  minTickGap={18}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fill: "rgb(var(--text-muted))", fontSize: 10, fontFamily: "JetBrains Mono" }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "rgb(var(--bg-surface-2))",
                    borderColor: "var(--border-strong)",
                    borderRadius: "10px",
                    fontSize: "11px",
                    fontFamily: "JetBrains Mono, monospace",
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
                  stroke="var(--accent)"
                  strokeWidth={2}
                  fill="url(#adminVisitorsFill)"
                />
                <Area
                  type="monotone"
                  dataKey="uniqueStudents"
                  name="Unique Students"
                  stroke="rgb(var(--accent-brass))"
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
          <div className="rounded-xl border border-hairline bg-surface-1 p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-sm font-bold text-ink-primary">
                Feature Usage ({days}D)
              </h2>
              <span className="text-[11px] font-mono text-ink-muted">
                Ranked by views
              </span>
            </div>

            {(stats?.featureBreakdown || []).length === 0 ? (
              <p className="text-xs font-mono text-ink-muted py-6 text-center">
                No view data recorded for this window yet.
              </p>
            ) : (
              <div className="space-y-2.5">
                {stats!.featureBreakdown.map((row) => {
                  const pctWidth = Math.max(4, Math.round((row.count / maxFeatureCount) * 100));
                  return (
                    <div key={row.view} className="space-y-1">
                      <div className="flex items-center justify-between text-xs font-mono">
                        <span className="capitalize text-ink-primary">{row.view}</span>
                        <span className="text-ink-secondary tabular-nums">
                          {fmtNum(row.count)} ({row.sharePct.toFixed(1)}%)
                        </span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-surface-2 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-emerald transition-all"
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
            <div className="rounded-xl border border-hairline bg-surface-1 p-4 sm:p-5 space-y-3.5">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-sm font-bold text-ink-primary">
                  Device Split (Today)
                </h2>
                <span className="text-[11px] font-mono text-ink-muted tabular-nums">
                  {fmtNum(deviceSplit.total)} views
                </span>
              </div>

              <div className="h-3 w-full rounded-full bg-surface-2 overflow-hidden flex">
                {deviceSplit.total > 0 ? (
                  <>
                    <div
                      className="h-full bg-emerald transition-all"
                      style={{ width: `${deviceSplit.mobilePct}%` }}
                    />
                    <div
                      className="h-full bg-brass transition-all"
                      style={{ width: `${deviceSplit.desktopPct}%` }}
                    />
                  </>
                ) : null}
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs font-mono">
                <div className="flex items-center gap-2 rounded-lg border border-hairline bg-surface-2 px-3 py-2">
                  <Smartphone className="h-3.5 w-3.5 text-emerald shrink-0" />
                  <div className="min-w-0">
                    <div className="text-ink-primary font-semibold tabular-nums">
                      {deviceSplit.mobilePct}% Mobile
                    </div>
                    <div className="text-[10px] text-ink-muted tabular-nums">
                      {fmtNum(deviceSplit.mobile)} views
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 rounded-lg border border-hairline bg-surface-2 px-3 py-2">
                  <Monitor className="h-3.5 w-3.5 text-brass shrink-0" />
                  <div className="min-w-0">
                    <div className="text-ink-primary font-semibold tabular-nums">
                      {deviceSplit.desktopPct}% Desktop
                    </div>
                    <div className="text-[10px] text-ink-muted tabular-nums">
                      {fmtNum(deviceSplit.desktop)} views
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* KLERP Upstream Health */}
            <div className="rounded-xl border border-hairline bg-surface-1 p-4 sm:p-5 space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-sm font-bold text-ink-primary">
                  KLERP Upstream Health
                </h2>
                <span className="text-[11px] font-mono text-ink-muted tabular-nums">
                  Today: {todayHealth ? `${todayHealth.uptimePct.toFixed(1)}%` : "—"} ·{" "}
                  {todayHealth ? `${fmtNum(todayHealth.avgLatencyMs)} ms` : "0 ms"}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs font-mono">
                <div className="rounded-lg border border-hairline bg-surface-2 p-2.5">
                  <div className="text-[10px] text-ink-muted uppercase">OK</div>
                  <div className="text-sm font-bold text-emerald tabular-nums">
                    {fmtNum(rangeHealth?.ok)}
                  </div>
                </div>
                <div className="rounded-lg border border-hairline bg-surface-2 p-2.5">
                  <div className="text-[10px] text-ink-muted uppercase">Timeout 504</div>
                  <div className="text-sm font-bold text-brass tabular-nums">
                    {fmtNum(rangeHealth?.timeout)}
                  </div>
                </div>
                <div className="rounded-lg border border-hairline bg-surface-2 p-2.5">
                  <div className="text-[10px] text-ink-muted uppercase">Down 503</div>
                  <div className="text-sm font-bold text-status-danger tabular-nums">
                    {fmtNum(rangeHealth?.unavailable)}
                  </div>
                </div>
                <div className="rounded-lg border border-hairline bg-surface-2 p-2.5">
                  <div className="text-[10px] text-ink-muted uppercase">Err 5xx</div>
                  <div className="text-sm font-bold text-status-danger tabular-nums">
                    {fmtNum(rangeHealth?.err5xx)}
                  </div>
                </div>
              </div>

              <p className="text-[11px] font-mono text-ink-muted tabular-nums">
                Range ({days}D): {fmtNum(rangeHealth?.total)} core ERP requests · Avg latency{" "}
                {fmtNum(rangeHealth?.avgLatencyMs)} ms
              </p>
            </div>
          </div>
        </section>

        {/* Footer Note */}
        <footer className="border-t border-hairline pt-4 text-[11px] font-mono text-ink-muted text-center sm:text-left">
          Vercel Web Analytics (country, referrer, and edge views) is active in your Vercel
          dashboard alongside this anonymized Upstash Redis telemetry.
        </footer>
      </div>
    </div>
  );
};
