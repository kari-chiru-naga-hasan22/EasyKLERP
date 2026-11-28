import { useCallback, useEffect, useState } from "react";
import { ApiError } from "@/lib/api";
import { readCache, writeCache } from "@/lib/cache";

interface UseErpQueryResult<T> {
  data: T | null;
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  lastSynced: string | null;
  refetch: () => Promise<void>;
}

export function useErpQuery<T>(
  cacheKey: string,
  fetcher: () => Promise<T>,
  onUnauthorized?: () => void
): UseErpQueryResult<T> {
  const cached = readCache<T>(cacheKey);
  const [data, setData] = useState<T | null>(cached?.data ?? null);
  const [lastSynced, setLastSynced] = useState<string | null>(cached?.savedAt ?? null);
  const [loading, setLoading] = useState<boolean>(!cached);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const runFetch = useCallback(async () => {
    const existing = readCache<T>(cacheKey);
    if (existing) {
      setData(existing.data);
      setLastSynced(existing.savedAt);
      setLoading(false);
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setError(null);
    try {
      const fresh = await fetcher();
      const saved = writeCache(cacheKey, fresh);
      setData(fresh);
      setLastSynced(saved.savedAt);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401 && onUnauthorized) {
        onUnauthorized();
      }
      setError(err instanceof Error ? err.message : "Failed to fetch data");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [cacheKey, fetcher, onUnauthorized]);

  useEffect(() => {
    void runFetch();
  }, [runFetch]);

  return { data, loading, refreshing, error, lastSynced, refetch: runFetch };
}
