const VID_STORAGE_KEY = "easyklerp_vid";
const TRAIL_STORAGE_KEY = "easyklerp_session_trail";
const DEDUP_WINDOW_MS = 10_000;
export const MAX_TRAIL_LENGTH = 10;

export type TelemetryMode = "student" | "demo" | "guest";

export const ALLOWED_TELEMETRY_PAGES = new Set([
  "login",
  "demo",
  "home",
  "attendance",
  "timetable",
  "cgpa",
  "courses",
  "exams",
  "hall-ticket",
  "fees",
  "library",
  "counselling",
  "profile",
]);

const ROUTE_TO_PAGE_SLUG: Record<string, string> = {
  dashboard: "home",
  hallticket: "hall-ticket",
};

let lastSentKey = "";
let lastSentAt = 0;

export function resetTelemetryDedup(): void {
  lastSentKey = "";
  lastSentAt = 0;
}

export function normalizeTelemetryPage(rawPage: string): string | null {
  const lowered = (rawPage || "").trim().toLowerCase();
  const mapped = ROUTE_TO_PAGE_SLUG[lowered] || lowered;
  return ALLOWED_TELEMETRY_PAGES.has(mapped) ? mapped : null;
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

export function getSessionTrail(): string[] {
  try {
    const raw = sessionStorage.getItem(TRAIL_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((p) => (typeof p === "string" ? normalizeTelemetryPage(p) : null))
      .filter((p): p is string => p !== null)
      .slice(-MAX_TRAIL_LENGTH);
  } catch {
    return [];
  }
}

export function appendSessionTrail(page: string): string[] {
  const slug = normalizeTelemetryPage(page);
  const current = getSessionTrail();
  if (!slug) return current;
  if (current[current.length - 1] === slug) {
    return current;
  }
  const next = [...current, slug].slice(-MAX_TRAIL_LENGTH);
  try {
    sessionStorage.setItem(TRAIL_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
  return next;
}

export function clearSessionTrail(): void {
  try {
    sessionStorage.removeItem(TRAIL_STORAGE_KEY);
  } catch {
    // Ignore storage errors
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
  rawPage: string,
  opts?: {
    mode?: TelemetryMode;
    force?: boolean;
    nowMs?: number;
    pathname?: string;
    fetchFn?: typeof fetch;
  }
): boolean {
  if (isAdminPath(opts?.pathname)) {
    return false;
  }

  const page = normalizeTelemetryPage(rawPage);
  if (!page) {
    return false;
  }

  const mode: TelemetryMode =
    opts?.mode ||
    (page === "login" ? "guest" : page === "demo" ? "demo" : "student");
  const dedupKey = `${page}|${mode}`;
  const now = opts?.nowMs ?? Date.now();

  if (
    !opts?.force &&
    dedupKey === lastSentKey &&
    now - lastSentAt < DEDUP_WINDOW_MS
  ) {
    return false;
  }

  lastSentKey = dedupKey;
  lastSentAt = now;

  const trail = appendSessionTrail(page);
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
      body: JSON.stringify({ vid, page, mode, trail, device }),
    }).catch(() => {
      // Silently swallow telemetry failures so ERP health UI is never triggered
    });
    return true;
  } catch {
    return false;
  }
}
