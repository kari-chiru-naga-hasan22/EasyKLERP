import { afterEach, describe, expect, it, vi } from "vitest";
import { api, ApiError, subscribeErpHealthEvents, type ErpHealthEvent } from "../api";

describe("ERP Health 4-state error classification & slow loading", () => {
  const origFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = origFetch;
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("classifies 504 KLERP_TIMEOUT and emits down health event", async () => {
    const events: ErpHealthEvent[] = [];
    const unsub = subscribeErpHealthEvents((e) => events.push(e));

    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          error_code: "KLERP_TIMEOUT",
          source: "official_klerp",
          detail: "Official KL ERP (newerp.kluniversity.in) is taking too long to respond.",
          latency_ms: 12050,
          retry_after_s: 5,
        }),
        { status: 504, headers: { "Content-Type": "application/json" } }
      )
    );

    await expect(api.cgpa(false)).rejects.toMatchObject({
      name: "Error",
      status: 504,
      errorCode: "KLERP_TIMEOUT",
      source: "official_klerp",
    });

    unsub();
    expect(events.some((e) => e.status === "down")).toBe(true);
  });

  it("self-diagnoses unstructured 502 via /api/health/klerp -> official KLERP outage", async () => {
    globalThis.fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response("Bad Gateway", { status: 502 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            status: "down",
            latency_ms: 4500,
            checked_at: "2026-12-11T00:00:00Z",
            cached: false,
            official_url: "https://newerp.kluniversity.in",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      );

    await expect(api.cgpa(false)).rejects.toMatchObject({
      errorCode: "KLERP_UNAVAILABLE",
      source: "official_klerp",
    });
  });

  it("emits slow state when X-KLERP-Latency-Ms > 4000", async () => {
    const events: ErpHealthEvent[] = [];
    const unsub = subscribeErpHealthEvents((e) => events.push(e));

    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ overall_cgpa: 9.0, total_credits: 20, trend: [], courses: [] }), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
          "X-KLERP-Latency-Ms": "4500",
        },
      })
    );

    await api.cgpa(false);
    unsub();
    expect(events.some((e) => e.status === "slow" && e.latencyMs === 4500)).toBe(true);
  });

  it("emits slowPending=true after 3.5s for slow in-flight requests", async () => {
    vi.useFakeTimers();
    const events: ErpHealthEvent[] = [];
    const unsub = subscribeErpHealthEvents((e) => events.push(e));

    let resolveFetch!: (r: Response) => void;
    globalThis.fetch = vi.fn().mockImplementation(
      () =>
        new Promise<Response>((res) => {
          resolveFetch = res;
        })
    );

    const p = api.cgpa(false);
    await vi.advanceTimersByTimeAsync(3600);
    expect(events.some((e) => e.slowPending === true)).toBe(true);

    resolveFetch(
      new Response(JSON.stringify({ overall_cgpa: 9.0, total_credits: 20, trend: [], courses: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );
    await p;
    unsub();
    expect(events[events.length - 1]?.slowPending).toBe(false);
  });

  it("never misclassifies 401 invalid credentials as outage", async () => {
    const events: ErpHealthEvent[] = [];
    const unsub = subscribeErpHealthEvents((e) => events.push(e));

    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ detail: "Incorrect ERP username or password." }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      })
    );

    try {
      await api.login({ username: "u", password: "bad", auto_solve_captcha: true, remember_me: false });
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(ApiError);
      expect((e as ApiError).errorCode).toBe("INVALID_CREDENTIALS");
    }
    unsub();
    expect(events.some((e) => e.status === "down")).toBe(false);
  });
});
