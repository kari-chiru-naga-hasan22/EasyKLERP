import React, { useCallback, useEffect, useState } from "react";
import { formatRelativeTime } from "@/lib/cache";
import { telegram, type TelegramLink, type TelegramSnapshot, type TelegramStatus } from "@/lib/telegram";
import { copyToClipboard } from "@/lib/whatsappCopy";
import { Button, buttonClass, Dialog, Notice } from "./ui";

interface TelegramAlertsModalProps {
  onClose: () => void;
  /** Null until complete, fresh data of the running semester has been loaded. */
  snapshot: TelegramSnapshot | null;
  isDemo: boolean;
}

export const TelegramAlertsModal: React.FC<TelegramAlertsModalProps> = ({ onClose, snapshot, isDemo }) => {
  const [status, setStatus] = useState<TelegramStatus | null>(null);
  const [link, setLink] = useState<TelegramLink | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const refresh = useCallback(async () => {
    if (isDemo) return;
    try {
      const next = await telegram.status();
      setStatus(next);
      if (next.connected) setLink(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Telegram could not be reached. Try again.");
    }
  }, [isDemo]);

  useEffect(() => {
    void refresh();
    // Back from Telegram: see whether the chat is connected now
    const onFocus = () => void refresh();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [refresh]);

  useEffect(() => {
    if (!link) return;
    const poll = window.setInterval(() => void refresh(), 4000);
    const expiry = window.setTimeout(() => setLink(null), link.expires_in_seconds * 1000);
    return () => {
      window.clearInterval(poll);
      window.clearTimeout(expiry);
    };
  }, [link, refresh]);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Telegram could not be reached. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog title="Telegram alerts" size="sm" onClose={onClose}>
      <div className="space-y-4 text-sm">
        <p className="text-ink-secondary">
          Around 8:30 PM, before each class day, the bot sends you tomorrow&apos;s classes and which ones you can miss.
        </p>

        {isDemo ? (
          <Notice>Sign in with your ERP account to connect Telegram.</Notice>
        ) : !status ? (
          !error && <p className="text-ink-muted">Checking your connection</p>
        ) : !status.configured ? (
          <Notice>Telegram alerts are not set up on this server yet.</Notice>
        ) : status.connected ? (
          <>
            <Notice title={status.paused ? "Connected, but paused" : "Connected"}>
              {status.paused
                ? "Send /unmute to the bot to get messages again."
                : `The bot knows your attendance from ${formatRelativeTime(status.synced_at).toLowerCase()}. Open EasyKLERP now and then to keep it up to date.`}
            </Notice>
            <Button
              look="danger"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await telegram.disconnect();
                  await refresh();
                })
              }
            >
              Disconnect and delete my data
            </Button>
          </>
        ) : link ? (
          <>
            <a href={link.url} target="_blank" rel="noopener noreferrer" className={buttonClass("primary", "w-full")}>
              Open Telegram and press Start
            </a>
            <div>
              <p className="text-ink-secondary">
                If nothing happens, send this to @{link.bot_username} yourself. It works for 10 minutes.
              </p>
              <div className="mt-2 flex items-center gap-2">
                <code className="min-w-0 flex-1 truncate rounded-lg bg-surface-2 px-3 py-2.5 font-sans">
                  {link.command}
                </code>
                <Button onClick={async () => setCopied(await copyToClipboard(link.command))}>
                  {copied ? "Copied" : "Copy"}
                </Button>
              </div>
            </div>
          </>
        ) : (
          <>
            <Button
              look="primary"
              className="w-full"
              disabled={busy || !snapshot}
              onClick={() =>
                void run(async () => {
                  if (snapshot) setLink(await telegram.link(snapshot));
                })
              }
            >
              {snapshot ? "Connect Telegram" : "Waiting for your attendance"}
            </Button>
            <p className="text-ink-secondary">
              This stores your attendance and timetable on the server. Your ERP password is never sent to Telegram.
            </p>
          </>
        )}
        {error && <Notice tone="danger">{error}</Notice>}
      </div>
    </Dialog>
  );
};
