import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  ANILIST_ENDPOINT,
  AniListRateLimitError,
  clearAniListCache,
  fetchPopularCharacters,
  getSavedAvatar,
  mapAniListCharacter,
  saveAvatar,
  searchCharacters,
  setActiveAvatarScope,
  subscribeAvatar,
} from "../anilistAvatars";

describe("anilistAvatars", () => {
  const storage = new Map<string, string>();

  beforeEach(() => {
    clearAniListCache();
    storage.clear();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => storage.set(k, v),
      removeItem: (k: string) => storage.delete(k),
    });
    vi.restoreAllMocks();
    setActiveAvatarScope("");
  });

  it("maps AniList characters preferring large over medium with fallbackImageUrl", () => {
    expect(
      mapAniListCharacter({
        id: 127691,
        name: { full: "Satoru Gojo" },
        favourites: 55000,
        image: {
          large: "https://s4.anilist.co/file/anilistcdn/character/large/gojo.png",
          medium: "https://s4.anilist.co/file/anilistcdn/character/medium/gojo.png",
        },
        media: { nodes: [{ title: { english: "JUJUTSU KAISEN", romaji: "Jujutsu Kaisen" } }] },
      })
    ).toEqual({
      id: 127691,
      name: "Satoru Gojo",
      imageUrl: "https://s4.anilist.co/file/anilistcdn/character/large/gojo.png",
      fallbackImageUrl: "https://s4.anilist.co/file/anilistcdn/character/medium/gojo.png",
      favourites: 55000,
      animeTitle: "JUJUTSU KAISEN",
    });

    expect(
      mapAniListCharacter({
        id: 71,
        name: { full: "L Lawliet" },
        image: { medium: "https://s4.anilist.co/file/anilistcdn/character/medium/l.png" },
      })?.imageUrl
    ).toBe("https://s4.anilist.co/file/anilistcdn/character/medium/l.png");

    expect(mapAniListCharacter({ id: 0, name: { full: "Bad" } })).toBeNull();
    expect(mapAniListCharacter({ id: 1, name: { full: "No Image" }, image: {} })).toBeNull();
  });

  it("fetches popular endless feed with perPage 36 and caches repeated calls", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        data: {
          Page: {
            pageInfo: { hasNextPage: true },
            characters: [
              {
                id: 45627,
                name: { full: "Levi" },
                favourites: 120000,
                image: { large: "https://s4.anilist.co/file/anilistcdn/character/large/levi.jpg" },
                media: { nodes: [{ title: { english: "Attack on Titan" } }] },
              },
            ],
          },
        },
      }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const first = await fetchPopularCharacters(1, 36);
    const second = await fetchPopularCharacters(1, 36);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe(ANILIST_ENDPOINT);
    expect(first.hasNextPage).toBe(true);
    expect(second.items[0].name).toBe("Levi");
  });

  it("runs dual character & anime search, deduplicates by id, and sorts by favourites", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        data: {
          characters: {
            pageInfo: { hasNextPage: false },
            characters: [
              {
                id: 1,
                name: { full: "Tanjiro Kamado" },
                favourites: 50000,
                image: { large: "https://s4.anilist.co/tanjiro.jpg" },
              },
            ],
          },
          media: {
            media: [
              {
                title: { english: "Demon Slayer: Kimetsu no Yaiba" },
                characters: {
                  pageInfo: { hasNextPage: true },
                  nodes: [
                    {
                      id: 1,
                      name: { full: "Tanjiro Kamado" },
                      favourites: 50000,
                      image: { large: "https://s4.anilist.co/tanjiro.jpg" },
                    },
                    {
                      id: 2,
                      name: { full: "Nezuko Kamado" },
                      favourites: 60000,
                      image: { large: "https://s4.anilist.co/nezuko.jpg" },
                    },
                  ],
                },
              },
            ],
          },
        },
      }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const res = await searchCharacters("Demon Slayer", 1, 36);
    expect(res.items.map((c) => c.id)).toEqual([2, 1]);
    expect(res.items[1].animeTitle).toBe("Demon Slayer: Kimetsu no Yaiba");
    expect(res.hasNextPage).toBe(true);
  });

  it("raises AniListRateLimitError on HTTP 429", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 429 }));
    await expect(searchCharacters("L", 1, 36)).rejects.toBeInstanceOf(AniListRateLimitError);
  });

  it("strictly isolates avatars per student, isolates demo, and clears legacy global key", () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ avatar: { type: "photo" }, synced: true }),
    });
    vi.stubGlobal("fetch", fetchMock);

    // Seed legacy unscoped key — must be cleared and never bleed into students
    storage.set(
      "easyklerp_id_avatar_v1",
      JSON.stringify({ id: 99, name: "Legacy", imageUrl: "https://s4.anilist.co/legacy.png" })
    );

    const listener = vi.fn();
    const unsub = subscribeAvatar(listener);

    // Student A picks Luffy
    setActiveAvatarScope("live:2300031111");
    expect(storage.has("easyklerp_id_avatar_v1")).toBe(false);
    expect(getSavedAvatar()).toBeNull();
    const luffy = {
      id: 40,
      name: "Monkey D. Luffy",
      imageUrl: "https://s4.anilist.co/file/anilistcdn/character/large/luffy.png",
      animeTitle: "One Piece",
    };
    saveAvatar(luffy);
    expect(getSavedAvatar()).toEqual(luffy);
    expect(listener).toHaveBeenCalledWith(luffy);

    // Switch to Student B — zero bleed from Student A!
    setActiveAvatarScope("live:2300032222");
    expect(getSavedAvatar()).toBeNull();
    expect(listener).toHaveBeenCalledWith(null);

    // Demo mode stays strictly local and NEVER calls /api/preferences/avatar
    const callsBeforeDemo = fetchMock.mock.calls.length;
    setActiveAvatarScope("demo");
    saveAvatar({
      id: 71,
      name: "L Lawliet",
      imageUrl: "https://s4.anilist.co/file/anilistcdn/character/large/l.png",
    });
    expect(fetchMock).toHaveBeenCalledTimes(callsBeforeDemo);

    // Student A still has Luffy locally
    setActiveAvatarScope("live:2300031111");
    expect(getSavedAvatar()?.id).toBe(40);
    unsub();
  });
});
