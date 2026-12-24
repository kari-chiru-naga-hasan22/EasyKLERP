import { beforeEach, describe, expect, it } from "vitest";
import {
  clearAllCache,
  getModuleTTL,
  isCacheFresh,
  readCache,
  TTL,
  writeCache,
} from "../cache";
import {
  clearInFlight,
  fetchModule,
  isInFlight,
  prefetchModule,
} from "../queryManager";

class LocalStorageMock {
  store: Record<string, string> = {};
  get length() {
    return Object.keys(this.store).length;
  }
  key(i: number) {
    return Object.keys(this.store)[i] || null;
  }
  getItem(key: string) {
    return this.store[key] || null;
  }
  setItem(key: string, value: string) {
    this.store[key] = value;
  }
  removeItem(key: string) {
    delete this.store[key];
  }
  clear() {
    this.store = {};
  }
}

if (typeof globalThis.localStorage === "undefined") {
  globalThis.localStorage = new LocalStorageMock() as any;
}

describe("Cache & Smart TTL Policies", () => {
  beforeEach(() => {
    localStorage.clear();
    clearAllCache();
    clearInFlight();
  });

  it("applies smart TTL policies correctly", () => {
    // Past terms are kept for a day, because old terms still get late corrections
    expect(getModuleTTL("attendance", true)).toBe(TTL.PAST_TERM);
    expect(getModuleTTL("exams", true)).toBe(TTL.PAST_TERM);
    expect(getModuleTTL("courses", true)).toBe(TTL.PAST_TERM);

    // Profile (7-day TTL) & Catalog (24-hour TTL)
    expect(getModuleTTL("profile", false)).toBe(TTL.PROFILE_OR_CATALOG);
    expect(getModuleTTL("feeCatalog", false)).toBe(TTL.CATALOG);

    // Current attendance & timetable have 10-minute fast TTL
    expect(getModuleTTL("attendance", false)).toBe(TTL.CURRENT_TERM_FAST);
    expect(getModuleTTL("timetable", false)).toBe(TTL.CURRENT_TERM_FAST);

    // Standard modules have 30-minute TTL
    expect(getModuleTTL("cgpa", false)).toBe(TTL.STANDARD_MODULE);
    expect(getModuleTTL("exams", false)).toBe(TTL.STANDARD_MODULE);
    expect(getModuleTTL("fees", false)).toBe(TTL.STANDARD_MODULE);
  });

  it("evaluates cache freshness correctly", () => {
    const freshRecord = {
      data: { score: 100 },
      savedAt: new Date().toISOString(),
    };
    expect(isCacheFresh(freshRecord, 10000)).toBe(true);
    expect(isCacheFresh(freshRecord, TTL.PAST_TERM)).toBe(true);

    const staleRecord = {
      data: { score: 100 },
      savedAt: new Date(Date.now() - 3600 * 1000).toISOString(),
    };
    expect(isCacheFresh(staleRecord, 60000)).toBe(false);
    expect(isCacheFresh(staleRecord, TTL.PAST_TERM)).toBe(true);
    const lastWeek = {
      data: { score: 100 },
      savedAt: new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString(),
    };
    expect(isCacheFresh(lastWeek, TTL.PAST_TERM)).toBe(false);
    expect(isCacheFresh(null, 10000)).toBe(false);
  });

  it("reads back what was written", () => {
    const key = "test:module";
    writeCache(key, { name: "test-data" });
    const cached = readCache<{ name: string }>(key);
    expect(cached).not.toBeNull();
    expect(cached?.data.name).toBe("test-data");
  });
});

describe("QueryManager In-Flight Request Deduplication", () => {
  beforeEach(() => {
    localStorage.clear();
    clearAllCache();
    clearInFlight();
  });

  it("deduplicates concurrent fetches for the exact same key", async () => {
    let callCount = 0;
    const slowFetcher = async () => {
      callCount += 1;
      await new Promise((res) => setTimeout(res, 50));
      return { timestamp: Date.now(), callCount };
    };

    const key = "live:dedup-test";

    // Launch 3 simultaneous requests (e.g. hover prefetch, click, background sync)
    const [res1, res2, res3] = await Promise.all([
      fetchModule(key, slowFetcher, { force: true }),
      fetchModule(key, slowFetcher, { force: true }),
      fetchModule(key, slowFetcher, { force: true }),
    ]);

    // Fetcher should have executed only ONCE
    expect(callCount).toBe(1);
    expect(res1.data.callCount).toBe(1);
    expect(res2.data.callCount).toBe(1);
    expect(res3.data.callCount).toBe(1);
    expect(isInFlight(key)).toBe(false);
  });

  it("immediately returns fresh cached data without triggering network fetch", async () => {
    const key = "live:fresh-test";
    writeCache(key, { value: 42 });

    let fetcherCalled = false;
    const fetcher = async () => {
      fetcherCalled = true;
      return { value: 99 };
    };

    const res = await fetchModule(key, fetcher, { ttl: 60000 });
    expect(fetcherCalled).toBe(false);
    expect(res.fromCache).toBe(true);
    expect(res.data.value).toBe(42);
  });

  it("prefetches silently and writes to cache", async () => {
    const key = "live:prefetch-test";
    prefetchModule(key, async () => ({ status: "prefetched" }), 60000);

    // Allow background promise to settle
    await new Promise((res) => setTimeout(res, 30));

    const cached = readCache<{ status: string }>(key);
    expect(cached).not.toBeNull();
    expect(cached?.data.status).toBe("prefetched");
  });
});
