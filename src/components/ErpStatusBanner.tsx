import React from "react";
import { X } from "lucide-react";
import { useErpHealth } from "@/context/ErpHealthContext";
import { formatRelativeTime } from "@/lib/cache";
import { IconButton } from "./ui";

/** One line under the header while the ERP or the connection has a problem. */
export const ErpStatusBanner: React.FC<{ lastSynced: string | null }> = ({ lastSynced }) => {
  const { status, lastError, dismissed, retrying, dismissBanner, triggerRetry } = useErpHealth();
  const unreachable = lastError?.errorCode === "EASYKLERP_UNREACHABLE";
  if (status === "ok" && !unreachable) return null;
  if (dismissed && status !== "offline") return null;

  const saved = lastSynced ? ` You see data from ${formatRelativeTime(lastSynced).toLowerCase()}.` : "";
  const text =
    status === "offline"
      ? `You are offline.${saved}`
      : status === "slow"
        ? "The university ERP is slow right now."
        : status === "down"
          ? `The university ERP is not answering.${saved}`
          : "EasyKLERP cannot be reached right now.";

  return (
    <div
      role="status"
      className="no-print flex items-center gap-3 border-b border-status-warn/40 bg-status-warn/10 pl-4 pr-1 text-sm md:pl-6"
    >
      <p className="min-w-0 flex-1 py-2">
        {text}{" "}
        {(status === "down" || (status === "ok" && unreachable)) && (
          <button type="button" className="font-medium underline" disabled={retrying} onClick={() => void triggerRetry()}>
            {retrying ? "Trying" : "Try again"}
          </button>
        )}
      </p>
      {status !== "offline" && (
        <IconButton label="Dismiss" onClick={dismissBanner}>
          <X className="h-4 w-4" />
        </IconButton>
      )}
    </div>
  );
};
