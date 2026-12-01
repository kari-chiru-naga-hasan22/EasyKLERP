import { isCacheFresh, readCache, writeCache } from "./cache";

const inFlightRequests = new Map<string, Promise<unknown>>();

export interface FetchModuleOptions<T = any> {
  force?: boolean;
  ttl?: number;
  onData?: (data: any, isFromCache: boolean) => void;
  shouldCache?: (data: T) => boolean;
}

export interface FetchResult<T> {
  data: T;
  fromCache: boolean;
  savedAt: string;
}

/**
 * Executes or deduplicates a module fetch with SWR stale-while-revalidate semantics.
 */
export async function fetchModule<T>(
  key: string,
  fetcher: () => Promise<T>,
  options: FetchModuleOptions<T> = {}
): Promise<FetchResult<T>> {
  const { force = false, ttl = 30 * 60 * 1000, shouldCache } = options;

  // 1. Check local cache
  const cached = readCache<T>(key);
  const fresh = isCacheFresh(cached, ttl);

  if (!force && cached && fresh) {
    options.onData?.(cached.data, true);
    return { data: cached.data, fromCache: true, savedAt: cached.savedAt };
  }

  // 2. If cached data exists but is stale, surface stale data immediately (<20ms)
  if (!force && cached) {
    options.onData?.(cached.data, true);
  }

  // 3. Deduplicate in-flight requests (hover, click, background sync share one promise)
  if (inFlightRequests.has(key)) {
    const data = (await inFlightRequests.get(key)) as T;
    return { data, fromCache: false, savedAt: new Date().toISOString() };
  }

  const promise = (async () => {
    try {
      const data = await fetcher();
      if (!shouldCache || shouldCache(data)) {
        writeCache<T>(key, data);
      }
      options.onData?.(data, false);
      return data;
    } finally {
      inFlightRequests.delete(key);
    }
  })();

  inFlightRequests.set(key, promise);
  const data = await promise;
  return { data, fromCache: false, savedAt: new Date().toISOString() };
}

/**
 * Silently prefetch a module in the background if not cached fresh or in-flight.
 */
export function prefetchModule<T>(
  key: string,
  fetcher: () => Promise<T>,
  ttl = 30 * 60 * 1000,
  shouldCache?: (data: T) => boolean
): void {
  const cached = readCache<T>(key);
  if (isCacheFresh(cached, ttl) || inFlightRequests.has(key)) {
    return;
  }

  const promise = (async () => {
    try {
      const data = await fetcher();
      if (!shouldCache || shouldCache(data)) {
        writeCache<T>(key, data);
      }
    } catch {
      // Ignore background prefetch errors
    } finally {
      inFlightRequests.delete(key);
    }
  })();

  inFlightRequests.set(key, promise);
}

export function isInFlight(key: string): boolean {
  return inFlightRequests.has(key);
}

/**
 * Deduplicates an arbitrary async request (such as /api/bootstrap) across
 * React StrictMode double-mounts or concurrent callers.
 */
export async function dedupInFlight<T>(
  key: string,
  fetcher: () => Promise<T>
): Promise<T> {
  if (inFlightRequests.has(key)) {
    return (await inFlightRequests.get(key)) as T;
  }
  const promise = (async () => {
    try {
      return await fetcher();
    } finally {
      inFlightRequests.delete(key);
    }
  })();
  inFlightRequests.set(key, promise);
  return await promise;
}

export function clearInFlight(): void {
  inFlightRequests.clear();
}
