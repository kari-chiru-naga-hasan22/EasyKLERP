export type StudioAccentId = "blue" | "lavender" | "red" | "green";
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
    id: "lavender",
    name: "Lavender",
    dark: tone("#121018", "#1B1824", "#2E2A3A", "#F8F7FC", "#CCC6DA", "#A8A0B8", "#C8A8FF", "#121018"),
    light: tone("#F3F0F8", "#FFFFFF", "#EAE4F3", "#15111E", "#433C52", "#625A73", "#6B46B0", "#FFFFFF"),
  },
  {
    id: "red",
    name: "Red",
    dark: tone("#150F10", "#1F1819", "#33292B", "#FBF7F7", "#D8C8CA", "#B29EA1", "#FF8A94", "#150F10"),
    light: tone("#F5EFF0", "#FFFFFF", "#EEE3E5", "#180F11", "#4A3B3E", "#68575A", "#C8102E", "#FFFFFF"),
  },
  {
    id: "green",
    name: "Green",
    dark: tone("#0D1411", "#141D18", "#233029", "#F5FAF7", "#C2D4CA", "#96ADA0", "#4ADE80", "#0D1411"),
    light: tone("#EEF4F0", "#FFFFFF", "#E0ECE4", "#0D1712", "#35473E", "#52665C", "#0F6A34", "#FFFFFF"),
  },
];

const STORAGE_KEY = "easyklerp_colour_v2";
const OLD_STORAGE_KEY = "easyklerp_studio_accent_v1";
/** The old default was stored for everybody, so it does not count as a choice. */
const OLD_CHOICES: Record<string, StudioAccentId> = {
  "lavender-dusk": "lavender",
  violet: "lavender",
  "crimson-slate": "red",
  rose: "red",
};

const isId = (raw: string | null): raw is StudioAccentId => STUDIO_ACCENTS.some((a) => a.id === raw);

export function getSavedStudioAccent(): StudioAccentId {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (isId(raw)) return raw;
    return OLD_CHOICES[raw || ""] || OLD_CHOICES[localStorage.getItem(OLD_STORAGE_KEY) || ""] || STUDIO_ACCENTS[0].id;
  } catch {
    return STUDIO_ACCENTS[0].id; // Storage is blocked
  }
}

export function saveStudioAccent(id: StudioAccentId): void {
  try {
    localStorage.setItem(STORAGE_KEY, id);
  } catch {
    // Storage is blocked: the choice lasts for this visit
  }
}

/** What a student picks from: one of the four colours, plus Light/Dark mode. */
export type Look = StudioAccentId;

export const LOOKS: { id: Look; name: string; swatch: string }[] =
  STUDIO_ACCENTS.map((a) => ({ id: a.id, name: a.name, swatch: a.light.hex }));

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

/** Follows the system theme until the student picks Light or Dark. */
export function getSavedTheme(): ThemeMode {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === "dark" || saved === "light") return saved;
  } catch {
    // Storage is blocked
  }
  if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }
  return "light";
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
    "--sheet-accent": channels(palette.light.hex),
  };
  for (const [name, value] of Object.entries(values)) document.documentElement.style.setProperty(name, value);
  // The browser's own bar on phones follows the page
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", t.canvas);
}
