import crypto from "node:crypto";

const DAY_TTL_S = 7_776_000; // 90 days
const MONTH_TTL_S = 34_560_000; // 400 days
const ACTIVE_WINDOW_S = 900; // 15 minutes
const PAGES_TTL_S = 3_024_000; // 35 days
const SESSIONS_LIVE_KEY = "analytics:sessions:live";
const SESSIONS_LIVE_TTL_S = 3_600; // 1 hour
const MAX_TRAIL_ITEMS = 10;
const WRITE_TIMEOUT_MS = 1_500;
const ADMIN_COOKIE_NAME = "easyklerp_admin_session";
const ADMIN_SECRET_MIN_LEN = 12;

const ALLOWED_PAGES = new Set([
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

const PAGE_ALIASES: Record<string, string> = {
  dashboard: "home",
  hallticket: "hall-ticket",
};

const ALLOWED_MODES = new Set(["student", "demo", "guest"]);
const NON_EXPLORED_PAGES = new Set(["login", "demo", "home"]);
const BOT_UA_RE = /(bot|crawler|spider|headless|vercel-screenshot|uptime)/i;
const VID_RE = /^[A-Za-z0-9._:-]{1,64}$/;

// Exported helpers for parity testing
export function normalizePage(page: unknown): string | null {
  if (typeof page !== "string") return null;
  const raw = page.trim().toLowerCase();
  const mapped = PAGE_ALIASES[raw] ?? raw;
  return ALLOWED_PAGES.has(mapped) ? mapped : null;
}

export function normalizeMode(mode: unknown, page: string): string {
  const m = typeof mode === "string" ? mode.trim().toLowerCase() : "";
  if (ALLOWED_MODES.has(m)) return m;
  if (page === "login") return "guest";
  if (page === "demo") return "demo";
  return "student";
}

export function sanitizeTrail(trail: unknown, currentPage: string): string[] {
  const clean: string[] = [];
  if (Array.isArray(trail)) {
    for (const item of trail) {
      const slug = normalizePage(item);
      if (slug && (clean.length === 0 || clean[clean.length - 1] !== slug)) {
        clean.push(slug);
      }
    }
  }
  if (clean.length === 0 || clean[clean.length - 1] !== currentPage) {
    clean.push(currentPage);
  }
  return clean.slice(-MAX_TRAIL_ITEMS);
}

export function deriveSessionTag(vid: string, env: Record<string, string | undefined> = process.env): string {
  const pepper =
    (env.TELEGRAM_KEY_PEPPER ?? "").trim() ||
    (env.EASYKLERP_SECRET_KEY ?? "").trim() ||
    "easyklerp-analytics-default";
  // Must match Python's derive_student_key(f"vid:{vid.strip()}", pepper)[:4] (note .upper())
  const normalized = `vid:${vid.trim()}`.toUpperCase();
  return crypto.createHmac("sha256", pepper).update(normalized, "utf8").digest("hex").slice(0, 4);
}

function getCookie(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) return part.slice(idx + 1).trim();
  }
  return null;
}

function b64urlDecode(val: string): Buffer {
  const pad = "=".repeat((4 - (val.length % 4)) % 4);
  return Buffer.from((val + pad).replace(/-/g, "+").replace(/_/g, "/"), "base64");
}

