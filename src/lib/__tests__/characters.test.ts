import { beforeEach, describe, expect, it, vi } from "vitest";

const KEY = "easyklerp_character_v1";
const saved = new Map<string, string>();

/** Reads the saved choice again, as a reload does. */
async function reload() {
  vi.resetModules();
  return import("@/lib/characters");
}

describe("the picture on the ID card", () => {
  beforeEach(() => {
    saved.clear();
    const store = {
      get length() {
        return saved.size;
      },
      key: (i: number) => [...saved.keys()][i] ?? null,
      getItem: (k: string) => saved.get(k) ?? null,
      setItem: (k: string, v: string) => void saved.set(k, v),
      removeItem: (k: string) => void saved.delete(k),
    };
    vi.stubGlobal("localStorage", store);
    vi.stubGlobal("sessionStorage", store);
  });

  it("is the ERP photo until a character is chosen", async () => {
    expect((await reload()).getCharacter()).toBeNull();
  });

  it("offers six different characters", async () => {
    const { CHARACTERS } = await reload();
    expect(new Set(CHARACTERS.map((c) => c.id)).size).toBe(6);
  });

  it("keeps the choice after a reload and after signing out", async () => {
    (await reload()).chooseCharacter("mika");
    const { clearAllCache } = await import("@/lib/cache");
    clearAllCache();
    expect((await reload()).getCharacter()?.id).toBe("mika");
  });

  it("goes back to the photo, and ignores a character that does not exist", async () => {
    const first = await reload();
    first.chooseCharacter("ren");
    first.chooseCharacter(null);
    expect(first.getCharacter()).toBeNull();
    expect(saved.has(KEY)).toBe(false);
    saved.set(KEY, "somebody");
    expect((await reload()).getCharacter()).toBeNull();
  });
});
