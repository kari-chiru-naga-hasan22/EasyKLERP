import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearMalCache,
  fetchTopCharacters,
  getSavedAvatar,
  JikanRateLimitError,
  mapJikanCharacter,
  saveAvatar,
  searchCharacters,
  subscribeAvatar,
} from "../malAvatars";

describe("malAvatars", () => {
  const storage = new Map<string, string>();

  beforeEach(() => {
    clearMalCache();
    storage.clear();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => storage.set(k, v),
      removeItem: (k: string) => storage.delete(k),
    });
    vi.restoreAllMocks();
  });

  it("maps Jikan characters preferring webp over jpg and skips invalid entries", () => {
    expect(
      mapJikanCharacter({
        mal_id: 164471,
        name: "Satoru Gojo",
        favorites: 50000,
        images: {
          webp: { image_url: "https://cdn.myanimelist.net/gojo.webp" },
          jpg: { image_url: "https://cdn.myanimelist.net/gojo.jpg" },
        },
      })
    ).toEqual({
      malId: 164471,
      name: "Satoru Gojo",
      imageUrl: "https://cdn.myanimelist.net/gojo.webp",
      favorites: 50000,
    });

    expect(
      mapJikanCharacter({
        mal_id: 40,
        name: "Luffy",
        images: { jpg: { image_url: "https://cdn.myanimelist.net/luffy.jpg" } },
      })?.imageUrl
    ).toBe("https://cdn.myanimelist.net/luffy.jpg");

    expect(mapJikanCharacter({ mal_id: 0, name: "Invalid" })).toBeNull();
    expect(mapJikanCharacter({ mal_id: 12, name: "No Image", images: {} })).toBeNull();
  });

  it("fetches top characters and caches repeated requests", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        data: [
          {
            mal_id: 45627,
            name: "Levi",
            favorites: 140000,
            images: { webp: { image_url: "https://cdn.myanimelist.net/levi.webp" } },
          },
        ],
        pagination: { has_next_page: true, current_page: 1 },
      }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const first = await fetchTopCharacters(1, 7);
    const second = await fetchTopCharacters(1, 7);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe("https://api.jikan.moe/v4/top/characters?page=1&limit=7");
    expect(first.hasNextPage).toBe(true);
    expect(second.items[0].name).toBe("Levi");
  });

  it("searches characters and surfaces 429 rate-limit error", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 429 });
    vi.stubGlobal("fetch", fetchMock);

    await expect(searchCharacters("Gojo", 1, 24)).rejects.toBeInstanceOf(JikanRateLimitError);
    expect(fetchMock.mock.calls[0][0]).toContain("q=Gojo&order_by=favorites&sort=desc&page=1&limit=24");
  });

  it("persists selected avatar and notifies subscribers live", () => {
    const listener = vi.fn();
    const unsub = subscribeAvatar(listener);
    const char = {
      malId: 40,
      name: "Monkey D. Luffy",
      imageUrl: "https://cdn.myanimelist.net/luffy.webp",
    };

    saveAvatar(char);
    expect(getSavedAvatar()).toEqual(char);
    expect(listener).toHaveBeenCalledWith(char);

    saveAvatar(null);
    expect(getSavedAvatar()).toBeNull();
    expect(listener).toHaveBeenCalledWith(null);
    unsub();
  });
});
