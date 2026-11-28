const CACHE_PREFIX = "easyklerp_cache_v1:";

export interface CachedRecord<T> {
  data: T;
  savedAt: string;
}

export function readCache<T>(key: string): CachedRecord<T> | null {
  try {
    const raw = localStorage.getItem(`${CACHE_PREFIX}${key}`);
    if (!raw) return null;
    return JSON.parse(raw) as CachedRecord<T>;
  } catch {
    return null;
  }
}

export function writeCache<T>(key: string, data: T): CachedRecord<T> {
  const record: CachedRecord<T> = {
    data,
    savedAt: new Date().toISOString(),
  };
  try {
    localStorage.setItem(`${CACHE_PREFIX}${key}`, JSON.stringify(record));
  } catch {
    // Ignore storage quota errors gracefully
  }
  return record;
}

export function clearAllCache(): void {
  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (k && k.startsWith(CACHE_PREFIX)) keys.push(k);
    }
    keys.forEach((k) => localStorage.removeItem(k));
  } catch {
    // Ignore
  }
}

export function formatRelativeTime(isoString?: string | null): string {
  if (!isoString) return "Not synced";
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(isoString).getTime()) / 1000));
  if (diffSec < 15) return "Just now";
  if (diffSec < 60) return `${diffSec}s ago`;
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}
