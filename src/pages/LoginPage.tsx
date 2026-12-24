import React, { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { MadeBySunnyBadge } from "@/components/MadeBySunnyBadge";
import { Button, Field, IconButton, Notice, Switch } from "@/components/ui";
import { useErpHealth } from "@/context/ErpHealthContext";
import { api, ApiError } from "@/lib/api";
import { getKeepSignedIn, setKeepSignedIn } from "@/lib/cache";

interface LoginPageProps {
  onSuccess: (demo: boolean, username?: string) => void;
  /** The ERP ended the last session, so say why the sign-in page is back. */
  sessionExpired?: boolean;
}

const WRONG_CREDENTIALS = "Incorrect ERP username or password.";
const OUTAGE_CODES = ["KLERP_TIMEOUT", "KLERP_UNAVAILABLE", "OFFLINE", "EASYKLERP_UNREACHABLE"];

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
    <main className="flex min-h-[100dvh] flex-col items-center justify-center bg-canvas px-4 py-8 text-ink-primary">
      <div className="w-full max-w-[400px]">
        <h1 className="text-3xl font-semibold">EasyKLERP</h1>
        <p className="mt-2 text-sm text-ink-secondary">
          Your KL University attendance, timetable, marks and exam seats in one place. Sign in with your ERP account.
        </p>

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
            <div className="flex items-end gap-2">
              <Field label="Characters in the picture" className="min-w-0 flex-1">
                <input
                  autoFocus={Boolean(problem)}
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={captcha}
                  onChange={(e) => setCaptcha(e.target.value)}
                />
              </Field>
              {captchaImg ? (
                <img src={captchaImg} alt="Captcha" className="h-11 rounded-lg bg-white px-1 md:h-[38px]" />
              ) : (
                <span className="flex h-11 items-center text-xs text-ink-muted md:h-[38px]">No picture</span>
              )}
              <IconButton label="Get another picture" disabled={loadingCaptcha} onClick={() => void loadCaptcha()}>
                <RefreshCw className={`h-4 w-4 ${loadingCaptcha ? "animate-spin" : ""}`} />
              </IconButton>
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

          <Button type="submit" look="primary" className="w-full" disabled={submitting}>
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

        <div className="mt-8 space-y-1 text-xs text-ink-secondary">
          <p>Not an official KL University website. Your sign-in is kept encrypted in this browser.</p>
          <MadeBySunnyBadge />
        </div>
      </div>
    </main>
  );
};
