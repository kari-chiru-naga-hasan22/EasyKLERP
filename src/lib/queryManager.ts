import { isCacheFresh, readCache, writeCache } from "./cache";

interface InFlight {
  promise: Promise<unknown>;
  force: boolean;
}

const inFlightRequests = new Map<string, InFlight>();
/** Newest request started per key, so a slow older answer never replaces a newer one. */
const latestRequest = new Map<string, number>();
let requestCounter = 0;
/** Goes up on login and logout; answers to requests from before then are thrown away. */
let sessionGeneration = 0;

export interface FetchModuleOptions<T = any> {
  force?: boolean;
  ttl?: number;
  onData?: (data: any, isFromCache: boolean, savedAt: string) => void;
  shouldCache?: (data: T) => boolean;
}

export interface FetchResult<T> {
  data: T;
  fromCache: boolean;
  savedAt: string;
}

/** Raised when the user signed in or out while a request was running. Safe to ignore. */
export class StaleSessionError extends Error {
  constructor() {
    super("The session changed while this was loading.");
    this.name = "StaleSessionError";
  }
}

/**
 * Starts a request, or joins one that is already running for the same key.
 * A forced refresh never joins an ordinary request, because that one may return cached data.
 */
function runShared<T>(
  key: string,
  force: boolean,
  fetcher: () => Promise<T>,
  shouldCache?: ((data: T) => boolean) | false
): Promise<T> {
  const existing = inFlightRequests.get(key);
  if (existing && (existing.force || !force)) {
    return existing.promise as Promise<T>;
  }

  const generation = sessionGeneration;
  requestCounter += 1;
  const requestId = requestCounter;
  latestRequest.set(key, requestId);

  const entry: InFlight = { promise: Promise.resolve(), force };
  inFlightRequests.set(key, entry);
  const promise = (async () => {
    try {
      const data = await fetcher();
      if (generation !== sessionGeneration) throw new StaleSessionError();
      if (
        shouldCache !== false &&
        latestRequest.get(key) === requestId &&
        (!shouldCache || shouldCache(data))
      ) {
        writeCache<T>(key, data);
      }
      return data;
    } catch (err) {
      if (generation !== sessionGeneration) throw new StaleSessionError();
      throw err;
    } finally {
      if (inFlightRequests.get(key) === entry) inFlightRequests.delete(key);
    }
  })();
  entry.promise = promise;
  return promise;
}

/**
 * Loads a module: shows cached data at once, then fetches when it is stale or forced.
 */
export async function fetchModule<T>(
  key: string,
  fetcher: () => Promise<T>,
  options: FetchModuleOptions<T> = {}
): Promise<FetchResult<T>> {
  const { force = false, ttl = 30 * 60 * 1000, shouldCache, onData } = options;

  const cached = readCache<T>(key);
  if (!force && cached) {
    onData?.(cached.data, true, cached.savedAt);
    if (isCacheFresh(cached, ttl)) {
      return { data: cached.data, fromCache: true, savedAt: cached.savedAt };
    }
  }

  const promise = runShared(key, force, fetcher, shouldCache);
  const requestId = latestRequest.get(key);
  const data = await promise;
  const savedAt = new Date().toISOString();
  // Every caller gets the data, including those that joined a running request
  if (latestRequest.get(key) === requestId) onData?.(data, false, savedAt);
  return { data, fromCache: false, savedAt };
}

/**
 * Loads a module in the background unless it is fresh or already loading.
 */
export function prefetchModule<T>(
  key: string,
  fetcher: () => Promise<T>,
  ttl = 30 * 60 * 1000,
  shouldCache?: (data: T) => boolean
): void {
  if (inFlightRequests.has(key) || isCacheFresh(readCache<T>(key), ttl)) return;
  // A page that joins this request still sees the error; nobody waits for it here
  runShared(key, false, fetcher, shouldCache).catch(() => {});
}

export function isInFlight(key: string): boolean {
  return inFlightRequests.has(key);
}

/** Shares one running request (such as /api/bootstrap) between callers, without caching it. */
export function dedupInFlight<T>(
  key: string,
  fetcher: () => Promise<T>,
  force = false
): Promise<T> {
  return runShared(key, force, fetcher, false);
}

/** Call on every login and logout so no answer from the previous session is shown or saved. */
export function clearInFlight(): void {
  sessionGeneration += 1;
  inFlightRequests.clear();
  latestRequest.clear();
}
