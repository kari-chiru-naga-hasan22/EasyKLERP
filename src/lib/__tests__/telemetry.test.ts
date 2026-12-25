import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  appendSessionTrail,
  clearSessionTrail,
  filterVercelAnalyticsEvent,
  getSessionTrail,
  isAdminPath,
  normalizeTelemetryPage,
  resetTelemetryDedup,
  sendTelemetryBeacon,
} from "../telemetry";

describe("telemetry", () => {
  const sessStorage = new Map<string, string>();
  const locStorage = new Map<string, string>();

  beforeEach(() => {
    resetTelemetryDedup();
    sessStorage.clear();
    locStorage.clear();
    vi.stubGlobal("sessionStorage", {
      getItem: (k: string) => sessStorage.get(k) ?? null,
      setItem: (k: string, v: string) => sessStorage.set(k, v),
      removeItem: (k: string) => sessStorage.delete(k),
    });
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => locStorage.get(k) ?? null,
      setItem: (k: string, v: string) => locStorage.set(k, v),
      removeItem: (k: string) => locStorage.delete(k),
    });
  });

  it("identifies /admin paths accurately", () => {
    expect(isAdminPath("/admin")).toBe(true);
    expect(isAdminPath("/admin/")).toBe(true);
    expect(isAdminPath("/admin/settings")).toBe(true);
    expect(isAdminPath("/administrator")).toBe(false);
    expect(isAdminPath("/")).toBe(false);
    expect(isAdminPath("/attendance")).toBe(false);
  });

  it("normalizes allowlisted page slugs and rejects unknown routes", () => {
    expect(normalizeTelemetryPage("dashboard")).toBe("home");
    expect(normalizeTelemetryPage("hallticket")).toBe("hall-ticket");
    expect(normalizeTelemetryPage("attendance")).toBe("attendance");
    expect(normalizeTelemetryPage("/admin")).toBeNull();
    expect(normalizeTelemetryPage("../../x")).toBeNull();
  });

  it("filters Vercel Analytics events on /admin and strips query/hash", () => {
    expect(
      filterVercelAnalyticsEvent({ url: "https://easyklerp.vercel.app/admin" })
    ).toBeNull();
    expect(
      filterVercelAnalyticsEvent({
        url: "https://easyklerp.vercel.app/admin/stats?foo=bar",
      })
    ).toBeNull();

    const cleaned = filterVercelAnalyticsEvent({
      url: "https://easyklerp.vercel.app/attendance?token=secret123#section",
    });
    expect(cleaned).not.toBeNull();
    expect(cleaned?.url).toBe("https://easyklerp.vercel.app/attendance");
  });

  it("never sends beacons from /admin paths or for non-allowlisted pages", () => {
    const fetchSpy = vi.fn().mockResolvedValue({ ok: true });
    expect(
      sendTelemetryBeacon("dashboard", {
        pathname: "/admin",
        fetchFn: fetchSpy as unknown as typeof fetch,
      })
    ).toBe(false);
    expect(
      sendTelemetryBeacon("unknown-page", {
        pathname: "/",
        fetchFn: fetchSpy as unknown as typeof fetch,
      })
    ).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("tracks session trail with max 10 entries and no duplicate consecutive items", () => {
    clearSessionTrail();
    appendSessionTrail("login");
    appendSessionTrail("dashboard");
    appendSessionTrail("home"); // duplicate after alias
    appendSessionTrail("attendance");
    expect(getSessionTrail()).toEqual(["login", "home", "attendance"]);

    const pages = [
      "timetable", "cgpa", "courses", "exams",
      "hallticket", "fees", "library", "counselling", "profile",
    ];
    for (const p of pages) appendSessionTrail(p);
    expect(getSessionTrail()).toHaveLength(10);
    expect(getSessionTrail()[9]).toBe("profile");
  });

  it("deduplicates identical (page, mode) events within 10s", () => {
    const fetchSpy = vi.fn().mockResolvedValue({ ok: true });
    const t0 = 1_700_000_000_000;

    expect(
      sendTelemetryBeacon("dashboard", {
        mode: "student",
        nowMs: t0,
        pathname: "/",
        fetchFn: fetchSpy as unknown as typeof fetch,
      })
    ).toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const body = JSON.parse(fetchSpy.mock.calls[0][1].body);
    expect(body.page).toBe("home");
    expect(body.mode).toBe("student");
    expect(body.trail).toEqual(["home"]);

    // Same (page, mode) within 10s -> skipped
    expect(
      sendTelemetryBeacon("home", {
        mode: "student",
        nowMs: t0 + 5_000,
        pathname: "/",
        fetchFn: fetchSpy as unknown as typeof fetch,
      })
    ).toBe(false);
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // Different mode -> sent
    expect(
      sendTelemetryBeacon("home", {
        mode: "demo",
        nowMs: t0 + 6_000,
        pathname: "/",
        fetchFn: fetchSpy as unknown as typeof fetch,
      })
    ).toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(2);

    // Same (page, mode) after 10s -> sent
    expect(
      sendTelemetryBeacon("home", {
        mode: "demo",
        nowMs: t0 + 18_000,
        pathname: "/",
        fetchFn: fetchSpy as unknown as typeof fetch,
      })
    ).toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(3);
  });
});
