import React, { useEffect, useState } from "react";
import { AlertTriangle, ArrowRight, ExternalLink, Info, KeyRound, Play, RefreshCw, ShieldCheck, Sparkles } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { ceilPercent, rawPercent } from "@/lib/attendanceMath";
import { useErpHealth } from "@/context/ErpHealthContext";
import { MadeBySunnyBadge } from "@/components/MadeBySunnyBadge";

interface LoginPageProps {
  onSuccess: (demo: boolean, username?: string) => void;
  /** The ERP ended the last session, so say why the sign-in page is back. */
  sessionExpired?: boolean;
}

function isCaptchaOrTimeoutError(msg: string | null): boolean {
  if (!msg) return false;
  const lower = msg.toLowerCase();
  if (
    lower.includes("incorrect erp username") ||
    lower.includes("incorrect username") ||
    lower.includes("incorrect university id") ||
    lower.includes("wrong password") ||
    lower.includes("invalid username") ||
    lower.includes("enter both")
  ) {
    return false;
  }
  return (
    lower.includes("captcha") ||
    lower.includes("verification") ||
    lower.includes("code") ||
    lower.includes("timed out") ||
    lower.includes("timeout") ||
    lower.includes("stuck")
  );
}

const FORMULA_SAMPLES = [
  { key: "L", name: "Lecture", weight: 100, attended: 28, conducted: 34, tcbr: 2 },
  { key: "T", name: "Tutorial", weight: 100, attended: 10, conducted: 12, tcbr: 0 },
  { key: "P", name: "Practical", weight: 50, attended: 18, conducted: 20, tcbr: 0 },
  { key: "S", name: "Skilling", weight: 25, attended: 14, conducted: 16, tcbr: 0 },
];

