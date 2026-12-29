import telemetryHandler from "./_telemetry.js";
import { deriveStudentKey, fernetDecryptJson } from "./_fernet.js";

const KLERP_PROBE_URL = "https://newerp.kluniversity.in/index.php?r=site%2Flogin";
const KLERP_PROBE_TTL_MS = 25_000;
const KLERP_FORCE_COOLDOWN_MS = 5_000;
const PREFS_TIMEOUT_MS = 1_500;
const ALLOWED_IMAGE_HOSTS = new Set(["s4.anilist.co", "anilist.co"]);

let klerpProbeCache: { ts: number; payload: Record<string, unknown> } | null = null;
let klerpLastForceTs = 0;

interface LiteReq {
  method?: string;
  url?: string;
  headers?: Record<string, string | string[] | undefined>;
  body?: unknown;
  on?: (event: string, listener: (chunk: unknown) => void) => void;
}

interface LiteRes {
  statusCode: number;
  setHeader?: (name: string, value: string) => void;
  end: (data?: string) => void;
}

function getHeader(req: LiteReq, name: string): string | undefined {
  const v = req.headers?.[name] ?? req.headers?.[name.toLowerCase()];
  return Array.isArray(v) ? v[0] : v;
}

function getCookie(req: LiteReq, name: string): string | null {
  const raw = getHeader(req, "cookie");
  if (!raw) return null;
  for (const part of raw.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    if (part.slice(0, idx).trim() === name) {
      return part.slice(idx + 1).trim();
    }
  }
  return null;
}

function sendJson(res: LiteRes, status: number, body: unknown, headers: Record<string, string> = {}): void {
  res.statusCode = status;
  if (typeof res.setHeader === "function") {
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    for (const [k, v] of Object.entries(headers)) {
      res.setHeader(k, v);
    }
  }
  res.end(JSON.stringify(body));
}

function getSessionSecret(): string {
  return (process.env.EASYKLERP_SECRET_KEY ?? "").trim();
}

function getRedisCreds(): { url: string; token: string } | null {
  const url = (
    (process.env.UPSTASH_REDIS_REST_URL ?? "").trim() ||
    (process.env.KV_REST_API_URL ?? "").trim()
  ).replace(/\/+$/, "");
  const token =
    (process.env.UPSTASH_REDIS_REST_TOKEN ?? "").trim() ||
    (process.env.KV_REST_API_TOKEN ?? "").trim();
  if (!url || !token) return null;
  return { url, token };
}

async function redisCommand(cmd: unknown[], timeoutMs = PREFS_TIMEOUT_MS): Promise<unknown> {
  const creds = getRedisCreds();
  if (!creds) throw new Error("redis_not_configured");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(creds.url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${creds.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(cmd),
      signal: controller.signal,
    });
    if (!resp.ok) throw new Error(`redis_http_${resp.status}`);
    const payload = (await resp.json()) as { error?: string; result?: unknown };
    if (payload?.error) throw new Error(String(payload.error));
    return payload?.result ?? null;
  } finally {
    clearTimeout(timer);
  }
}

