import React, { useEffect, useState } from "react";
import { ArrowRight, KeyRound, Play, RefreshCw, ShieldCheck, Sparkles } from "lucide-react";
import { api } from "@/lib/api";

interface LoginPageProps {
  onSuccess: (demo: boolean) => void;
}

export const LoginPage: React.FC<LoginPageProps> = ({ onSuccess }) => {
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
  const [savedUsername, setSavedUsername] = useState<string | null>(null);

  const loadCaptcha = async () => {
    setLoadingCaptcha(true);
    setError(null);
    try {
      const res = await api.initAuth();
      setCaptchaImg(res.captcha_image);
      setOcrAvailable(res.ocr_available);
    } catch {
      setCaptchaImg(null);
      setError("Live KLERP backend is offline or unreachable. Launch Demo Mode to explore immediately.");
    } finally {
      setLoadingCaptcha(false);
    }
  };

  useEffect(() => {
    void loadCaptcha();
    api.getSavedCreds().then((res) => {
      if (res.available && res.username) {
        setSavedUsername(res.username);
        setUsername((prev) => prev || res.username || "");
      }
    }).catch(() => {});
  }, []);

  const handleLoginWithTerminal = async () => {
    setSubmitting(true);
    setError(null);
    try {
      await api.login({
        use_saved_creds: true,
        auto_solve_captcha: true,
        remember_me: true,
      });
      onSuccess(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Terminal ERP auto-login failed. Please enter password manually.");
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
    try {
      await api.login({
        username: username.trim(),
        password,
        captcha: autoSolve ? undefined : captcha.trim().toLowerCase(),
        auto_solve_captcha: autoSolve,
        remember_me: rememberMe,
      });
      onSuccess(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Login failed");
      if (!autoSolve) {
        setCaptcha("");
        void loadCaptcha();
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0C0C0B] text-[#F3F1EC] flex items-center justify-center p-4 lg:p-10">
      <div className="grid w-full max-w-5xl grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left Brand Architectural Panel */}
        <div className="lg:col-span-7 flex flex-col justify-between rounded-2xl border border-[#262523] bg-[#141413] p-8 lg:p-10">
          <div>
            <div className="inline-flex items-center gap-2.5">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#D97736] text-[#0C0C0B] font-display font-bold text-base">
                EK
              </div>
              <div>
                <div className="font-display text-lg font-bold tracking-tight">EasyKLERP</div>
                <div className="text-xs text-[#9B968E]">KL University Stateless Academic Workspace</div>
              </div>
            </div>

            <h1 className="mt-8 font-display text-3xl lg:text-4xl font-bold leading-tight tracking-tight text-[#F3F1EC]">
              Every attendance weight, internal mark, and fee catalog — minus the ERP friction.
            </h1>
            <p className="mt-4 text-sm leading-relaxed text-[#9B968E] max-w-xl">
              Zero database. Encrypted HttpOnly session cookies stay in your browser, auto-detect
              your current Academic Year & Semester from your Admission Date, and compute exact
              L-T-P-S (100/100/50/25) + TCBR attendance instantly.
            </p>
          </div>

          <div className="mt-8 grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-xl border border-[#262523] bg-[#0C0C0B] p-4">
              <div className="font-mono text-xs text-[#D97736]">100 · 100 · 50 · 25</div>
              <div className="mt-1.5 text-xs font-medium text-[#F3F1EC]">3-Way TCBR Engine</div>
              <div className="mt-1 text-[11px] text-[#9B968E]">
                Official, All-TCBR & Raw views with bunk calculator.
              </div>
            </div>
            <div className="rounded-xl border border-[#262523] bg-[#0C0C0B] p-4">
              <div className="font-mono text-xs text-[#2F9E66]">100% STATELESS</div>
              <div className="mt-1.5 text-xs font-medium text-[#F3F1EC]">Auto-Relogin Proxy</div>
              <div className="mt-1 text-[11px] text-[#9B968E]">
                Optional ddddocr session recovery when KLERP times out.
              </div>
            </div>
            <div className="rounded-xl border border-[#262523] bg-[#0C0C0B] p-4">
              <div className="font-mono text-xs text-[#D99B26]">ALL PAY-* ITEMS</div>
              <div className="mt-1.5 text-xs font-medium text-[#F3F1EC]">Global Fee Catalog</div>
              <div className="mt-1 text-[11px] text-[#9B968E]">
                Searchable price list across every ERP fee dropdown.
              </div>
            </div>
          </div>
        </div>

        {/* Right Login Form Card */}
        <div className="lg:col-span-5 flex flex-col justify-between rounded-2xl border border-[#262523] bg-[#141413] p-6 lg:p-8">
          <div>
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xl font-semibold text-[#F3F1EC]">Sign in to KLERP</h2>
              <ShieldCheck className="h-5 w-5 text-[#2F9E66]" />
            </div>
            <p className="mt-1 text-xs text-[#9B968E]">
              Authenticates directly with newerp.kluniversity.in
            </p>

            {savedUsername && (
              <div className="mt-4 rounded-xl border border-[#2F9E66]/40 bg-[#2F9E66]/10 p-3 flex items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-semibold text-[#2F9E66] flex items-center gap-1.5">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Terminal ERP Account Detected
                  </div>
                  <div className="text-[11px] text-[#9B968E] mt-0.5">
                    ID: <span className="font-mono text-[#F3F1EC]">{savedUsername}</span> (saved in terminal)
                  </div>
                </div>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleLoginWithTerminal}
                  className="shrink-0 px-3 py-1.5 rounded-lg bg-[#2F9E66] text-[#0C0C0B] text-xs font-semibold hover:bg-[#3ec480] disabled:opacity-60 transition-colors shadow-sm"
                >
                  {submitting ? "Signing In..." : "1-Click Sign In"}
                </button>
              </div>
            )}

            {error && (
              <div className="mt-4 rounded-lg border border-[#D1493F]/40 bg-[#D1493F]/10 px-3.5 py-2.5 text-xs text-[#EC756C]">
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="mt-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#9B968E] mb-1.5">
                  University ID
                </label>
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="e.g. 2400030104"
                  className="w-full rounded-lg border border-[#262523] bg-[#0C0C0B] px-3.5 py-2.5 text-sm font-mono text-[#F3F1EC] placeholder-[#6E6A63] focus:border-[#D97736] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#9B968E] mb-1.5">
                  ERP Password
                </label>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your KLERP password"
                  className="w-full rounded-lg border border-[#262523] bg-[#0C0C0B] px-3.5 py-2.5 text-sm text-[#F3F1EC] placeholder-[#6E6A63] focus:border-[#D97736] focus:outline-none"
                />
              </div>

              {!autoSolve && (
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-medium text-[#9B968E]">Captcha Verification</label>
                    <button
                      type="button"
                      onClick={() => void loadCaptcha()}
                      disabled={loadingCaptcha}
                      className="inline-flex items-center gap-1 text-[11px] text-[#D97736] hover:text-[#E68748]"
                    >
                      <RefreshCw className={`h-3 w-3 ${loadingCaptcha ? "animate-spin" : ""}`} />
                      Refresh
                    </button>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <div className="h-11 w-36 shrink-0 overflow-hidden rounded-lg border border-[#262523] bg-[#F3F1EC] flex items-center justify-center">
                      {captchaImg ? (
                        <img
                          src={captchaImg}
                          alt="KLERP Captcha"
                          className="h-full w-full object-contain"
                        />
                      ) : (
                        <span className="text-[11px] font-mono text-[#6E6A63]">No captcha</span>
                      )}
                    </div>
                    <input
                      type="text"
                      value={captcha}
                      onChange={(e) => setCaptcha(e.target.value)}
                      placeholder="Code (lowercase)"
                      className="w-full rounded-lg border border-[#262523] bg-[#0C0C0B] px-3 py-2.5 text-sm font-mono lowercase text-[#F3F1EC] placeholder-[#6E6A63] focus:border-[#D97736] focus:outline-none"
                    />
                  </div>
                </div>
              )}

              <div className="space-y-2.5 pt-1">
                {ocrAvailable && (
                  <label className="flex items-center gap-2.5 cursor-pointer text-xs text-[#9B968E] hover:text-[#F3F1EC]">
                    <input
                      type="checkbox"
                      checked={autoSolve}
                      onChange={(e) => setAutoSolve(e.target.checked)}
                      className="h-4 w-4 rounded border-[#262523] bg-[#0C0C0B] accent-[#D97736]"
                    />
                    <span className="inline-flex items-center gap-1">
                      <Sparkles className="h-3.5 w-3.5 text-[#D97736]" />
                      Auto-solve captcha with ddddocr
                    </span>
                  </label>
                )}

                <label className="flex items-center gap-2.5 cursor-pointer text-xs text-[#9B968E] hover:text-[#F3F1EC]">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="h-4 w-4 rounded border-[#262523] bg-[#0C0C0B] accent-[#D97736]"
                  />
                  <span className="inline-flex items-center gap-1">
                    <KeyRound className="h-3.5 w-3.5 text-[#9B968E]" />
                    Keep me logged in (encrypted cookie auto-relogin)
                  </span>
                </label>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="mt-2 flex w-full items-center justify-center gap-2 rounded-lg bg-[#D97736] px-4 py-2.5 text-sm font-semibold text-[#0C0C0B] hover:bg-[#E68748] disabled:opacity-60 transition-colors"
              >
                <span>{submitting ? "Authenticating..." : "Sign In"}</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </form>
          </div>

          <div className="mt-6 pt-5 border-t border-[#262523]">
            <button
              type="button"
              onClick={() => onSuccess(true)}
              className="flex w-full items-center justify-center gap-2 rounded-lg border border-[#262523] bg-[#1C1B1A] px-4 py-2.5 text-xs font-semibold text-[#F3F1EC] hover:border-[#D97736]/60 transition-colors"
            >
              <Play className="h-3.5 w-3.5 text-[#D97736]" />
              <span>Launch Demo Mode (Full Sample KL Data)</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
