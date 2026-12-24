import React, { useEffect, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import { MadeByBadge } from "@/components/MadeByBadge";
import { Button, Field, IconButton, Meter, Notice, STATUS_TEXT, Switch } from "@/components/ui";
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

export const LoginPage: React.FC<LoginPageProps> = ({ onSuccess, sessionExpired = false }) => {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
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
    void loadCaptcha();
    api.healthKlerp().then((res) => setErpSlow(Boolean(res && res.status !== "ok"))).catch(() => {});
    api.status().then((res) => setRemembered(res.remembered_username || null)).catch(() => {});
    api
      .getSavedCreds()
      .then((res) => setTerminalUser(res.available ? res.username : null))
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Coming back to a tab that was open for long: get a fresh picture before anyone types the old one
  useEffect(() => {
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
  }, [submitting]);

  const signIn = async (payload: Parameters<typeof api.login>[0], name: string, keepSignedIn: boolean) => {
    setSubmitting(true);
    setProblem(null);
    try {
      const res = await api.login(payload);
      setKeepSignedIn(keepSignedIn);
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
        <div aria-hidden className="sheet hidden w-full max-w-[420px] rotate-[-4deg] self-center rounded-2xl bg-surface-1 p-6 lg:block">
          <p className="flex items-baseline justify-between">
            <span className="text-xl font-medium tracking-[-0.02em]">Can I skip tomorrow?</span>
            <span className="text-xs text-ink-secondary">Example</span>
          </p>
          {EXAMPLE.map((row) => (
            <div key={row.name} className="mt-4 border-t border-hairline pt-4">
              <p className="mb-2.5 flex justify-between gap-3 text-sm">
                <span className="font-medium">{row.name}</span>
                <span className={`shrink-0 font-medium ${STATUS_TEXT[row.status]}`}>{row.advice}</span>
              </p>
              <Meter value={row.now} after={row.after} status={row.status} />
            </div>
          ))}
        </div>
        <div>
          <p className="display max-w-[14ch] lg:text-[2.75rem]">Know which class you can skip.</p>
          <p className="mt-4 max-w-[46ch] text-ink-secondary">
            Your KL University attendance, timetable, marks and exam seats in one place.
          </p>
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
              <Field label="ERP password">
                <input
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </Field>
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
          <p>Not an official KL University website. Your sign-in is kept encrypted in this browser.</p>
        </div>
      </div>
      </div>
    </main>
  );
};
