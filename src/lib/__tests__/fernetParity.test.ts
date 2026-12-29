import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { deriveStudentKey, fernetDecryptJson } from "../../../api/_fernet";

function pythonEncrypt(secret: string, payload: Record<string, unknown>): string {
  const py =
    process.platform === "win32"
      ? path.resolve(".venv/Scripts/python.exe")
      : path.resolve(".venv/bin/python");
  const code = [
    "import json, sys",
    "from api.auth import _fernet_from_secret",
    "f = _fernet_from_secret(sys.argv[1])",
    "raw = json.dumps(json.loads(sys.argv[2]), separators=(',', ':')).encode('utf-8')",
    "print(f.encrypt(raw).decode('utf-8'))",
  ].join("; ");
  return execFileSync(py, ["-c", code, secret, JSON.stringify(payload)], {
    encoding: "utf8",
  }).trim();
}

describe("api/_fernet.ts cross-language parity with Python cryptography.fernet", () => {
  it("decrypts real Fernet tokens encrypted by Python (raw Fernet key)", () => {
    const key = Buffer.from(crypto.randomBytes(32)).toString("base64url") + "=";
    const payload = { username: "2400040261", cookies: { PHPSESSID: "abc123" }, remember: true };
    const token = pythonEncrypt(key, payload);
    expect(fernetDecryptJson(token, key)).toEqual(payload);
  });

  it("decrypts unpadded 32-byte key via SHA-256 fallback just like Python", () => {
    const key = Buffer.from(crypto.randomBytes(32)).toString("base64url");
    const payload = { username: "2400040261", cookies: { PHPSESSID: "fallback" } };
    const token = pythonEncrypt(key, payload);
    expect(fernetDecryptJson(token, key)).toEqual(payload);
  });

  it("decrypts tokens using SHA-256 derived secret text (non-Fernet passphrase)", () => {
    const secret = "my-custom-passphrase-for-easyklerp";
    const payload = { username: "2400040261", cookies: { PHPSESSID: "xyz789" } };
    const token = pythonEncrypt(secret, payload);
    expect(fernetDecryptJson(token, secret)).toEqual(payload);
  });

  it("rejects tampered tokens and expired TTLs", () => {
    const secret = "my-custom-passphrase-for-easyklerp";
    const token = pythonEncrypt(secret, { username: "2400040261" });
    // Flip a character in the middle of the token
    const tampered =
      token.slice(0, 20) + (token[20] === "A" ? "B" : "A") + token.slice(21);
    expect(fernetDecryptJson(tampered, secret)).toBeNull();
    // TTL in the past
    expect(fernetDecryptJson(token, secret, 10, Math.floor(Date.now() / 1000) + 1000)).toBeNull();
  });

  it("derives identical student keys (HMAC-SHA256 uppercase)", () => {
    const expected = crypto
      .createHmac("sha256", "pepper-1")
      .update("2400040261", "utf8")
      .digest("hex")
      .slice(0, 32);
    expect(deriveStudentKey(" 2400040261 ", "pepper-1")).toBe(expected);
  });
});
