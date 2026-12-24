const VID_STORAGE_KEY = "easyklerp_vid";
const DEDUP_WINDOW_MS = 30_000;
export const HEARTBEAT_INTERVAL_MS = 5 * 60 * 1000;

export const ALLOWED_TELEMETRY_VIEWS = new Set([
  "login",
  "dashboard",
  "attendance",
  "timetable",
  "courses",
  "cgpa",
  "exams",
  "fees",
  "profile",
  "counselling",
  "hallticket",
  "library",
  "demo",
  "other",
]);

let lastSentView = "";
let lastSentAt = 0;

export function resetTelemetryDedup(): void {
  lastSentView = "";
  lastSentAt = 0;
}

export function isAdminPath(pathname?: string): boolean {
  const path =
    pathname ?? (typeof window !== "undefined" ? window.location.pathname : "");
  return path === "/admin" || path.startsWith("/admin/");
}

export function filterVercelAnalyticsEvent<T extends { url: string }>(
  event: T
): T | null {
  if (!event || typeof event.url !== "string") return null;
  try {
    const parsed = new URL(event.url, "https://easyklerp.vercel.app");
    if (isAdminPath(parsed.pathname)) {
      return null;
    }
    parsed.search = "";
    parsed.hash = "";
    return { ...event, url: parsed.toString() };
  } catch {
    if (event.url.startsWith("/admin")) {
      return null;
    }
    const clean = event.url.split("?")[0].split("#")[0];
    return { ...event, url: clean };
  }
}

function generateFallbackId(): string {
  const rand = Math.random().toString(36).slice(2, 12);
  const ts = Date.now().toString(36);
  return `v_${ts}_${rand}`;
}

export function getOrCreateVisitorId(): string {
  try {
    const existing = localStorage.getItem(VID_STORAGE_KEY);
    if (existing && /^[A-Za-z0-9._:-]{1,64}$/.test(existing)) {
      return existing;
    }
    const created =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : generateFallbackId();
    localStorage.setItem(VID_STORAGE_KEY, created);
    return created;
  } catch {
    return generateFallbackId();
  }
}

export function detectDeviceType(): "mobile" | "desktop" {
  if (typeof window === "undefined") return "desktop";
  if (typeof window.innerWidth === "number" && window.innerWidth < 768) {
    return "mobile";
  }
  const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
  if (/Mobi|Android|iPhone|iPad|iPod/i.test(ua)) {
    return "mobile";
  }
  return "desktop";
}

export function sendTelemetryBeacon(
  rawView: string,
  opts?: {
    force?: boolean;
    nowMs?: number;
    pathname?: string;
    fetchFn?: typeof fetch;
  }
): boolean {
  if (isAdminPath(opts?.pathname)) {
    return false;
  }

  const normalized = rawView.trim().toLowerCase();
  const view = ALLOWED_TELEMETRY_VIEWS.has(normalized) ? normalized : "other";
  const now = opts?.nowMs ?? Date.now();

  if (
    !opts?.force &&
    view === lastSentView &&
    now - lastSentAt < DEDUP_WINDOW_MS
  ) {
    return false;
  }

  lastSentView = view;
  lastSentAt = now;

  const vid = getOrCreateVisitorId();
  const device = detectDeviceType();
  const fetcher =
    opts?.fetchFn ?? (typeof fetch !== "undefined" ? fetch : undefined);
  if (!fetcher) return false;

  try {
    void fetcher("/api/t", {
      method: "POST",
      credentials: "include",
      keepalive: true,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ vid, view, device }),
    }).catch(() => {
      // Silently swallow telemetry failures so ERP health UI is never triggered
    });
    return true;
  } catch {
    return false;
  }
}
