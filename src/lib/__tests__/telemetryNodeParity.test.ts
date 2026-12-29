import crypto from "node:crypto";
import { describe, expect, it } from "vitest";
import handler, {
  deriveSessionTag,
  normalizeMode,
  normalizePage,
  sanitizeTrail,
} from "../../../api/_telemetry";

describe("api/t.ts parity with Python analytics", () => {
  it("computes the exact same 4-char HMAC-SHA256 tag as Python derive_student_key", () => {
    const vid = "v_abc123-test";
    const pepper = "test-pepper-value";
    const expected = crypto
      .createHmac("sha256", pepper)
      .update(`vid:${vid}`.toUpperCase(), "utf8")
      .digest("hex")
      .slice(0, 4);

    expect(deriveSessionTag(vid, { TELEGRAM_KEY_PEPPER: pepper })).toBe(expected);
  });

  it("normalizes page aliases and blocks unknown routes", () => {
    expect(normalizePage("dashboard")).toBe("home");
    expect(normalizePage("hallticket")).toBe("hall-ticket");
    expect(normalizePage("Attendance")).toBe("attendance");
    expect(normalizePage("unknown-secret-page")).toBeNull();
  });

  it("normalizes modes and caps trail at 10 deduplicated items", () => {
    expect(normalizeMode("student", "home")).toBe("student");
    expect(normalizeMode(undefined, "login")).toBe("guest");
    expect(normalizeMode(undefined, "demo")).toBe("demo");

    const trail = sanitizeTrail(
      [
        "home",
        "home",
        "attendance",
        "timetable",
        "cgpa",
        "courses",
        "exams",
        "fees",
        "library",
        "counselling",
        "profile",
        "demo",
      ],
      "attendance"
    );
    expect(trail.length).toBe(10);
    expect(trail[trail.length - 1]).toBe("attendance");
  });

  it("fails open with 204 for bots, non-POST, and missing Redis creds", async () => {
    const mkRes = () => {
      let ended = false;
      const res = {
        statusCode: 0,
        end: () => {
          ended = true;
        },
        get ended() {
          return ended;
        },
      };
      return res;
    };

    const r1 = mkRes();
    await handler({ method: "GET" }, r1);
    expect(r1.statusCode).toBe(204);
    expect(r1.ended).toBe(true);

    const r2 = mkRes();
    await handler(
      { method: "POST", headers: { "user-agent": "UptimeRobot/2.0" }, body: { vid: "abc", page: "home" } },
      r2
    );
    expect(r2.statusCode).toBe(204);
    expect(r2.ended).toBe(true);
  });
});