export const LoginPage: React.FC<LoginPageProps> = ({ onSuccess, sessionExpired = false }) => {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [captcha, setCaptcha] = useState("");
  const [captchaImg, setCaptchaImg] = useState<string | null>(null);
  const [ocrAvailable, setOcrAvailable] = useState(true);
  const [autoSolve, setAutoSolve] = useState(true);
  const [rememberMe, setRememberMe] = useState(true);
  const [loadingCaptcha, setLoadingCaptcha] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outageError, setOutageError] = useState<string | null>(null);
  const [probeStatus, setProbeStatus] = useState<"ok" | "slow" | "down" | null>(null);
  const [savedUsername, setSavedUsername] = useState<string | null>(null);
  const { slowPending } = useErpHealth();

  // Interactive formula preview state on left panel
  const [activeKeys, setActiveKeys] = useState<Record<string, boolean>>({
    L: true,
    T: false,
    P: true,
    S: true,
  });
  const [applyTcbr, setApplyTcbr] = useState(true);

  const loadCaptcha = async () => {
    setLoadingCaptcha(true);
    setError(null);
    setOutageError(null);
    try {
      const res = await api.initAuth();
      setCaptchaImg(res.captcha_image);
      setOcrAvailable(res.ocr_available);
    } catch (err) {
      setCaptchaImg(null);
      if (
        err instanceof ApiError &&
        (err.errorCode === "KLERP_TIMEOUT" || err.errorCode === "KLERP_UNAVAILABLE")
      ) {
        setOutageError(err.message);
      } else if (err instanceof ApiError && err.errorCode === "OFFLINE") {
        setOutageError(err.message);
      } else {
        setError("Unable to reach EasyKLERP right now. Launch Demo Mode to explore immediately.");
      }
    } finally {
      setLoadingCaptcha(false);
    }
  };

  useEffect(() => {
    void loadCaptcha();
    api
      .healthKlerp()
      .then((res) => {
        if (res) setProbeStatus(res.status);
      })
      .catch(() => {});
    api
      .getSavedCreds()
      .then((res) => {
        if (res.available && res.username) {
          setSavedUsername(res.username);
          setUsername((prev) => prev || res.username || "");
        }
      })
      .catch(() => {});
  }, []);

  const handleLoginWithTerminal = async () => {
    setSubmitting(true);
    setError(null);
    setOutageError(null);
    try {
      await api.login({
        use_saved_creds: true,
        auto_solve_captcha: true,
        remember_me: true,
      });
      onSuccess(false, savedUsername || "");
    } catch (err) {
      if (
        err instanceof ApiError &&
        (err.errorCode === "KLERP_TIMEOUT" ||
          err.errorCode === "KLERP_UNAVAILABLE" ||
          err.errorCode === "OFFLINE" ||
          err.errorCode === "EASYKLERP_UNREACHABLE")
      ) {
        setOutageError(err.message);
      } else {
        setError(
          err instanceof Error
            ? err.message
            : "Terminal ERP auto-login failed. Please enter password manually."
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !password) {
      setError("Enter both your University ID and ERP password.");
      return;
    }
    if (!autoSolve && !captcha.trim()) {
      setError("Enter the captcha or enable Auto-Solve Captcha.");
      return;
    }
    setSubmitting(true);
    setError(null);
    setOutageError(null);
    try {
      await api.login({
        username: username.trim(),
        password,
        captcha: autoSolve ? undefined : captcha.trim().toLowerCase(),
        auto_solve_captcha: autoSolve,
        remember_me: rememberMe,
      });
      onSuccess(false, username.trim());
    } catch (err) {
      if (
        err instanceof ApiError &&
        (err.errorCode === "KLERP_TIMEOUT" ||
          err.errorCode === "KLERP_UNAVAILABLE" ||
          err.errorCode === "OFFLINE" ||
          err.errorCode === "EASYKLERP_UNREACHABLE")
      ) {
        setOutageError(err.message);
      } else {
        setError(err instanceof Error ? err.message : "Login failed");
        if (!autoSolve) {
          setCaptcha("");
          void loadCaptcha();
        }
      }
    } finally {
      setSubmitting(false);
    }
  };

  // Compute interactive preview
  const selectedSamples = FORMULA_SAMPLES.filter((s) => activeKeys[s.key]);
  const previewAtt = selectedSamples.reduce((acc, s) => acc + s.attended * s.weight, 0);
  const previewCon = selectedSamples.reduce(
    (acc, s) => acc + Math.max(0, s.conducted - (applyTcbr ? s.tcbr : 0)) * s.weight,
    0
  );
  const previewRaw = rawPercent(previewAtt, previewCon);
  const previewCeil = ceilPercent(previewAtt, previewCon);

  return (
    <div className="min-h-[100dvh] overflow-x-hidden bg-canvas text-ink-primary flex flex-col items-center justify-center p-4 lg:p-10">
      <div className="grid w-full max-w-6xl grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left Architectural & Interactive Formula Panel */}
        <div className="lg:col-span-7 hairline-grid flex flex-col justify-between rounded-2xl border border-hairline bg-surface-1 p-7 lg:p-10">
          <div>
            <div className="flex items-center justify-between gap-4">
              <div className="inline-flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-emerald text-canvas font-display font-bold text-sm tracking-tight">
                  EK
                </div>
                <div>
                  <div className="font-display text-base font-bold tracking-tight">EasyKLERP</div>
                  <div className="font-mono text-[10px] uppercase tracking-widest text-ink-muted">
                    KL University Academic Command
                  </div>
                </div>
              </div>
              <span className="hidden sm:inline-flex items-center gap-1.5 rounded-md border border-hairline-strong bg-surface-2 px-2.5 py-1 font-mono text-[10px] uppercase tracking-wider text-ink-secondary">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald" />
                Stateless Session
              </span>
            </div>

            <h1 className="mt-8 font-serif text-4xl lg:text-5xl leading-[1.08] tracking-tight text-ink-primary">
              Precision attendance math, internal marks, and fee catalogs —{" "}
              <span className="italic text-brass">zero ERP friction.</span>
            </h1>

            <p className="mt-4 text-sm leading-relaxed text-ink-secondary max-w-xl">
              No database. Encrypted HttpOnly session cookies stay in your browser, auto-detect
              your current Academic Year &amp; Semester from your Admission Date, and compute exact
              KL ceiling-rounded weights in real time.
            </p>

            {/* Interactive Formula Sandbox */}
            <div className="mt-7 rounded-xl border border-hairline-strong bg-canvas/85 p-4 lg:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-hairline">
                <span className="font-mono text-[11px] uppercase tracking-wider text-ink-secondary">
                  Interactive KL Formula Preview
                </span>
                <button
                  type="button"
                  onClick={() => setApplyTcbr((v) => !v)}
                  className={`rounded-md border px-2 py-0.5 font-mono text-[10px] transition-colors ${
                    applyTcbr
                      ? "border-emerald/40 bg-emerald/15 text-emerald"
                      : "border-hairline bg-surface-2 text-ink-muted"
                  }`}
                >
                  TCBR Deduction: {applyTcbr ? "ON (-2h)" : "OFF"}
                </button>
              </div>

              <div className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-2">
                {FORMULA_SAMPLES.map((s) => {
                  const on = !!activeKeys[s.key];
                  return (
                    <button
                      key={s.key}
                      type="button"
                      onClick={() =>
                        setActiveKeys((prev) => {
                          const next = { ...prev, [s.key]: !prev[s.key] };
                          if (!Object.values(next).some(Boolean)) return prev;
                          return next;
                        })
                      }
                      className={`rounded-lg border p-2.5 text-left transition-colors ${
                        on
                          ? "border-emerald/45 bg-surface-2"
                          : "border-hairline bg-surface-1/50 opacity-55 hover:opacity-85"
                      }`}
                    >
                      <div className="flex items-center justify-between font-mono text-xs">
                        <span className="font-bold text-brass">{s.key}</span>
                        <span className="text-[10px] text-ink-secondary">×{s.weight}</span>
                      </div>
                      <div className="mt-1 text-[11px] text-ink-primary font-medium">{s.name}</div>
                      <div className="mt-0.5 font-mono text-[10px] text-ink-muted tabular-nums">
                        {s.attended}/{s.conducted} hrs
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-hairline bg-surface-1 px-3 py-2 font-mono text-xs tabular-nums">
                <span className="text-ink-secondary">
                  Weighted: <strong className="text-ink-primary">{previewAtt}</strong> /{" "}
                  {previewCon}
                </span>
                <span className="text-ink-secondary">
                  Raw {previewRaw.toFixed(2)}% →{" "}
                  <strong className="text-emerald">Ceil {previewCeil}%</strong>
                </span>
              </div>
            </div>
          </div>

          <div className="mt-6 pt-4 border-t border-hairline flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-ink-muted">
            <span>L=100 · T=100 · P=50 · S=25</span>
            <span>FERNET ENCRYPTED COOKIES · ZERO TELEMETRY</span>
          </div>
        </div>

        {/* Right Sign-In Card */}
        <div className="lg:col-span-5 rounded-2xl border border-hairline bg-surface-1 p-7 lg:p-8 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xl font-bold text-ink-primary">Sign in to KLERP</h2>
              <span className="inline-flex items-center gap-1 rounded-md border border-hairline bg-surface-2 px-2 py-0.5 font-mono text-[10px] text-emerald">
                <ShieldCheck className="h-3 w-3" /> Encrypted
              </span>
            </div>
            <p className="mt-1 text-xs text-ink-secondary">
              Use your KL University Student ERP ID &amp; password.
            </p>

            {savedUsername && (
              <div className="mt-4 rounded-xl border border-emerald/40 bg-emerald/10 p-3.5">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald">
                      <KeyRound className="h-3.5 w-3.5 shrink-0" />
                      <span>Terminal ERP Credentials Found</span>
                    </div>
                    <div className="mt-0.5 text-[11px] font-mono text-ink-primary truncate">
                      ID: {savedUsername}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void handleLoginWithTerminal()}
                    className="shrink-0 rounded-lg bg-emerald px-3 py-1.5 text-xs font-semibold text-canvas hover:opacity-90 disabled:opacity-50 transition-opacity"
                  >
                    Quick Login
                  </button>
                </div>
              </div>
            )}

            {sessionExpired && !error && !outageError && (
              <div
                role="status"
                className="mt-4 rounded-lg border border-brass/40 bg-brass/10 px-3 py-2 text-xs text-brass"
              >
                Your ERP session ended. Sign in again to continue.
              </div>
            )}

            <form onSubmit={handleSubmit} className="mt-5 space-y-4">
              <div>
                <label className="block font-mono text-[11px] uppercase tracking-wider text-ink-secondary mb-1.5">
                  University ID / Roll No
                </label>
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="w-full min-h-[44px] rounded-lg border border-hairline-strong bg-canvas px-3.5 py-2.5 font-mono text-base sm:text-sm text-ink-primary placeholder:text-ink-muted focus:border-emerald focus:outline-none"
                />
              </div>

              <div>
                <label className="block font-mono text-[11px] uppercase tracking-wider text-ink-secondary mb-1.5">
                  Password
                </label>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full min-h-[44px] rounded-lg border border-hairline-strong bg-canvas px-3.5 py-2.5 text-base sm:text-sm text-ink-primary placeholder:text-ink-muted focus:border-emerald focus:outline-none"
                />
              </div>

              {/* Captcha & Auto-Solve Control */}
              <div className="rounded-xl border border-hairline bg-canvas p-3.5 space-y-3">
                <div className="flex items-center justify-between">
                  <label className="flex items-center gap-2 text-xs font-medium text-ink-primary cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoSolve}
                      onChange={(e) => setAutoSolve(e.target.checked)}
                      className="h-3.5 w-3.5 rounded accent-emerald"
                    />
                    <Sparkles className="h-3.5 w-3.5 text-brass" />
                    <span>Auto-Solve Captcha (ddddocr)</span>
                  </label>
                  {!ocrAvailable && (
                    <span className="font-mono text-[10px] text-brass">OCR Unavailable</span>
                  )}
                </div>

                {!autoSolve && (
                  <div className="space-y-2 pt-1">
                    <div className="flex items-center gap-2">
                      {captchaImg ? (
                        <img
                          src={captchaImg}
                          alt="KLERP Captcha"
                          className="h-10 rounded border border-hairline-strong bg-white px-2"
                        />
                      ) : (
                        <div className="h-10 w-32 rounded border border-hairline bg-surface-1 flex items-center justify-center text-[11px] font-mono text-ink-muted">
                          No preview
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => void loadCaptcha()}
                        disabled={loadingCaptcha}
                        className="rounded-lg border border-hairline bg-surface-1 p-2 text-ink-secondary hover:text-ink-primary"
                        title="Refresh Captcha"
                      >
                        <RefreshCw
                          className={`h-4 w-4 ${loadingCaptcha ? "animate-spin" : ""}`}
                        />
                      </button>
                    </div>
                    <input
                      type="text"
                      value={captcha}
                      onChange={(e) => setCaptcha(e.target.value)}
                      placeholder="Enter captcha characters"
                      className="w-full min-h-[44px] rounded-lg border border-hairline-strong bg-surface-1 px-3 py-2 font-mono text-base sm:text-sm text-ink-primary placeholder:text-ink-muted focus:border-emerald focus:outline-none"
                    />
                  </div>
                )}
              </div>

              <label className="flex items-center gap-2 text-xs text-ink-secondary cursor-pointer">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="h-3.5 w-3.5 rounded accent-emerald"
                />
                <span>Remember encrypted session for silent auto-relogin</span>
              </label>

              {(probeStatus === "slow" || probeStatus === "down") && !outageError && (
                <div
                  role="status"
                  className="rounded-lg border border-brass/40 bg-brass/10 px-3 py-2 flex items-center justify-between gap-2 text-xs text-brass"
                >
                  <span>
                    Official KL ERP (newerp.kluniversity.in) is currently{" "}
                    {probeStatus === "down" ? "unavailable" : "slow"} — sign-in may take longer or fail.
                  </span>
                  <a
                    href="https://newerp.kluniversity.in"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold underline shrink-0"
                  >
                    <span>Check Official ERP</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              )}

              {outageError && (
                <div
                  role="alert"
                  className="rounded-xl border border-brass/50 bg-brass/15 p-3.5 space-y-2.5 text-xs text-ink-primary"
                >
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="h-4 w-4 text-brass shrink-0 mt-0.5" />
                    <div className="space-y-0.5">
                      <div className="font-semibold text-brass">Official KL ERP Unavailable</div>
                      <p className="text-ink-secondary leading-relaxed">{outageError}</p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void loadCaptcha()}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-brass/50 bg-surface-1 px-3 py-1 font-mono text-[11px] font-semibold text-ink-primary hover:border-brass"
                    >
                      <RefreshCw className="h-3 w-3" />
                      <span>Retry</span>
                    </button>
                    <a
                      href="https://newerp.kluniversity.in"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-hairline bg-surface-1 px-3 py-1 font-mono text-[11px] text-ink-secondary hover:text-ink-primary"
                    >
                      <span>Check Official ERP</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                </div>
              )}

              {error && !isCaptchaOrTimeoutError(error) && (
                <div
                  role="alert"
                  className="rounded-lg border border-status-danger/40 bg-status-danger/10 px-3 py-2 text-xs text-status-danger"
                >
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-emerald px-4 py-2.5 text-sm font-semibold text-canvas hover:opacity-90 disabled:opacity-50 transition-opacity"
              >
                <span>
                  {submitting
                    ? slowPending
                      ? "Official KL ERP is responding slowly — waiting..."
                      : "Signing in to KLERP..."
                    : "Sign In"}
                </span>
                <ArrowRight className="h-4 w-4" />
              </button>

              {error && isCaptchaOrTimeoutError(error) ? (
                <div
                  role="alert"
                  className="rounded-xl border-2 border-brass bg-brass/15 p-5 space-y-3 shadow-lg transition-all duration-200 scale-[1.01]"
                >
                  <div className="flex items-start gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-brass/25 text-brass">
                      <AlertTriangle className="h-6 w-6" />
                    </div>
                    <div className="space-y-1">
                      <h3 className="font-display text-lg sm:text-xl font-bold text-ink-primary leading-tight">
                        CAPTCHA Verification Failed
                      </h3>
                      <p className="text-sm text-ink-secondary leading-relaxed">
                        KLERP rejected the automated CAPTCHA check. Please refresh the page and sign in again.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => window.location.reload()}
                    className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-brass px-4 py-3 text-sm font-bold text-canvas hover:opacity-90 active:scale-[0.99] transition-all"
                  >
                    <RefreshCw className="h-4 w-4" />
                    <span>Refresh Page &amp; Try Again</span>
                  </button>
                </div>
              ) : (
                <div className="rounded-lg border border-hairline bg-surface-2/60 px-3 py-2 flex items-start gap-2 text-[11px] leading-relaxed text-ink-secondary">
                  <Info className="h-3.5 w-3.5 text-brass shrink-0 mt-0.5" />
                  <span>
                    CAPTCHA is solved automatically against KLERP. If verification fails, refresh the page and try again.
                  </span>
                </div>
              )}
            </form>
          </div>

          <div className="mt-6 pt-5 border-t border-hairline">
            <button
              type="button"
              onClick={() => onSuccess(true)}
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border border-hairline-strong bg-surface-2 px-4 py-2.5 text-xs font-medium text-ink-primary hover:border-brass/60 transition-colors"
            >
              <Play className="h-3.5 w-3.5 text-brass" />
              <span>Enter Demo Mode (Offline Preview with Real Math)</span>
            </button>
          </div>
        </div>
      </div>

      {/* Centered "Made by Sunny" lockup cleanly beneath login grid */}
      <div className="w-full max-w-6xl flex justify-center pt-5 pb-2 no-print">
        <MadeBySunnyBadge />
      </div>
    </div>
  );
};
