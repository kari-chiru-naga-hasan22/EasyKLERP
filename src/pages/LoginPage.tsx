import React, { useEffect, useRef, useState } from "react";
import { Eye, EyeOff, RefreshCw } from "lucide-react";
import { MadeByBadge } from "@/components/MadeByBadge";
import { Button, Field, IconButton, inputClass, Meter, Notice, STATUS_TEXT, Switch } from "@/components/ui";
import { useErpHealth } from "@/context/ErpHealthContext";
import { api, ApiError } from "@/lib/api";
import { getKeepSignedIn, setKeepSignedIn } from "@/lib/cache";

interface LoginPageProps {
  onSuccess: (demo: boolean, username?: string) => void;
  /** The ERP ended the last session, so say why the sign-in page is back. */
  sessionExpired?: boolean;
}

const WRONG_CREDENTIALS = "Incorrect ERP username or password.";
/** The ERP forgets a picture after a while, so an unused one is replaced before that. */
const PICTURE_LASTS_MS = 10 * 60_000;
const OUTAGE_CODES = ["KLERP_TIMEOUT", "KLERP_UNAVAILABLE", "OFFLINE", "EASYKLERP_UNREACHABLE"];

const EXAMPLE = [
  { name: "Signals and Systems", now: 91, after: 88, status: "safe", advice: "Safe to skip" },
  { name: "Object Oriented Programming", now: 86, after: 82, status: "warn", advice: "Below 85%" },
  { name: "Embedded Design", now: 74, after: 71, status: "danger", advice: "Attend" },
] as const;

const HERO_FEATURES = [
  "Attendance",
  "Timetable",
  "CGPA & Marks",
  "Exam Seats",
  "Fees",
  "Alerts",
] as const;

