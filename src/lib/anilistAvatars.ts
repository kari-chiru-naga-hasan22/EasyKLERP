export interface AniListCharacter {
  id: number;
  name: string;
  imageUrl: string; // prefer image.large ?? image.medium
  fallbackImageUrl?: string;
  favourites?: number;
  animeTitle?: string;
}

export interface AniListPageResult {
  items: AniListCharacter[];
  hasNextPage: boolean;
  page: number;
}

export class AniListRateLimitError extends Error {
  constructor(message = "AniList is busy right now. Wait a few seconds and try again.") {
    super(message);
    this.name = "AniListRateLimitError";
  }
}

export const ANILIST_ENDPOINT = "https://graphql.anilist.co";
export const DEFAULT_PER_PAGE = 36;

const CACHE_TTL_MS = 10 * 60 * 1000;
const LEGACY_AVATAR_STORAGE_KEY = "easyklerp_id_avatar_v1";
const AVATAR_SCOPE_PREFIX = "easyklerp_id_avatar_v2:";
const POPULAR_CACHE_KEY = "easyklerp_anilist_popular_v1";

export const QUICK_CHARACTER_EXAMPLES = [
  "L",
  "Gojo",
  "Luffy",
  "Naruto",
  "Levi",
  "Demon Slayer",
  "One Piece",
  "Jujutsu Kaisen",
];

const POPULAR_QUERY = `
query ($page: Int, $perPage: Int) {
  Page(page: $page, perPage: $perPage) {
    pageInfo { hasNextPage }
    characters(sort: [FAVOURITES_DESC]) {
      id
      name { full }
      image { large medium }
      favourites
      media(perPage: 1, sort: [POPULARITY_DESC]) {
        nodes { title { english romaji } }
      }
    }
  }
}
`;

const DUAL_SEARCH_QUERY = `
query ($search: String, $page: Int, $perPage: Int) {
  characters: Page(page: $page, perPage: $perPage) {
    pageInfo { hasNextPage }
    characters(search: $search, sort: [FAVOURITES_DESC]) {
      id
      name { full }
      image { large medium }
      favourites
      media(perPage: 1, sort: [POPULARITY_DESC]) {
        nodes { title { english romaji } }
      }
    }
  }
  media: Page(page: 1, perPage: 3) {
    media(search: $search, type: ANIME, sort: [POPULARITY_DESC]) {
      title { english romaji }
      characters(page: $page, perPage: 12, sort: [FAVOURITES_DESC]) {
        pageInfo { hasNextPage }
        nodes {
          id
          name { full }
          image { large medium }
          favourites
        }
      }
    }
  }
}
`;

interface CacheEntry {
  at: number;
  data: AniListPageResult;
}

const _queryCache = new Map<string, CacheEntry>();

export function clearAniListCache(): void {
  _queryCache.clear();
}

function pickAnimeTitle(titleObj: any): string | undefined {
  const english = typeof titleObj?.english === "string" ? titleObj.english.trim() : "";
  const romaji = typeof titleObj?.romaji === "string" ? titleObj.romaji.trim() : "";
  return english || romaji || undefined;
}

export function mapAniListCharacter(
  raw: any,
  fallbackAnimeTitle?: string
): AniListCharacter | null {
  const id = Number(raw?.id);
  const name = typeof raw?.name?.full === "string" ? raw.name.full.trim() : "";
  const largeUrl =
    typeof raw?.image?.large === "string" ? raw.image.large.trim() : "";
  const mediumUrl =
    typeof raw?.image?.medium === "string" ? raw.image.medium.trim() : "";
  const imageUrl = largeUrl || mediumUrl;
  const fallbackImageUrl =
    largeUrl && mediumUrl && mediumUrl !== largeUrl ? mediumUrl : undefined;
  if (!Number.isFinite(id) || id <= 0 || !name || !imageUrl) {
    return null;
  }
  const favourites = typeof raw?.favourites === "number" ? raw.favourites : undefined;
  const mediaTitle = pickAnimeTitle(raw?.media?.nodes?.[0]?.title);
  const animeTitle = mediaTitle || fallbackAnimeTitle;
  return {
    id,
    name,
    imageUrl,
    ...(fallbackImageUrl ? { fallbackImageUrl } : {}),
    ...(favourites !== undefined ? { favourites } : {}),
    ...(animeTitle ? { animeTitle } : {}),
  };
}

async function postGraphQL(
  query: string,
  variables: Record<string, unknown>,
  signal?: AbortSignal
): Promise<any> {
  // Plain fetch directly to AniList — NEVER route through src/lib/api.ts fetchJson or ErpHealthProvider
  const res = await fetch(ANILIST_ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({ query, variables }),
    signal,
  });

  if (res.status === 429) {
    throw new AniListRateLimitError();
  }
  if (!res.ok) {
    throw new Error(`Could not load characters from AniList (${res.status}).`);
  }

  const body = await res.json();
  if (Array.isArray(body?.errors) && body.errors.length > 0 && !body?.data) {
    throw new Error(body.errors[0]?.message || "AniList query failed.");
  }
  return body?.data;
}

