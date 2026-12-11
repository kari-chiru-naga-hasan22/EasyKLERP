import React from "react";
import { AlertTriangle, ExternalLink, RefreshCw, WifiOff, X } from "lucide-react";
import { useErpHealth } from "@/context/ErpHealthContext";
import { formatRelativeTime } from "@/lib/cache";

interface ErpStatusBannerProps {
  lastSynced: string | null;
}

const OFFICIAL_ERP_URL = "https://newerp.kluniversity.in";

export const ErpStatusBanner: React.FC<ErpStatusBannerProps> = ({ lastSynced }) => {
  const {
    status,
    latencyMs,
    lastError,
    dismissed,
    retrying,
    dismissBanner,
    triggerRetry,
  } = useErpHealth();

  const isEasyKlerpUnreachable = lastError?.errorCode === "EASYKLERP_UNREACHABLE";
  if (status === "ok" && !isEasyKlerpUnreachable) return null;
  if (dismissed && status !== "offline") return null;

  const syncedLabel = lastSynced ? formatRelativeTime(lastSynced) : "earlier";

  if (status === "offline") {
    return (
      <div
        role="status"
        className="no-print flex flex-wrap items-center justify-between gap-2 border-b border-brass/35 bg-brass/15 px-3.5 sm:px-5 py-2 text-xs font-mono text-brass"
      >
        <div className="flex items-center gap-2 min-w-0">
          <WifiOff className="h-3.5 w-3.5 shrink-0" />
          <span className="leading-snug">
            You&apos;re offline — showing cached data from {syncedLabel}. Will reconnect automatically.
          </span>
        </div>
      </div>
    );
  }

  if (isEasyKlerpUnreachable && status === "ok") {
    return (
      <div
        role="alert"
        className="no-print flex flex-wrap items-center justify-between gap-2 border-b border-status-danger/35 bg-status-danger/10 px-3.5 sm:px-5 py-2 text-xs font-mono text-status-danger"
      >
        <div className="flex items-center gap-2 min-w-0">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          <span className="leading-snug">
            Unable to reach EasyKLERP right now. Please try again in a moment.
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void triggerRetry()}
            disabled={retrying}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-status-danger/40 bg-surface-1 px-2.5 py-1 text-[11px] font-semibold text-status-danger hover:bg-surface-2 disabled:opacity-50"
          >
            <RefreshCw className={`h-3 w-3 ${retrying ? "animate-spin" : ""}`} />
            <span>{retrying ? "Retrying..." : "Retry"}</span>
          </button>
          <button
            type="button"
            onClick={dismissBanner}
            aria-label="Dismiss status notice"
            className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg text-ink-muted hover:text-ink-primary"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    );
  }

  if (status === "slow") {
    return (
      <div
        role="status"
        className="no-print flex flex-wrap items-center justify-between gap-2 border-b border-brass/30 bg-brass/10 px-3.5 sm:px-5 py-1.5 text-xs font-mono text-brass"
      >
        <div className="flex items-center gap-2 min-w-0">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          <span className="leading-snug">
            Official KL ERP is responding slowly right now
            {latencyMs ? ` (${(latencyMs / 1000).toFixed(1)}s)` : ""}.
          </span>
        </div>
        <button
          type="button"
          onClick={dismissBanner}
          aria-label="Dismiss slow ERP notice"
          className="inline-flex min-h-[32px] min-w-[32px] items-center justify-center rounded-md text-brass/80 hover:text-brass"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  }

  // status === "down"
  return (
    <div
      role="alert"
      className="no-print flex flex-wrap items-center justify-between gap-2 border-b border-brass/40 bg-brass/15 px-3.5 sm:px-5 py-2 text-xs font-mono text-brass"
    >
      <div className="flex items-center gap-2 min-w-0 flex-1">
        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
        <span className="leading-snug">
          Official KL ERP is slow or unreachable right now — showing your last synced data from{" "}
          {syncedLabel}.
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={() => void triggerRetry()}
          disabled={retrying}
          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-brass/50 bg-surface-1 px-2.5 py-1 text-[11px] font-semibold text-ink-primary hover:border-brass disabled:opacity-50"
        >
          <RefreshCw className={`h-3 w-3 ${retrying ? "animate-spin" : ""}`} />
          <span>{retrying ? "Retrying..." : "Retry"}</span>
        </button>
        <a
          href={OFFICIAL_ERP_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-hairline bg-surface-1 px-2.5 py-1 text-[11px] font-medium text-ink-secondary hover:text-ink-primary"
        >
          <span>Check Official ERP</span>
          <ExternalLink className="h-3 w-3" />
        </a>
        <button
          type="button"
          onClick={dismissBanner}
          aria-label="Dismiss ERP outage banner"
          className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg text-ink-muted hover:text-ink-primary"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
};
