import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Bell,
  Check,
  Copy,
  Loader2,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import { copyToClipboard } from "@/lib/whatsappCopy";

export interface TelegramLinkPayload {
  deep_link_url: string;
  tg_app_url: string;
  start_command: string;
  bot_username: string;
  expires_in_seconds: number;
}

interface TelegramAlertsModalProps {
  isOpen: boolean;
  onClose: () => void;
  isOnline: boolean;
  onRequestLink: () => Promise<TelegramLinkPayload | string | null>;
}

const TOKEN_REUSE_BUFFER_MS = 15_000;

export const TelegramAlertsModal: React.FC<TelegramAlertsModalProps> = ({
  isOpen,
  onClose,
  isOnline,
  onRequestLink,
}) => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [link, setLink] = useState<TelegramLinkPayload | null>(null);
  const [copied, setCopied] = useState(false);

  const cachedRef = useRef<{ payload: TelegramLinkPayload; expiresAtMs: number } | null>(null);
  const inFlightRef = useRef(false);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const lastFocusedRef = useRef<HTMLElement | null>(null);

  const fetchLink = useCallback(
    async (force = false) => {
      if (inFlightRef.current) return;

      const cached = cachedRef.current;
      if (!force && cached && Date.now() < cached.expiresAtMs - TOKEN_REUSE_BUFFER_MS) {
        setLink(cached.payload);
        setError(null);
        return;
      }

      if (!isOnline) {
        setError("You're offline. Reconnect to generate a Telegram link.");
        return;
      }

      inFlightRef.current = true;
      setLoading(true);
      setError(null);
      setCopied(false);

      try {
        const result = await onRequestLink();
        if (typeof result === "string" && result) {
          setError(result);
        } else if (result && typeof result === "object" && result.tg_app_url) {
          const ttlMs = Math.max(60, Number(result.expires_in_seconds || 600)) * 1000;
          cachedRef.current = {
            payload: result,
            expiresAtMs: Date.now() + ttlMs,
          };
          setLink(result);
        } else {
          setError("Could not generate a Telegram link. Please try again.");
        }
      } catch {
        setError("Could not reach Telegram alerts service.");
      } finally {
        inFlightRef.current = false;
        setLoading(false);
      }
    },
    [isOnline, onRequestLink]
  );

  // Trigger silent background token fetch when modal opens
  useEffect(() => {
    if (!isOpen) return;
    void fetchLink(false);
  }, [isOpen, fetchLink]);

  // Escape, focus restoration, and simple focus trap
  useEffect(() => {
    if (!isOpen) return;
    lastFocusedRef.current = document.activeElement as HTMLElement | null;
    closeBtnRef.current?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key !== "Tab" || !dialogRef.current) return;

      const focusables = dialogRef.current.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'
      );
      if (focusables.length === 0) return;

      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      lastFocusedRef.current?.focus?.();
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const botUsername = link?.bot_username || "EasyKLERPBot";

  const handleCopy = async () => {
    if (!link?.start_command) return;
    const ok = await copyToClipboard(link.start_command);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tg-alerts-title"
        className="w-full sm:max-w-md max-h-[90dvh] flex flex-col rounded-t-2xl sm:rounded-2xl border border-hairline-strong bg-surface-1 text-ink-primary shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-5 pt-5 pb-3 border-b border-hairline shrink-0">
          <div className="flex items-start gap-3 min-w-0">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-emerald/30 bg-emerald/10 text-emerald">
              <Bell className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h2
                id="tg-alerts-title"
                className="text-base font-semibold tracking-tight text-ink-primary"
              >
                Telegram Attendance Alerts
              </h2>
              <p className="mt-0.5 text-xs leading-relaxed text-ink-secondary">
                A quick heads-up before skipping a class costs ₹500 or risks detention.
              </p>
            </div>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="Close Telegram Attendance Alerts"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-transparent text-ink-muted hover:border-hairline hover:bg-surface-2 hover:text-ink-primary transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="overflow-y-auto px-5 py-4 space-y-4">
          {/* Section 1: What you get */}
          <section className="space-y-2">
            <h3 className="flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
              <Sparkles className="h-3 w-3 text-emerald" />
              <span>What you get</span>
            </h3>
            <ul className="space-y-2 rounded-xl border border-hairline bg-canvas/50 p-3 text-xs leading-relaxed text-ink-secondary">
              <li className="flex items-start gap-2">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald" />
                <span>
                  <strong className="font-semibold text-ink-primary">8:30 PM nightly check</strong>{" "}
                  — Flags tomorrow&apos;s risky periods that drop you below 85% (₹500 condonation) or 75% (detention) using exact KL LTPS weights.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald" />
                <span>
                  <strong className="font-semibold text-ink-primary">No spam</strong> — Stays completely silent on Sundays and safe days.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald" />
                <span>
                  <strong className="font-semibold text-ink-primary">On-demand bot</strong> — Use{" "}
                  <code className="font-mono text-[11px] text-ink-primary">/tomorrow</code>,{" "}
                  <code className="font-mono text-[11px] text-ink-primary">/status</code>,{" "}
                  <code className="font-mono text-[11px] text-ink-primary">/mute</code>, or{" "}
                  <code className="font-mono text-[11px] text-ink-primary">/stop</code> anytime in Telegram.
                </span>
              </li>
            </ul>
          </section>

          {/* Section 2: Privacy & how it works */}
          <section className="space-y-2">
            <h3 className="flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
              <ShieldCheck className="h-3 w-3 text-emerald" />
              <span>Privacy &amp; how it works</span>
            </h3>
            <ul className="space-y-2 rounded-xl border border-hairline bg-canvas/50 p-3 text-xs leading-relaxed text-ink-secondary">
              <li className="flex items-start gap-2">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-ink-muted" />
                <span>
                  <strong className="font-semibold text-ink-primary">Zero passwords stored</strong>{" "}
                  — Only your attendance counts &amp; weekly timetable snapshot are used (ID is hashed).
                </span>
              </li>
              <li className="flex items-start gap-2">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-ink-muted" />
                <span>
                  <strong className="font-semibold text-ink-primary">Auto-updates</strong> — Opening EasyKLERP refreshes your snapshot silently. Send{" "}
                  <code className="font-mono text-[11px] text-ink-primary">/stop</code> anytime to delete all saved data.
                </span>
              </li>
            </ul>
          </section>

          {/* Error Banner with Retry */}
          {error && (
            <div className="flex items-start justify-between gap-3 rounded-xl border border-status-danger/35 bg-status-danger/10 p-3 text-xs text-status-danger">
              <p className="leading-snug">{error}</p>
              <button
                type="button"
                onClick={() => void fetchLink(true)}
                className="inline-flex shrink-0 items-center gap-1 rounded-md border border-status-danger/40 bg-surface-1 px-2.5 py-1 text-[11px] font-medium text-ink-primary hover:bg-surface-2 transition-colors"
              >
                <RefreshCw className="h-3 w-3" />
                <span>Retry</span>
              </button>
            </div>
          )}

          {/* Mini 2-step cue + Primary CTA */}
          <div className="space-y-2.5 pt-1">
            <p className="text-center text-[11px] font-medium text-ink-secondary">
              1. Tap <span className="text-ink-primary">Open in Telegram App</span> below &rarr; 2. Tap{" "}
              <span className="text-ink-primary">Start</span> in Telegram.
            </p>

            {link && !loading ? (
              <a
                href={link.tg_app_url}
                className="flex w-full min-h-[44px] items-center justify-center gap-2 rounded-xl bg-emerald px-4 py-2.5 text-sm font-semibold text-canvas hover:opacity-90 active:scale-[0.99] transition-all"
              >
                <Send className="h-4 w-4" />
                <span>Open in Telegram App</span>
              </a>
            ) : (
              <button
                type="button"
                disabled
                className="flex w-full min-h-[44px] items-center justify-center gap-2 rounded-xl bg-emerald/70 px-4 py-2.5 text-sm font-semibold text-canvas cursor-wait"
              >
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Preparing link…</span>
                  </>
                ) : (
                  <>
                    <Send className="h-4 w-4" />
                    <span>Open in Telegram App</span>
                  </>
                )}
              </button>
            )}
          </div>

          {/* Secondary compact manual fallback */}
          {link && (
            <div className="rounded-xl border border-hairline bg-canvas/60 p-3 space-y-2">
              <p className="text-[11px] leading-snug text-ink-secondary">
                On a laptop without Telegram Desktop? Open{" "}
                <span className="font-mono font-semibold text-ink-primary">@{botUsername}</span> on
                your phone and send:
              </p>
              <div className="flex items-center gap-2">
                <code className="flex-1 truncate rounded-lg border border-hairline bg-surface-2 px-2.5 py-2 font-mono text-[11px] text-ink-primary select-all">
                  {link.start_command}
                </code>
                <button
                  type="button"
                  onClick={() => void handleCopy()}
                  className="inline-flex shrink-0 min-h-[34px] items-center gap-1 rounded-lg border border-hairline bg-surface-1 px-3 py-1.5 text-[11px] font-medium text-ink-primary hover:border-emerald/50 transition-colors"
                >
                  {copied ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald" />
                      <span>Copied ✓</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>
              <p className="text-[10px] text-ink-muted">One-time link · expires in 10 mins</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