export async function fetchPopularCharacters(
  page = 1,
  perPage = DEFAULT_PER_PAGE,
  signal?: AbortSignal
): Promise<AniListPageResult> {
  const cacheKey = `popular:${page}:${perPage}`;
  const cached = _queryCache.get(cacheKey);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
    return cached.data;
  }

  const data = await postGraphQL(POPULAR_QUERY, { page, perPage }, signal);
  const pageData = data?.Page;
  const rows: any[] = Array.isArray(pageData?.characters) ? pageData.characters : [];
  const items = rows
    .map((r) => mapAniListCharacter(r))
    .filter((c): c is AniListCharacter => c !== null);
  const hasNextPage = Boolean(pageData?.pageInfo?.hasNextPage);

  const result: AniListPageResult = { items, hasNextPage, page };
  _queryCache.set(cacheKey, { at: Date.now(), data: result });

  // Cache Popular 7 locally so Settings renders instantaneously next visit
  if (page === 1 && items.length >= 7) {
    try {
      localStorage.setItem(POPULAR_CACHE_KEY, JSON.stringify(items.slice(0, 7)));
    } catch {
      // Ignore storage errors
    }
  }

  return result;
}

export async function searchCharacters(
  query: string,
  page = 1,
  perPage = DEFAULT_PER_PAGE,
  signal?: AbortSignal
): Promise<AniListPageResult> {
  const trimmed = query.trim();
  if (!trimmed) {
    return fetchPopularCharacters(page, perPage, signal);
  }

  const cacheKey = `search:${trimmed.toLowerCase()}:${page}:${perPage}`;
  const cached = _queryCache.get(cacheKey);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
    return cached.data;
  }

  const data = await postGraphQL(
    DUAL_SEARCH_QUERY,
    { search: trimmed, page, perPage },
    signal
  );

  const byId = new Map<number, AniListCharacter>();

  // 1) Direct character name matches
  const directRows: any[] = Array.isArray(data?.characters?.characters)
    ? data.characters.characters
    : [];
  for (const row of directRows) {
    const mapped = mapAniListCharacter(row);
    if (mapped) {
      byId.set(mapped.id, mapped);
    }
  }

  // 2) Characters from anime titles matching the query (e.g. "Demon Slayer", "One Piece")
  let mediaHasNext = false;
  const mediaList: any[] = Array.isArray(data?.media?.media) ? data.media.media : [];
  for (const m of mediaList) {
    const animeTitle = pickAnimeTitle(m?.title);
    if (m?.characters?.pageInfo?.hasNextPage) {
      mediaHasNext = true;
    }
    const nodes: any[] = Array.isArray(m?.characters?.nodes) ? m.characters.nodes : [];
    for (const node of nodes) {
      const mapped = mapAniListCharacter(node, animeTitle);
      if (!mapped) continue;
      const existing = byId.get(mapped.id);
      if (!existing) {
        byId.set(mapped.id, mapped);
      } else if (!existing.animeTitle && mapped.animeTitle) {
        byId.set(mapped.id, { ...existing, animeTitle: mapped.animeTitle });
      }
    }
  }

  const items = Array.from(byId.values()).sort(
    (a, b) => (b.favourites ?? 0) - (a.favourites ?? 0)
  );
  const directHasNext = Boolean(data?.characters?.pageInfo?.hasNextPage);
  const result: AniListPageResult = {
    items,
    hasNextPage: directHasNext || mediaHasNext,
    page,
  };

  _queryCache.set(cacheKey, { at: Date.now(), data: result });
  return result;
}

export function getCachedPopular7(): AniListCharacter[] {
  try {
    const raw = localStorage.getItem(POPULAR_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (c) =>
          c &&
          typeof c.id === "number" &&
          typeof c.name === "string" &&
          typeof c.imageUrl === "string" &&
          c.imageUrl.startsWith("https://") &&
          !c.imageUrl.includes("myanimelist.net")
      )
      .slice(0, 7);
  } catch {
    return [];
  }
}

// --- Per-account persistence + cross-device Redis sync + live subscription for IdCard ---

type AvatarListener = (avatar: AniListCharacter | null) => void;
const _listeners = new Set<AvatarListener>();
let _activeScope = "";
let _syncGeneration = 0;

function scopeStorageKey(scope: string): string {
  return `${AVATAR_SCOPE_PREFIX}${scope}`;
}

