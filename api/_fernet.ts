import crypto from "node:crypto";

const PLACEHOLDER_KEYS = new Set(["replace-with-your-fernet-key"]);

function b64urlDecode(val: string): Buffer {
  const clean = val.trim().replace(/^"+|"+$/g, "");
  const pad = "=".repeat((4 - (clean.length % 4)) % 4);
  return Buffer.from((clean + pad).replace(/-/g, "+").replace(/_/g, "/"), "base64");
}

/**
 * Derive the 32-byte Fernet key matching api/auth.py `_fernet_from_secret`:
 * uses a real URL-safe base64 Fernet key directly, or SHA-256 digests any other secret text.
 */
export function deriveFernetKeyBytes(secret: string): Buffer | null {
  const s = (secret || "").trim();
  if (!s || PLACEHOLDER_KEYS.has(s)) return null;
  // Match Python cryptography.fernet.Fernet: strictly 44-char padded URL-safe base64 (32 decoded bytes).
  if (s.length === 44 && s.endsWith("=")) {
    try {
      const raw = b64urlDecode(s);
      if (raw.length === 32) return raw;
    } catch {
      // Fall through to SHA-256 derivation
    }
  }
  return crypto.createHash("sha256").update(s, "utf8").digest();
}

/**
 * Pure node:crypto implementation of Python `cryptography.fernet.Fernet.decrypt`.
 * Token layout: version(1=0x80) || timestamp(8 BE) || iv(16) || ciphertext(N*16) || hmac-sha256(32).
 */
export function fernetDecryptJson(
  token: string | null | undefined,
  secret: string,
  ttlSeconds?: number,
  nowSeconds?: number
): Record<string, unknown> | null {
  if (!token) return null;
  const keyBytes = deriveFernetKeyBytes(secret);
  if (!keyBytes) return null;

  const signingKey = keyBytes.subarray(0, 16);
  const encryptionKey = keyBytes.subarray(16, 32);

  let raw: Buffer;
  try {
    raw = b64urlDecode(token);
  } catch {
    return null;
  }

  // Minimum size: 1 + 8 + 16 + 16 + 32 = 73 bytes
  if (raw.length < 73 || raw[0] !== 0x80) return null;

  const body = raw.subarray(0, raw.length - 32);
  const givenMac = raw.subarray(raw.length - 32);
  const expectedMac = crypto.createHmac("sha256", signingKey).update(body).digest();
  if (givenMac.length !== expectedMac.length || !crypto.timingSafeEqual(givenMac, expectedMac)) {
    return null;
  }

  if (ttlSeconds !== undefined) {
    const ts = Number(raw.readBigUInt64BE(1));
    const now = nowSeconds !== undefined ? nowSeconds : Math.floor(Date.now() / 1000);
    if (ts + ttlSeconds < now) return null;
  }

  const iv = raw.subarray(9, 25);
  const ciphertext = raw.subarray(25, raw.length - 32);
  if (ciphertext.length === 0 || ciphertext.length % 16 !== 0) return null;

  try {
    const decipher = crypto.createDecipheriv("aes-128-cbc", encryptionKey, iv);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    const parsed = JSON.parse(decrypted.toString("utf8"));
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/**
 * Helper to match Python `api/tg_alerts/store.py:derive_student_key`.
 */
export function deriveStudentKey(universityId: string, pepper: string): string {
  const normalized = universityId.trim().toUpperCase();
  return crypto.createHmac("sha256", pepper).update(normalized, "utf8").digest("hex").slice(0, 32);
}
