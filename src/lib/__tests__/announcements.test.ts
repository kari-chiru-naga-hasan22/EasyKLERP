import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  markBannerSeen,
  readSeenBannerIds,
  SEEN_BANNERS_KEY,
  selectActiveAnnouncement,
} from "../announcements";
import { clearAllCache, writeCache } from "../cache";

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (k: string) => map.get(k) ?? null,
    key: (i: number) => Array.from(map.keys())[i] ?? null,
    removeItem: (k: string) => {
      map.delete(k);
    },
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
  };
}

describe("announcements", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", createMemoryStorage());
    vi.stubGlobal("sessionStorage", createMemoryStorage());
  });

  it("prioritizes feedback_launch_2026_12 within its IST window and expires cleanly after 2027-01-03", () => {
    const duringLaunch = new Date("2026-12-30T10:00:00+05:30").getTime();
    const picked = selectActiveAnnouncement(duringLaunch);
    expect(picked?.id).toBe("feedback_launch_2026_12");

    // Mark feature seen -> falls back to welcome_v1 (at most 1 banner at a time)
    markBannerSeen("feedback_launch_2026_12");
    const next = selectActiveAnnouncement(duringLaunch);
    expect(next?.id).toBe("welcome_v1");

    // After expiry, feedback_launch_2026_12 never returns even if unseen
    const freshAfterExpiry = new Set<string>();
    const afterExpiry = new Date("2027-01-04T00:00:00+05:30").getTime();
    const pickedAfter = selectActiveAnnouncement(afterExpiry, undefined, freshAfterExpiry);
    expect(pickedAfter?.id).toBe("welcome_v1");
  });

  it("persists seen IDs in easyklerp_seen_banners_v1 and survives clearAllCache()", () => {
    const duringLaunch = new Date("2026-12-30T10:00:00+05:30").getTime();
    writeCache("live:bootstrap", { dummy: true });
    markBannerSeen("feedback_launch_2026_12");
    markBannerSeen("welcome_v1");

    clearAllCache();

    expect(localStorage.getItem(SEEN_BANNERS_KEY)).not.toBeNull();
    expect(readSeenBannerIds().has("feedback_launch_2026_12")).toBe(true);
    expect(readSeenBannerIds().has("welcome_v1")).toBe(true);
    expect(selectActiveAnnouncement(duringLaunch)).toBeNull();
  });
});