function isValidAniListUrl(url: unknown): url is string {
  return (
    typeof url === "string" &&
    url.startsWith("https://") &&
    !url.includes("myanimelist.net")
  );
}

function parseStoredCharacter(raw: any): AniListCharacter | null {
  if (!raw || typeof raw !== "object") return null;
  if (raw.type === "photo") return null;
  if (
    typeof raw.id === "number" &&
    raw.id > 0 &&
    typeof raw.name === "string" &&
    raw.name.trim().length > 0 &&
    isValidAniListUrl(raw.imageUrl)
  ) {
    return {
      id: raw.id,
      name: raw.name,
      imageUrl: raw.imageUrl,
      ...(isValidAniListUrl(raw.fallbackImageUrl)
        ? { fallbackImageUrl: raw.fallbackImageUrl }
        : {}),
      ...(typeof raw.favourites === "number" ? { favourites: raw.favourites } : {}),
      ...(typeof raw.animeTitle === "string" ? { animeTitle: raw.animeTitle } : {}),
    };
  }
  return null;
}

function notifyListeners(avatar: AniListCharacter | null): void {
  _listeners.forEach((fn) => {
    try {
      fn(avatar);
    } catch {
      // Ignore subscriber errors
    }
  });
}

function readLocalScopeAvatar(scope: string): AniListCharacter | null {
  if (!scope) return null;
  try {
    const raw = localStorage.getItem(scopeStorageKey(scope));
    if (!raw) return null;
    return parseStoredCharacter(JSON.parse(raw));
  } catch {
    return null;
  }
}

function writeLocalScopeAvatar(scope: string, avatar: AniListCharacter | null): void {
  if (!scope) return;
  try {
    if (avatar) {
      localStorage.setItem(scopeStorageKey(scope), JSON.stringify(avatar));
    } else {
      localStorage.removeItem(scopeStorageKey(scope));
    }
  } catch {
    // Ignore storage quota / private mode errors
  }
}

function clearLegacyGlobalAvatarKey(): void {
  try {
    localStorage.removeItem(LEGACY_AVATAR_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function getActiveAvatarScope(): string {
  return _activeScope;
}

/**
 * Switch the active avatar scope ("demo", "live:<university_id>", or "").
 * Immediately emits that scope's local cache (zero cross-account bleed) and,
 * for authenticated live accounts, pulls the synced avatar from Upstash Redis.
 */
export function setActiveAvatarScope(scope: string): void {
  const nextScope = (scope || "").trim();
  clearLegacyGlobalAvatarKey();
  if (nextScope === _activeScope) return;
  _activeScope = nextScope;
  const gen = ++_syncGeneration;

  // Immediate scoped paint (never leaks previous user's avatar)
  const localAvatar = readLocalScopeAvatar(nextScope);
  notifyListeners(localAvatar);

  // Demo mode and signed-out state stay strictly local
  if (!nextScope.startsWith("live:")) {
    return;
  }

  // Plain fetch — NEVER route through src/lib/api.ts or ErpHealthProvider
  void fetch("/api/preferences/avatar", {
    method: "GET",
    credentials: "include",
    cache: "no-store",
  })
    .then(async (res) => {
      if (!res.ok) return;
      const body = await res.json().catch(() => null);
      if (gen !== _syncGeneration || _activeScope !== nextScope) return;
      if (!body || !body.synced) return;
      const serverAvatar = parseStoredCharacter(body.avatar);
      writeLocalScopeAvatar(nextScope, serverAvatar);
      notifyListeners(serverAvatar);
    })
    .catch(() => {
      // Fail open silently: keep per-student local cache
    });
}

export function getSavedAvatar(): AniListCharacter | null {
  return readLocalScopeAvatar(_activeScope);
}

export function saveAvatar(avatar: AniListCharacter | null): void {
  const scope = _activeScope;
  if (!scope) {
    notifyListeners(null);
    return;
  }
  writeLocalScopeAvatar(scope, avatar);
  notifyListeners(avatar);

  // Demo mode never calls backend preferences API
  if (!scope.startsWith("live:")) {
    return;
  }

  const payload = avatar
    ? {
        type: "anilist",
        id: avatar.id,
        name: avatar.name,
        imageUrl: avatar.imageUrl,
        ...(avatar.fallbackImageUrl ? { fallbackImageUrl: avatar.fallbackImageUrl } : {}),
        ...(avatar.animeTitle ? { animeTitle: avatar.animeTitle } : {}),
      }
    : { type: "photo" };

  // Plain fetch — fail open silently if Redis/network is unavailable
  void fetch("/api/preferences/avatar", {
    method: "PUT",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  }).catch(() => {
    // Keep optimistic local cache on transient error
  });
}

export function subscribeAvatar(listener: AvatarListener): () => void {
  _listeners.add(listener);
  return () => {
    _listeners.delete(listener);
  };
}
