export interface MalCharacter {
  malId: number;
  name: string;
  imageUrl: string; // prefer images.webp.image_url ?? images.jpg.image_url
  favorites?: number;
}

export interface MalPageResult {
  items: MalCharacter[];
  hasNextPage: boolean;
  page: number;
}

export class JikanRateLimitError extends Error {
  constructor(message = "MyAnimeList API is busy right now. Wait a few seconds and try again.") {
    super(message);
    this.name = "JikanRateLimitError";
  }
}

const JIKAN_BASE_URL = "https://api.jikan.moe/v4";
const CACHE_TTL_MS = 10 * 60 * 1000;
const AVATAR_STORAGE_KEY = "easyklerp_id_avatar_v1";

export const QUICK_CHARACTER_EXAMPLES = [
  "Gojo",
  "Luffy",
  "Naruto",
  "Levi",
  "Mikasa",
  "Killua",
  "Itachi",
  "Light",
];

// Fallback Popular 7 so Settings renders instantly even before Jikan responds
export const POPULAR_MAL_CHARACTERS: MalCharacter[] = [
  {
    malId: 417,
    name: "Lelouch Lamperouge",
    imageUrl: "https://cdn.myanimelist.net/images/characters/8/406163.webp",
  },
  {
    malId: 40,
    name: "Luffy",
    imageUrl: "https://cdn.myanimelist.net/images/characters/9/310307.webp",
  },
  {
    malId: 45627,
    name: "Levi",
    imageUrl: "https://cdn.myanimelist.net/images/characters/2/241413.webp",
  },
  {
    malId: 17,
    name: "Naruto Uzumaki",
    imageUrl: "https://cdn.myanimelist.net/images/characters/2/284121.webp",
  },
  {
    malId: 62,
    name: "Roronoa Zoro",
    imageUrl: "https://cdn.myanimelist.net/images/characters/3/100534.webp",
  },
  {
    malId: 164471,
    name: "Satoru Gojo",
    imageUrl: "https://cdn.myanimelist.net/images/characters/15/422168.webp",
  },
  {
    malId: 11,
    name: "Edward Elric",
    imageUrl: "https://cdn.myanimelist.net/images/characters/9/72533.webp",
  },
];

interface CacheEntry {
  at: number;
  data: MalPageResult;
}

const _queryCache = new Map<string, CacheEntry>();

export function clearMalCache(): void {
  _queryCache.clear();
}

export function mapJikanCharacter(raw: any): MalCharacter | null {
  const malId = Number(raw?.mal_id);
  const name = typeof raw?.name === "string" ? raw.name.trim() : "";
  const imageUrl =
    (typeof raw?.images?.webp?.image_url === "string" && raw.images.webp.image_url) ||
    (typeof raw?.images?.jpg?.image_url === "string" && raw.images.jpg.image_url) ||
    "";
  if (!Number.isFinite(malId) || malId <= 0 || !name || !imageUrl) {
    return null;
  }
  const favorites = typeof raw?.favorites === "number" ? raw.favorites : undefined;
  return { malId, name, imageUrl, favorites };
}

async function fetchJikanPage(url: string, signal?: AbortSignal): Promise<MalPageResult> {
  const cached = _queryCache.get(url);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
    return cached.data;
  }

  // Plain fetch directly to Jikan — NEVER route through src/lib/api.ts fetchJson or ErpHealthProvider
  const res = await fetch(url, {
    method: "GET",
    headers: { Accept: "application/json" },
    signal,
  });

  if (res.status === 429) {
    throw new JikanRateLimitError();
  }
  if (!res.ok) {
    throw new Error(`Could not load characters (${res.status}).`);
  }

  const body = await res.json();
  const rows: any[] = Array.isArray(body?.data) ? body.data : [];
  const items = rows
    .map(mapJikanCharacter)
    .filter((item): item is MalCharacter => item !== null);
  const hasNextPage = Boolean(body?.pagination?.has_next_page);
  const page = Number(body?.pagination?.current_page || 1);

  const result: MalPageResult = { items, hasNextPage, page };
  _queryCache.set(url, { at: Date.now(), data: result });
  return result;
}

export function fetchTopCharacters(
  page = 1,
  limit = 24,
  signal?: AbortSignal
): Promise<MalPageResult> {
  const url = `${JIKAN_BASE_URL}/top/characters?page=${page}&limit=${limit}`;
  return fetchJikanPage(url, signal);
}

export function searchCharacters(
  query: string,
  page = 1,
  limit = 24,
  signal?: AbortSignal
): Promise<MalPageResult> {
  const trimmed = query.trim();
  if (!trimmed) {
    return fetchTopCharacters(page, limit, signal);
  }
  const url = `${JIKAN_BASE_URL}/characters?q=${encodeURIComponent(
    trimmed
  )}&order_by=favorites&sort=desc&page=${page}&limit=${limit}`;
  return fetchJikanPage(url, signal);
}

// --- Local persistence + live subscription for IdCard ---

type AvatarListener = (avatar: MalCharacter | null) => void;
const _listeners = new Set<AvatarListener>();

export function getSavedAvatar(): MalCharacter | null {
  try {
    const raw = localStorage.getItem(AVATAR_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed.malId === "number" &&
      typeof parsed.name === "string" &&
      typeof parsed.imageUrl === "string" &&
      parsed.imageUrl.startsWith("https://")
    ) {
      return {
        malId: parsed.malId,
        name: parsed.name,
        imageUrl: parsed.imageUrl,
        favorites: typeof parsed.favorites === "number" ? parsed.favorites : undefined,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function saveAvatar(avatar: MalCharacter | null): void {
  try {
    if (avatar) {
      localStorage.setItem(AVATAR_STORAGE_KEY, JSON.stringify(avatar));
    } else {
      localStorage.removeItem(AVATAR_STORAGE_KEY);
    }
  } catch {
    // Ignore storage quota / private mode errors
  }
  _listeners.forEach((fn) => {
    try {
      fn(avatar);
    } catch {
      // Ignore subscriber errors
    }
  });
}

export function subscribeAvatar(listener: AvatarListener): () => void {
  _listeners.add(listener);
  return () => {
    _listeners.delete(listener);
  };
}
