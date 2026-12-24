import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  filterVercelAnalyticsEvent,
  isAdminPath,
  resetTelemetryDedup,
  sendTelemetryBeacon,
} from "../telemetry";

describe("telemetry", () => {
  beforeEach(() => {
    resetTelemetryDedup();
  });

  it("identifies /admin paths accurately", () => {
    expect(isAdminPath("/admin")).toBe(true);
    expect(isAdminPath("/admin/")).toBe(true);
    expect(isAdminPath("/admin/settings")).toBe(true);
    expect(isAdminPath("/administrator")).toBe(false);
    expect(isAdminPath("/")).toBe(false);
    expect(isAdminPath("/attendance")).toBe(false);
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

  it("never sends beacons from /admin paths", () => {
    const fetchSpy = vi.fn().mockResolvedValue({ ok: true });
    expect(
      sendTelemetryBeacon("dashboard", {
        pathname: "/admin",
        fetchFn: fetchSpy as unknown as typeof fetch,
      })
    ).toBe(false);
    expect(
      sendTelemetryBeacon("dashboard", {
        pathname: "/admin/panel",
        fetchFn: fetchSpy as unknown as typeof fetch,
      })
    ).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("deduplicates identical views within 30s and allows different views or force", () => {
    const fetchSpy = vi.fn().mockResolvedValue({ ok: true });
    const t0 = 1_700_000_000_000;

    expect(
      sendTelemetryBeacon("dashboard", {
        nowMs: t0,
        pathname: "/",
        fetchFn: fetchSpy as unknown as typeof fetch,
      })
    ).toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // Same view within 30s -> skipped
    expect(
      sendTelemetryBeacon("dashboard", {
        nowMs: t0 + 10_000,
        pathname: "/",
        fetchFn: fetchSpy as unknown as typeof fetch,
      })
    ).toBe(false);
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // Different view -> sent
    expect(
      sendTelemetryBeacon("attendance", {
        nowMs: t0 + 12_000,
        pathname: "/",
        fetchFn: fetchSpy as unknown as typeof fetch,
      })
    ).toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(2);

    // Same view with force -> sent
    expect(
      sendTelemetryBeacon("attendance", {
        force: true,
        nowMs: t0 + 13_000,
        pathname: "/",
        fetchFn: fetchSpy as unknown as typeof fetch,
      })
    ).toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(3);

    // Same view after 30s -> sent
    expect(
      sendTelemetryBeacon("attendance", {
        nowMs: t0 + 45_000,
        pathname: "/",
        fetchFn: fetchSpy as unknown as typeof fetch,
      })
    ).toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(4);
  });
});
