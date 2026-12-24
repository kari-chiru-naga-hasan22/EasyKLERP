export type StudioAccentId = "blue" | "violet" | "rose" | "green" | "grey";
export type ThemeMode = "dark" | "light";

/** A colour choice sets the whole page, not only the buttons. */
interface Tone {
  canvas: string;
  panel: string;
  raised: string;
  ink: string;
  inkSoft: string;
  inkFaint: string;
  /** The accent. */
  hex: string;
  /** Text on top of the accent. */
  fg: string;
}

export interface StudioAccentPalette {
  id: StudioAccentId;
  name: string;
  dark: Tone;
  light: Tone;
}

const tone = (canvas: string, panel: string, raised: string, ink: string, inkSoft: string, inkFaint: string, hex: string, fg: string): Tone => ({
  canvas, panel, raised, ink, inkSoft, inkFaint, hex, fg,
});

// The first one is the default and has to match src/index.css
export const STUDIO_ACCENTS: StudioAccentPalette[] = [
  {
    id: "blue",
    name: "Blue",
    dark: tone("#0F1014", "#17181D", "#2A2C31", "#F7F8FA", "#C5C9D2", "#9EA2AD", "#97A0FF", "#0F1014"),
    light: tone("#EEF0F3", "#FFFFFF", "#E3E6EC", "#0F1014", "#3B3D44", "#5A5D66", "#2B3BFF", "#FFFFFF"),
  },
  {
    id: "violet",
    name: "Violet",
    dark: tone("#110F17", "#1A1822", "#2D2A38", "#F8F7FB", "#CAC5D6", "#A49EB3", "#B79CFF", "#110F17"),
    light: tone("#F1EFF5", "#FFFFFF", "#E8E4EF", "#120F1A", "#413C4D", "#5F596D", "#6D28D9", "#FFFFFF"),
  },
  {
    id: "rose",
    name: "Rose",
    dark: tone("#160F12", "#20181B", "#352A2E", "#FBF7F8", "#D8C7CC", "#B29DA4", "#FF8FB3", "#160F12"),
    light: tone("#F5EFF1", "#FFFFFF", "#EEE3E7", "#190F13", "#4B3B41", "#69575E", "#C2185B", "#FFFFFF"),
  },
  {
    id: "green",
    name: "Green",
    dark: tone("#0E1210", "#161B18", "#28302B", "#F6F9F7", "#C3CEC7", "#9AA89F", "#4FD58C", "#0E1210"),
    light: tone("#EEF2EF", "#FFFFFF", "#E1E8E3", "#0E1411", "#38433C", "#55615A", "#0A7040", "#FFFFFF"),
  },
  {
    id: "grey",
    name: "Grey",
    dark: tone("#101011", "#19191B", "#2C2C2F", "#F7F7F8", "#C8C8CC", "#A1A1A8", "#C8C8CD", "#101011"),
    light: tone("#F0F0F1", "#FFFFFF", "#E5E5E7", "#111112", "#3F3F43", "#5C5C62", "#3F3F46", "#FFFFFF"),
  },
];

const STORAGE_KEY = "easyklerp_colour_v2";
const OLD_STORAGE_KEY = "easyklerp_studio_accent_v1";
/** The old default was stored for everybody, so it does not count as a choice. */
const OLD_CHOICES: Record<string, StudioAccentId> = { "lavender-dusk": "violet", "crimson-slate": "rose" };

const isId = (raw: string | null): raw is StudioAccentId => STUDIO_ACCENTS.some((a) => a.id === raw);

export function getSavedStudioAccent(): StudioAccentId {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (isId(raw)) return raw;
    return OLD_CHOICES[localStorage.getItem(OLD_STORAGE_KEY) || ""] || STUDIO_ACCENTS[0].id;
  } catch {
    return STUDIO_ACCENTS[0].id; // Storage is blocked
  }
}

export function getAccentPalette(id: StudioAccentId): StudioAccentPalette {
  return STUDIO_ACCENTS.find((a) => a.id === id) || STUDIO_ACCENTS[0];
}

/** The black area of a page. In the dark theme the page is black already, so there it is a step lighter. */
export function slabOf(palette: StudioAccentPalette, mode: ThemeMode): { bg: string; raised: string } {
  const { canvas, raised, ink } = palette.dark;
  return mode === "light" ? { bg: canvas, raised } : { bg: mix(raised, canvas, 0.3), raised: mix(raised, ink, 0.06) };
}

function mix(from: string, to: string, share: number): string {
  const part = (hex: string, i: number) => parseInt(hex.slice(i, i + 2), 16);
  return `#${[1, 3, 5]
    .map((i) => Math.round(part(from, i) * (1 - share) + part(to, i) * share).toString(16).padStart(2, "0"))
    .join("")}`;
}

const THEME_KEY = "easyklerp_theme_v2";

/** Light unless the student picked dark. The older key was written for everybody, so it is not a choice. */
export function getSavedTheme(): ThemeMode {
  try {
    return localStorage.getItem(THEME_KEY) === "dark" ? "dark" : "light";
  } catch {
    return "light"; // Storage is blocked
  }
}

export function saveTheme(mode: ThemeMode): void {
  try {
    localStorage.setItem(THEME_KEY, mode);
  } catch {
    // Storage is blocked: the choice lasts for this visit
  }
}

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(" ");

export function applyStudioAccent(id: StudioAccentId, themeMode: ThemeMode): void {
  const palette = getAccentPalette(id);
  const t = palette[themeMode];
  const slab = slabOf(palette, themeMode);
  const ink = channels(t.ink);
  const values: Record<string, string> = {
    "--bg-canvas": channels(t.canvas),
    "--bg-surface-1": channels(t.panel),
    "--bg-surface-2": channels(t.raised),
    "--border-hairline": `rgb(${ink} / ${themeMode === "dark" ? 0.11 : 0.12})`,
    "--border-strong": `rgb(${ink} / ${themeMode === "dark" ? 0.25 : 0.28})`,
    "--text-primary": ink,
    "--text-secondary": channels(t.inkSoft),
    "--text-muted": channels(t.inkFaint),
    "--accent-primary": channels(t.hex),
    "--accent-fg": channels(t.fg),
    "--slab-bg": channels(slab.bg),
    "--slab-raised": channels(slab.raised),
    "--slab-ink": channels(palette.dark.ink),
    "--slab-soft": channels(palette.dark.inkSoft),
    "--slab-faint": channels(palette.dark.inkFaint),
    "--slab-accent": channels(palette.dark.hex),
    "--slab-accent-fg": channels(palette.dark.fg),
  };
  for (const [name, value] of Object.entries(values)) document.documentElement.style.setProperty(name, value);
  // The browser's own bar on phones follows the page
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", t.canvas);
  try {
    localStorage.setItem(STORAGE_KEY, id);
  } catch {
    // Storage is blocked: the choice lasts for this visit
  }
}