export const LoginPage: React.FC<LoginPageProps> = ({ onSuccess, sessionExpired = false }) => {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [captcha, setCaptcha] = useState("");
  const [captchaImg, setCaptchaImg] = useState<string | null>(null);
  const [ocrAvailable, setOcrAvailable] = useState(true);
  const [autoSolve, setAutoSolve] = useState(true);
  const [keep, setKeep] = useState(getKeepSignedIn);
  const [loadingCaptcha, setLoadingCaptcha] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [problem, setProblem] = useState<{ text: string; outage: boolean } | null>(null);
  const [erpSlow, setErpSlow] = useState(false);
  /** Signed in on this device before: only the captcha is needed. */
  const [remembered, setRemembered] = useState<string | null>(null);
  const [terminalUser, setTerminalUser] = useState<string | null>(null);
  const captchaInput = useRef<HTMLInputElement>(null);
  const pictureAt = useRef(0);
  const { slowPending } = useErpHealth();

  const readCaptcha = Boolean(remembered) || !autoSolve || !ocrAvailable;

  const showProblem = (err: unknown) =>
    setProblem({
      text: err instanceof Error && err.message ? err.message : "Sign-in did not work. Try again.",
      outage: err instanceof ApiError && OUTAGE_CODES.includes(err.errorCode || ""),
    });

  const loadCaptcha = async () => {
    setLoadingCaptcha(true);
    try {
      const res = await api.initAuth();
      setCaptchaImg(res.captcha_image);
      setCaptcha(""); // What was typed belonged to the old picture
      pictureAt.current = Date.now();
      setOcrAvailable(res.ocr_available);
    } catch (err) {
      setCaptchaImg(null);
      showProblem(err);
    } finally {
      setLoadingCaptcha(false);
    }
  };

  useEffect(() => {
    api.healthKlerp().then((res) => setErpSlow(Boolean(res && res.status !== "ok"))).catch(() => {});
    api.status().then((res) => setRemembered(res.remembered_username || null)).catch(() => {});
    if (!import.meta.env.PROD) {
      api
        .getSavedCreds()
        .then((res) => setTerminalUser(res.available ? res.username : null))
        .catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Strictly lazy: only fetch CAPTCHA image when manual entry is actually needed.
  useEffect(() => {
    if (readCaptcha && !captchaImg && !loadingCaptcha) {
      void loadCaptcha();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readCaptcha]);

  // Coming back to a tab that was open for long (manual CAPTCHA mode only): refresh if expired.
  useEffect(() => {
    if (!readCaptcha) return;
    const refreshOld = () => {
      const old = pictureAt.current > 0 && Date.now() - pictureAt.current > PICTURE_LASTS_MS;
      if (document.visibilityState === "visible" && old && !submitting) void loadCaptcha();
    };
    document.addEventListener("visibilitychange", refreshOld);
    window.addEventListener("focus", refreshOld);
    return () => {
      document.removeEventListener("visibilitychange", refreshOld);
      window.removeEventListener("focus", refreshOld);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readCaptcha, submitting]);

  const signIn = async (payload: Parameters<typeof api.login>[0], name: string, keepSignedIn: boolean) => {
    setSubmitting(true);
    setProblem(null);
    try {
      const res = await api.login(payload);
      setKeepSignedIn(keepSignedIn);
      setShowPassword(false);
      onSuccess(false, res.username || name);
    } catch (err) {
      showProblem(err);
      setCaptcha("");
      // The captcha could not be filled in: show the picture, so the student can type it
      const refused = err instanceof ApiError && err.status === 401 && err.message !== WRONG_CREDENTIALS;
      if (payload.auto_solve_captcha && refused) setAutoSolve(false);
      void loadCaptcha();
      setSubmitting(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!remembered && (!username.trim() || !password)) {
      setProblem({ text: "Enter your university ID and your ERP password.", outage: false });
      return;
    }
    if (readCaptcha && !captcha.trim()) {
      setProblem({ text: "Type the characters shown in the picture.", outage: false });
      return;
    }
    const typed = readCaptcha ? captcha.trim().toLowerCase() : undefined;
    if (remembered) {
      void signIn(
        { use_remembered: true, captcha: typed, auto_solve_captcha: false, remember_me: true },
        remembered,
        true
      );
    } else {
      void signIn(
        {
          username: username.trim(),
          password,
          captcha: typed,
          auto_solve_captcha: !readCaptcha,
          remember_me: keep,
        },
        username.trim(),
        keep
      );
    }
  };

  return (
    <main className="grid min-h-[100dvh] bg-canvas text-ink-primary lg:grid-cols-[1.15fr_1fr] lg:p-3">
      <section className="slab flex flex-col justify-between gap-8 overflow-hidden rounded-b-2xl px-5 py-6 md:px-10 md:py-9 lg:rounded-2xl">
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="text-2xl font-medium tracking-[-0.04em]">EasyKLERP</h1>
          <MadeByBadge size="sm" className="sm:hidden" />
          <MadeByBadge size="md" className="hidden sm:inline-flex" />
        </div>
        {/* Layered 3-card ERP nutshell preview (desktop) */}
        <div aria-hidden className="relative mx-auto hidden w-full max-w-[460px] py-11 lg:block">
          {/* Top-right floating mini-card: Timetable & Next class */}
          <div className="absolute -top-1 right-0 z-20 w-[235px] rotate-[2deg] rounded-xl border border-hairline-strong bg-surface-2 px-3.5 py-2.5 shadow-[0_14px_30px_-10px_rgb(0_0_0/0.45)]">
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-ink-secondary tabular-nums">
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />
              <span>Next class · 09:20–11:00</span>
            </div>
            <p className="mt-1 truncate text-sm font-semibold text-ink-primary">
              Embedded Systems
            </p>
            <p className="text-[11px] text-ink-muted">Room R209A</p>
          </div>

          {/* Primary center card: Attendance & Bunk Planner */}
          <div className="sheet relative z-10 w-full max-w-[390px] rotate-[-2deg] rounded-2xl border border-hairline bg-surface-1 p-5 shadow-[0_24px_48px_-18px_rgb(0_0_0/0.55)]">
            <p className="flex items-baseline justify-between">
              <span className="text-lg font-medium tracking-[-0.02em]">Can I skip tomorrow?</span>
              <span className="text-xs text-ink-secondary">Example</span>
            </p>
            {EXAMPLE.map((row) => (
              <div key={row.name} className="mt-3.5 border-t border-hairline pt-3.5">
                <p className="mb-2 flex justify-between gap-3 text-sm">
                  <span className="truncate font-medium">{row.name}</span>
                  <span className={`shrink-0 font-medium ${STATUS_TEXT[row.status]}`}>{row.advice}</span>
                </p>
                <Meter value={row.now} after={row.after} status={row.status} />
              </div>
            ))}
          </div>

          {/* Bottom-right floating mini-card: CGPA & Exam seat */}
          <div className="absolute -bottom-1 right-2 z-20 flex rotate-[1.5deg] items-center gap-3 rounded-xl border border-hairline-strong bg-surface-2 px-3.5 py-2.5 shadow-[0_14px_30px_-10px_rgb(0_0_0/0.45)]">
            <div>
              <p className="text-[10px] font-medium uppercase tracking-wider text-ink-muted">CGPA</p>
              <p className="figure text-base font-semibold text-accent">9.30</p>
            </div>
            <span className="h-7 w-px bg-hairline-strong" />
            <div>
              <p className="text-[10px] font-medium uppercase tracking-wider text-ink-muted">Exam seat</p>
              <p className="text-xs font-semibold tabular-nums text-ink-primary">C321 · Seat 14</p>
            </div>
          </div>
        </div>

        <div className="space-y-4">
          <div>
            <p className="display max-w-[15ch] lg:text-[2.65rem]">
              Your entire KL ERP, in one fast place.
            </p>
            <p className="mt-3.5 max-w-[48ch] text-ink-secondary">
              Attendance, timetable, CGPA, exam seats, fees and Telegram alerts — zero clutter, auto-captcha login.
            </p>
          </div>
          <div aria-hidden className="flex flex-wrap gap-1.5">
            {HERO_FEATURES.map((feat) => (
              <span
                key={feat}
                className="cursor-default select-none rounded-full border border-hairline bg-surface-2/60 px-2.5 py-1 text-[11px] font-medium text-ink-secondary"
              >
                {feat}
              </span>
            ))}
          </div>
        </div>
      </section>

      <div className="flex items-center justify-center px-5 py-10">
      <div className="w-full max-w-[400px]">
        <h2 className="section-title">Sign in</h2>
        <p className="mt-1.5 text-ink-secondary">Use your ERP account.</p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          {sessionExpired && !problem && <Notice>Your ERP session ended. Sign in again to continue.</Notice>}
          {erpSlow && !problem && (
            <Notice tone="warn">The university ERP is slow right now, so signing in may take longer.</Notice>
          )}

          {remembered ? (
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm">
                Continue as <strong className="tabular-nums">{remembered}</strong>
              </p>
              <Button look="quiet" onClick={() => setRemembered(null)}>
                Use another account
              </Button>
            </div>
          ) : (
            <>
              <Field label="University ID">
                <input
                  name="username"
                  autoComplete="username"
                  inputMode="numeric"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                />
              </Field>
              <div>
                <label
                  htmlFor="erp-password-input"
                  className="mb-1 block text-xs font-medium text-ink-secondary"
                >
                  ERP password
                </label>
                <div className="relative">
                  <input
                    id="erp-password-input"
                    name="password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className={`${inputClass} pr-10`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    onMouseDown={(e) => e.preventDefault()}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    aria-pressed={showPassword}
                    className="absolute right-1.5 top-1/2 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-ink-muted transition-colors hover:text-ink-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" aria-hidden />
                    ) : (
                      <Eye className="h-4 w-4" aria-hidden />
                    )}
                  </button>
                </div>
              </div>
            </>
          )}

          {!remembered && ocrAvailable && (
            <Switch label="Fill in the captcha for me" checked={autoSolve} onChange={setAutoSolve} />
          )}

          {readCaptcha && (
            <div>
            <div className="flex items-end gap-2">
              <Field label="Characters in the picture" className="min-w-0 flex-1">
                <input
                  ref={captchaInput}
                  autoFocus={Boolean(problem || remembered)}
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={captcha}
                  onChange={(e) => setCaptcha(e.target.value)}
                />
              </Field>
              {captchaImg ? (
                <img src={captchaImg} alt="Captcha" className="h-14 rounded-lg bg-white px-1" />
              ) : (
                <span className="flex h-14 items-center text-xs text-ink-muted">No picture</span>
              )}
              <IconButton label="Get another picture" disabled={loadingCaptcha} onClick={() => void loadCaptcha().then(() => captchaInput.current?.focus())}>
                <RefreshCw className={`h-4 w-4 ${loadingCaptcha ? "animate-spin" : ""}`} />
              </IconButton>
            </div>
            <p className="mt-2 text-xs text-ink-secondary">Capital or small letters, both work.</p>
            </div>
          )}

          {!remembered && (
            <Switch
              label="Keep me signed in on this device"
              hint="Turn this off on a shared computer."
              checked={keep}
              onChange={setKeep}
            />
          )}

          {problem && (
            <div role="alert">
              <Notice
                tone={problem.outage ? "warn" : "danger"}
                title={problem.outage ? "The ERP cannot be reached" : undefined}
                action={
                  problem.outage && (
                    <a
                      className="text-sm underline"
                      href="https://newerp.kluniversity.in"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Open the official ERP
                    </a>
                  )
                }
              >
                {problem.text}
              </Notice>
            </div>
          )}

          <Button type="submit" look="primary" className="w-full md:min-h-[46px]" disabled={submitting}>
            {submitting ? (slowPending ? "The ERP is slow, still trying" : "Signing in") : "Sign in"}
          </Button>
        </form>

        <div className="mt-3 space-y-3">
          {terminalUser && (
            <Button
              className="w-full"
              disabled={submitting}
              onClick={() =>
                void signIn({ use_saved_creds: true, auto_solve_captcha: true, remember_me: true }, terminalUser, true)
              }
            >
              Sign in with the account set on this server ({terminalUser})
            </Button>
          )}
          <Button className="w-full" onClick={() => onSuccess(true)}>
            Try the demo without an account
          </Button>
        </div>

        <div className="mt-8 text-xs text-ink-secondary">
          <p>Unofficial KL University client. Your password is never saved in any database or server — it signs you straight into official KL ERP.</p>
        </div>
      </div>
      </div>
    </main>
  );
};
