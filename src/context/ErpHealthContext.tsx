import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  ApiError,
  probeKlerpHealth,
  subscribeErpHealthEvents,
  type ErpHealthStatus,
  type KlerpProbeResult,
} from "@/lib/api";

interface ErpHealthContextValue {
  status: ErpHealthStatus;
  latencyMs: number | null;
  retryAfterS: number | null;
  slowPending: boolean;
  lastError: ApiError | null;
  dismissed: boolean;
  retrying: boolean;
  dismissBanner: () => void;
  clearOutage: () => void;
  checkKlerpHealth: (force?: boolean) => Promise<KlerpProbeResult | null>;
  setRetryHandler: (fn: (() => Promise<void> | void) | null) => void;
  triggerRetry: () => Promise<void>;
}

const ErpHealthContext = createContext<ErpHealthContextValue>({
  status: "ok",
  latencyMs: null,
  retryAfterS: null,
  slowPending: false,
  lastError: null,
  dismissed: false,
  retrying: false,
  dismissBanner: () => {},
  clearOutage: () => {},
  checkKlerpHealth: async () => null,
  setRetryHandler: () => {},
  triggerRetry: async () => {},
});

export const ErpHealthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [status, setStatus] = useState<ErpHealthStatus>(() =>
    typeof navigator !== "undefined" && navigator.onLine === false ? "offline" : "ok"
  );
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [retryAfterS, setRetryAfterS] = useState<number | null>(null);
  const [slowPending, setSlowPending] = useState(false);
  const [lastError, setLastError] = useState<ApiError | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [retrying, setRetrying] = useState(false);

  const retryHandlerRef = useRef<(() => Promise<void> | void) | null>(null);

  const setRetryHandler = useCallback((fn: (() => Promise<void> | void) | null) => {
    retryHandlerRef.current = fn;
  }, []);

  const dismissBanner = useCallback(() => setDismissed(true), []);

  const clearOutage = useCallback(() => {
    setStatus(typeof navigator !== "undefined" && navigator.onLine === false ? "offline" : "ok");
    setLastError(null);
    setDismissed(false);
  }, []);

  const checkKlerpHealth = useCallback(async (force = false) => {
    return probeKlerpHealth(force);
  }, []);

  const triggerRetry = useCallback(async () => {
    if (retrying) return;
    setRetrying(true);
    try {
      if (retryHandlerRef.current) {
        await retryHandlerRef.current();
      } else {
        await probeKlerpHealth(true);
      }
    } finally {
      setRetrying(false);
    }
  }, [retrying]);

  useEffect(() => {
    return subscribeErpHealthEvents((ev) => {
      if (ev.slowPending !== undefined) {
        setSlowPending(ev.slowPending);
      }
      if (ev.latencyMs !== undefined) {
        setLatencyMs(ev.latencyMs);
      }
      if (ev.retryAfterS !== undefined) {
        setRetryAfterS(ev.retryAfterS);
      }
      if (ev.status) {
        setStatus(ev.status);
        if (ev.status === "down" || ev.status === "offline") {
          setDismissed(false);
        }
        if (ev.status === "ok") {
          setLastError(null);
          setDismissed(false);
        }
      }
      if (ev.error !== undefined) {
        setLastError(ev.error);
        if (ev.error) {
          setDismissed(false);
        }
      }
    });
  }, []);

  useEffect(() => {
    const onOffline = () => {
      setStatus("offline");
      setDismissed(false);
    };
    const onOnline = () => {
      setStatus("ok");
      setLastError(null);
      setDismissed(false);
      if (retryHandlerRef.current) {
        void retryHandlerRef.current();
      }
    };
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);
    return () => {
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
    };
  }, []);

  return (
    <ErpHealthContext.Provider
      value={{
        status,
        latencyMs,
        retryAfterS,
        slowPending,
        lastError,
        dismissed,
        retrying,
        dismissBanner,
        clearOutage,
        checkKlerpHealth,
        setRetryHandler,
        triggerRetry,
      }}
    >
      {children}
    </ErpHealthContext.Provider>
  );
};

export function useErpHealth(): ErpHealthContextValue {
  return useContext(ErpHealthContext);
}