async function readJsonBody(req: LiteReq): Promise<Record<string, unknown> | null> {
  if (req.body && typeof req.body === "object") return req.body as Record<string, unknown>;
  if (typeof req.body === "string") {
    try {
      const p = JSON.parse(req.body);
      return p && typeof p === "object" ? (p as Record<string, unknown>) : null;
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
    const p = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    return p && typeof p === "object" ? (p as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function validateAniListUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const url = raw.trim();
  if (!url || url.length > 512) return null;
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    if (parsed.protocol !== "https:") return null;
    if (!(ALLOWED_IMAGE_HOSTS.has(host) || host.endsWith(".anilist.co"))) return null;
    return url;
  } catch {
    return null;
  }
}

function getAuthenticatedUid(req: LiteReq): string | null {
  const secret = getSessionSecret();
  const session = fernetDecryptJson(getCookie(req, "klerp_session"), secret);
  const creds = fernetDecryptJson(getCookie(req, "klerp_creds"), secret);
  const active = session ?? creds;
  const uid = typeof active?.username === "string" ? active.username.trim() : "";
  return uid || null;
}

async function handleHealth(res: LiteRes): Promise<void> {
  const secret = getSessionSecret();
  const keepsSignIn = Boolean(secret && secret !== "replace-with-your-fernet-key");
  sendJson(res, 200, {
    status: "ok",
    service: "easyklerp",
    timestamp: new Date().toISOString(),
    keeps_sign_in: keepsSignIn,
  });
}

async function handleHealthKlerp(res: LiteRes, force: boolean): Promise<void> {
  const now = Date.now();
  if (klerpProbeCache && now - klerpProbeCache.ts < KLERP_PROBE_TTL_MS) {
    if (!(force && now - klerpLastForceTs >= KLERP_FORCE_COOLDOWN_MS)) {
      sendJson(res, 200, { ...klerpProbeCache.payload, cached: true }, { "Cache-Control": "no-store" });
      return;
    }
  }
  if (force) klerpLastForceTs = now;

  const t0 = Date.now();
  let status: "ok" | "slow" | "down" = "down";
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4_500);
  try {
    let r = await fetch(KLERP_PROBE_URL, {
      method: "HEAD",
      headers: { "User-Agent": "EasyKLERP-HealthProbe/1.0" },
      signal: controller.signal,
    });
    if (r.status === 405) {
      r = await fetch(KLERP_PROBE_URL, {
        method: "GET",
        headers: { "User-Agent": "EasyKLERP-HealthProbe/1.0" },
        signal: controller.signal,
      });
    }
    const latencyMs = Date.now() - t0;
    if (r.status >= 200 && r.status < 400) {
      status = latencyMs >= 3_500 ? "slow" : "ok";
    }
    const payload = {
      status,
      latency_ms: latencyMs,
      checked_at: new Date().toISOString(),
      cached: false,
      circuit_open: false,
      official_url: "https://newerp.kluniversity.in",
    };
    klerpProbeCache = { ts: Date.now(), payload };
    sendJson(res, 200, payload, { "Cache-Control": "no-store" });
  } catch {
    const payload = {
      status: "down",
      latency_ms: Date.now() - t0,
      checked_at: new Date().toISOString(),
      cached: false,
      circuit_open: false,
      official_url: "https://newerp.kluniversity.in",
    };
    klerpProbeCache = { ts: Date.now(), payload };
    sendJson(res, 200, payload, { "Cache-Control": "no-store" });
  } finally {
    clearTimeout(timer);
  }
}

async function handleAuthStatus(req: LiteReq, res: LiteRes): Promise<void> {
  const secret = getSessionSecret();
  const session = fernetDecryptJson(getCookie(req, "klerp_session"), secret);
  const creds = fernetDecryptJson(getCookie(req, "klerp_creds"), secret);
  const authenticated = Boolean(session?.cookies || creds?.username);
  const username =
    (typeof session?.username === "string" && session.username) ||
    (typeof creds?.username === "string" && creds.username) ||
    null;
  const rememberedUsername = typeof creds?.username === "string" ? creds.username : null;
  sendJson(
    res,
    200,
    {
      authenticated,
      username,
      remembered_username: rememberedUsername,
      auto_relogin_enabled: Boolean(creds),
    },
    { "Cache-Control": "private, no-store", Vary: "Cookie" }
  );
}

async function handleTelegramStatus(req: LiteReq, res: LiteRes): Promise<void> {
  const botToken = (process.env.TELEGRAM_BOT_TOKEN ?? "").trim();
  const botUsername = (process.env.TELEGRAM_BOT_USERNAME ?? "").trim().replace(/^@/, "");
  const webhookSecret = (process.env.TELEGRAM_WEBHOOK_SECRET ?? "").trim();
  const keyPepper = (process.env.TELEGRAM_KEY_PEPPER ?? "").trim();
  const cronSecret = (process.env.CRON_SECRET ?? "").trim();
  const redis = getRedisCreds();
  if (!botToken || !botUsername || !webhookSecret || !keyPepper || !cronSecret || !redis) {
    sendJson(res, 200, { configured: false, connected: false });
    return;
  }

  const uid = getAuthenticatedUid(req);
  if (!uid || uid === "student") {
    sendJson(res, 401, { detail: "Sign in to manage Telegram alerts." });
    return;
  }

  const key = deriveStudentKey(uid, keyPepper);
  try {
    const rawStudent = await redisCommand(["GET", `tg:student:${key}`], 3_000);
    const student =
      typeof rawStudent === "string" ? (JSON.parse(rawStudent) as Record<string, unknown>) : null;
    let syncedAt: string | null = null;
    let paused = false;
    if (student) {
      const mutedUntil = student.muted_until;
      if (mutedUntil === "indefinite") paused = true;
      else if (typeof mutedUntil === "string" && mutedUntil) {
        const dt = Date.parse(mutedUntil);
        paused = Number.isFinite(dt) && Date.now() < dt;
      }
      const rawSnap = await redisCommand(["GET", `tg:snap:${key}`], 3_000);
      if (typeof rawSnap === "string") {
        const snap = JSON.parse(rawSnap) as { synced_at?: unknown };
        if (typeof snap?.synced_at === "string") syncedAt = snap.synced_at;
      }
    }
    sendJson(
      res,
      200,
      {
        configured: true,
        connected: student !== null,
        paused,
        synced_at: syncedAt,
        bot_username: botUsername,
      },
      { "Cache-Control": "private, no-store", Vary: "Cookie" }
    );
  } catch {
    sendJson(res, 502, {
      detail: "Telegram alerts are not answering right now. Try again in a minute.",
    });
  }
}

async function handleAvatarPref(req: LiteReq, res: LiteRes): Promise<void> {
  const uid = getAuthenticatedUid(req);
  if (!uid) {
    sendJson(res, 401, { detail: "Authentication required." }, { "Cache-Control": "private, no-store" });
    return;
  }
  const pepper =
    (process.env.TELEGRAM_KEY_PEPPER ?? "").trim() ||
    getSessionSecret() ||
    "easyklerp-prefs-default";
  const redisKey = `prefs:avatar:${deriveStudentKey(uid, pepper)}`;
  const method = (req.method ?? "GET").toUpperCase();

  if (method === "GET") {
    try {
      const raw = await redisCommand(["GET", redisKey], PREFS_TIMEOUT_MS);
      if (typeof raw === "string" && raw) {
        const parsed = JSON.parse(raw) as { type?: unknown };
        if (parsed && (parsed.type === "photo" || parsed.type === "anilist")) {
          sendJson(res, 200, { avatar: parsed, synced: true }, { "Cache-Control": "private, no-store", Vary: "Cookie" });
          return;
        }
      }
      sendJson(res, 200, { avatar: { type: "photo" }, synced: true }, { "Cache-Control": "private, no-store", Vary: "Cookie" });
    } catch {
      sendJson(res, 200, { avatar: { type: "photo" }, synced: false }, { "Cache-Control": "private, no-store", Vary: "Cookie" });
    }
    return;
  }

  if (method === "PUT") {
    const body = await readJsonBody(req);
    if (!body || (body.type !== "photo" && body.type !== "anilist")) {
      sendJson(res, 422, { detail: "Invalid avatar preference payload." });
      return;
    }
    let clean: Record<string, unknown>;
    if (body.type === "photo") {
      clean = { type: "photo" };
    } else {
      const id = Number(body.id);
      const name = typeof body.name === "string" ? body.name.trim() : "";
      const imageUrl = validateAniListUrl(body.imageUrl);
      const fallbackUrl =
        body.fallbackImageUrl === undefined || body.fallbackImageUrl === null || body.fallbackImageUrl === ""
          ? undefined
          : validateAniListUrl(body.fallbackImageUrl);
      const animeTitle = typeof body.animeTitle === "string" ? body.animeTitle.trim().slice(0, 160) : undefined;
      if (!Number.isInteger(id) || id <= 0 || !name || name.length > 120 || !imageUrl || fallbackUrl === null) {
        sendJson(res, 422, { detail: "Invalid AniList avatar preference." });
        return;
      }
      clean = {
        type: "anilist",
        id,
        name,
        imageUrl,
        ...(fallbackUrl ? { fallbackImageUrl: fallbackUrl } : {}),
        ...(animeTitle ? { animeTitle } : {}),
      };
    }

    try {
      await redisCommand(["SET", redisKey, JSON.stringify(clean)], PREFS_TIMEOUT_MS);
      sendJson(res, 200, { avatar: clean, synced: true }, { "Cache-Control": "private, no-store", Vary: "Cookie" });
    } catch {
      sendJson(res, 200, { avatar: clean, synced: false }, { "Cache-Control": "private, no-store", Vary: "Cookie" });
    }
    return;
  }

  sendJson(res, 405, { detail: "Method not allowed." });
}

export default async function handler(req: LiteReq, res: LiteRes): Promise<void> {
  const url = new URL(req.url ?? "/", "https://easyklerp.vercel.app");
  const path = url.pathname.replace(/\/+$/, "") || "/";

  switch (path) {
    case "/api/t":
      await telemetryHandler(req, res);
      return;
    case "/api/health":
      await handleHealth(res);
      return;
    case "/api/health/klerp":
      await handleHealthKlerp(res, url.searchParams.get("force") === "1");
      return;
    case "/api/auth/status":
      await handleAuthStatus(req, res);
      return;
    case "/api/auth/saved-creds":
      sendJson(res, 200, { available: false, username: null }, { "Cache-Control": "no-store" });
      return;
    case "/api/telegram/status":
      await handleTelegramStatus(req, res);
      return;
    case "/api/preferences/avatar":
      await handleAvatarPref(req, res);
      return;
    default:
      sendJson(res, 404, { detail: "Not found." });
  }
}