function b64urlEncode(buf: Buffer): string {
  return buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function hasValidAdminSession(cookieHeader: string | undefined): boolean {
  const adminSecret = (process.env.ADMIN_SECRET ?? "").trim();
  if (adminSecret.length < ADMIN_SECRET_MIN_LEN) return false;
  const token = getCookie(cookieHeader, ADMIN_COOKIE_NAME);
  if (!token) return false;
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  const [payloadB64, sigB64] = parts;

  const explicit = (process.env.ADMIN_SESSION_SECRET ?? "").trim();
  const signingKey = explicit
    ? Buffer.from(explicit, "utf8")
    : crypto
        .createHmac("sha256", (process.env.EASYKLERP_SECRET_KEY ?? "").trim() || "easyklerp-admin")
        .update(adminSecret, "utf8")
        .digest();

  const expectedSig = b64urlEncode(
    crypto.createHmac("sha256", signingKey).update(payloadB64, "ascii").digest()
  );
  const a = Buffer.from(sigB64, "ascii");
  const b = Buffer.from(expectedSig, "ascii");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;

  try {
    const payload = JSON.parse(b64urlDecode(payloadB64).toString("utf8")) as {
      sub?: unknown;
      v?: unknown;
      exp?: unknown;
    };
    const now = Math.floor(Date.now() / 1000);
    return (
      payload &&
      payload.sub === "admin" &&
      payload.v === 1 &&
      typeof payload.exp === "number" &&
      now < Math.floor(payload.exp)
    );
  } catch {
    return false;
  }
}

function istParts(nowMs: number): { ts: number; day: string; month: string } {
  const ts = Math.floor(nowMs / 1000);
  // Shift UTC by +05:30 to extract IST calendar date/month without Intl overhead
  const ist = new Date((ts + 5 * 3600 + 30 * 60) * 1000);
  const y = ist.getUTCFullYear();
  const m = String(ist.getUTCMonth() + 1).padStart(2, "0");
  const d = String(ist.getUTCDate()).padStart(2, "0");
  return { ts, day: `${y}-${m}-${d}`, month: `${y}-${m}` };
}

interface NodeReq {
  method?: string;
  headers?: Record<string, string | string[] | undefined>;
  body?: unknown;
  on?: (event: string, listener: (chunk: unknown) => void) => void;
}

interface NodeRes {
  statusCode: number;
  end: (data?: string) => void;
}

async function readJsonBody(req: NodeReq): Promise<Record<string, unknown> | null> {
  if (req.body && typeof req.body === "object") {
    return req.body as Record<string, unknown>;
  }
  if (typeof req.body === "string") {
    try {
      const parsed = JSON.parse(req.body);
      return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  }
  if (typeof req.on !== "function") return null;
  const chunks: Buffer[] = [];
  await new Promise<void>((resolve) => {
    req.on!("data", (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(String(c))));
    req.on!("end", () => resolve());
    req.on!("error", () => resolve());
  });
  if (chunks.length === 0) return null;
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export default async function handler(req: NodeReq, res: NodeRes): Promise<void> {
  if ((req.method ?? "").toUpperCase() !== "POST") {
    res.statusCode = 204;
    res.end();
    return;
  }

  try {
    const hdr = (name: string): string | undefined => {
      const v = req.headers?.[name];
      return Array.isArray(v) ? v[0] : v;
    };

    const ua = hdr("user-agent") ?? "";
    if (ua && BOT_UA_RE.test(ua)) {
      res.statusCode = 204;
      res.end();
      return;
    }

    if (hasValidAdminSession(hdr("cookie"))) {
      res.statusCode = 204;
      res.end();
      return;
    }

    const body = await readJsonBody(req);
    const vid = typeof body?.vid === "string" ? body.vid.trim() : "";
    if (!vid || !VID_RE.test(vid)) {
      res.statusCode = 204;
      res.end();
      return;
    }

    const safePage = normalizePage(body?.page ?? body?.view);
    if (!safePage) {
      res.statusCode = 204;
      res.end();
      return;
    }

    const redisUrl = (
      (process.env.UPSTASH_REDIS_REST_URL ?? "").trim() ||
      (process.env.KV_REST_API_URL ?? "").trim()
    ).replace(/\/+$/, "");
    const redisToken =
      (process.env.UPSTASH_REDIS_REST_TOKEN ?? "").trim() ||
      (process.env.KV_REST_API_TOKEN ?? "").trim();
    if (!redisUrl || !redisToken) {
      res.statusCode = 204;
      res.end();
      return;
    }

    const safeMode = normalizeMode(body?.mode, safePage);
    const safeTrail = sanitizeTrail(body?.trail, safePage);
    const safeDevice =
      typeof body?.device === "string" && body.device.trim().toLowerCase() === "mobile"
        ? "mobile"
        : "desktop";
    const { ts, day, month } = istParts(Date.now());
    const tag = deriveSessionTag(vid);
    const sessionPayload = JSON.stringify({
      tag,
      mode: safeMode,
      current: safePage,
      trail: safeTrail,
      lastSeen: ts,
    });

    const commands: (string | number)[][] = [
      ["PFADD", "analytics:hll:visitors:all", vid],
      ["PFADD", `analytics:hll:visitors:day:${day}`, vid],
      ["EXPIRE", `analytics:hll:visitors:day:${day}`, DAY_TTL_S],
      ["PFADD", `analytics:hll:visitors:month:${month}`, vid],
      ["EXPIRE", `analytics:hll:visitors:month:${month}`, MONTH_TTL_S],
      ["INCR", "analytics:pv:all"],
      ["INCR", `analytics:pv:day:${day}`],
      ["EXPIRE", `analytics:pv:day:${day}`, DAY_TTL_S],
      ["HINCRBY", `analytics:views:day:${day}`, safePage, 1],
      ["EXPIRE", `analytics:views:day:${day}`, DAY_TTL_S],
      ["HINCRBY", "analytics:views:all", safePage, 1],
      ["HINCRBY", `analytics:pages:day:${day}`, safePage, 1],
      ["EXPIRE", `analytics:pages:day:${day}`, PAGES_TTL_S],
      ["HINCRBY", `analytics:device:day:${day}`, safeDevice, 1],
      ["EXPIRE", `analytics:device:day:${day}`, DAY_TTL_S],
      ["ZADD", "analytics:active", ts, vid],
      ["ZREMRANGEBYSCORE", "analytics:active", "-inf", ts - ACTIVE_WINDOW_S],
      ["HSET", SESSIONS_LIVE_KEY, tag, sessionPayload],
      ["EXPIRE", SESSIONS_LIVE_KEY, SESSIONS_LIVE_TTL_S],
    ];

    if (safeMode === "student") {
      commands.push(
        ["PFADD", `analytics:hll:student_active:day:${day}`, vid],
        ["EXPIRE", `analytics:hll:student_active:day:${day}`, PAGES_TTL_S]
      );
      if (!NON_EXPLORED_PAGES.has(safePage)) {
        commands.push(
          ["PFADD", `analytics:hll:student_explored:day:${day}`, vid],
          ["EXPIRE", `analytics:hll:student_explored:day:${day}`, PAGES_TTL_S]
        );
      }
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), WRITE_TIMEOUT_MS);
    try {
      await fetch(`${redisUrl}/pipeline`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${redisToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(commands),
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
  } catch {
    // Fail open: telemetry must never surface errors to students
  }

  res.statusCode = 204;
  res.end();
}
