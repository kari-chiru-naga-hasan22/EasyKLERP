export type StudioAccentId = "carbon-moss" | "burnished-brass" | "lavender-dusk" | "crimson-slate";

interface AccentTone {
  hex: string;
  rgb: string;
  /** Text on top of the accent. */
  fg: string;
}

export interface StudioAccentPalette {
  id: StudioAccentId;
  name: string;
  dark: AccentTone;
  light: AccentTone;
}

export const STUDIO_ACCENTS: StudioAccentPalette[] = [
  {
    id: "carbon-moss",
    name: "Green",
    dark: { hex: "#54CB92", rgb: "84 203 146", fg: "12 23 18" },
    light: { hex: "#0E7A4F", rgb: "14 122 79", fg: "255 255 255" },
  },
  {
    id: "burnished-brass",
    name: "Gold",
    dark: { hex: "#DCC860", rgb: "220 200 96", fg: "12 23 18" },
    light: { hex: "#6C6000", rgb: "108 96 0", fg: "255 255 255" },
  },
  {
    id: "lavender-dusk",
    name: "Lavender",
    dark: { hex: "#C5B1FF", rgb: "197 177 255", fg: "12 23 18" },
    light: { hex: "#6D49B0", rgb: "109 73 176", fg: "255 255 255" },
  },
  {
    id: "crimson-slate",
    name: "Rose",
    dark: { hex: "#F5A3C0", rgb: "245 163 192", fg: "12 23 18" },
    light: { hex: "#A33A66", rgb: "163 58 102", fg: "255 255 255" },
  },
];

const ACCENT_STORAGE_KEY = "easyklerp_studio_accent_v1";
const CANVAS = { dark: "#14211C", light: "#F3F6F4" };

export function getSavedStudioAccent(): StudioAccentId {
  try {
    const raw = localStorage.getItem(ACCENT_STORAGE_KEY);
    if (raw && STUDIO_ACCENTS.some((a) => a.id === raw)) return raw as StudioAccentId;
  } catch {
    // Storage is blocked: use the default
  }
  return "carbon-moss";
}

export function getAccentPalette(id: StudioAccentId): StudioAccentPalette {
  return STUDIO_ACCENTS.find((a) => a.id === id) || STUDIO_ACCENTS[0];
}

export function applyStudioAccent(id: StudioAccentId, themeMode: "dark" | "light"): void {
  const tone = getAccentPalette(id)[themeMode];
  const root = document.documentElement;
  root.style.setProperty("--accent-primary", tone.rgb);
  root.style.setProperty("--accent-fg", tone.fg);
  // The browser's own bar on phones follows the page
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", CANVAS[themeMode]);
  try {
    localStorage.setItem(ACCENT_STORAGE_KEY, id);
  } catch {
    // Storage is blocked: the choice lasts for this visit
  }
}
