export type StudioAccentId = "blue" | "violet" | "rose" | "green" | "grey";
type Mode = "dark" | "light";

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
    dark: tone("#151A2B", "#1E2539", "#2C3550", "#EEF1FA", "#B5BED6", "#96A1BE", "#9DB9FF", "#101A38"),
    light: tone("#F2F5FC", "#FFFFFF", "#E4EAF7", "#18203A", "#48536F", "#5B6683", "#2B52C4", "#FFFFFF"),
  },
  {
    id: "violet",
    name: "Violet",
    dark: tone("#1D172B", "#282039", "#393050", "#F2EEFA", "#C3B9D8", "#A599BE", "#CBB5FF", "#23163F"),
    light: tone("#F7F4FC", "#FFFFFF", "#ECE6F7", "#251B3A", "#57496F", "#695C82", "#6B45B5", "#FFFFFF"),
  },
  {
    id: "rose",
    name: "Rose",
    dark: tone("#271820", "#34222C", "#4A323F", "#FAEEF3", "#DAB9C7", "#BF9CAB", "#FFA9C8", "#3D1226"),
    light: tone("#FCF4F7", "#FFFFFF", "#F7E5EC", "#381926", "#6E4657", "#815969", "#AC2F62", "#FFFFFF"),
  },
  {
    id: "green",
    name: "Green",
    dark: tone("#14211C", "#1B2B24", "#25382F", "#ECF2EE", "#B1C0B8", "#8FA097", "#54CB92", "#0C1712"),
    light: tone("#F3F6F4", "#FFFFFF", "#E9EEEB", "#14201B", "#4A5851", "#5E6D65", "#0E7A4F", "#FFFFFF"),
  },
  {
    id: "grey",
    name: "Grey",
    dark: tone("#1D1E20", "#28292C", "#393B3F", "#F3F3F4", "#BFC1C5", "#ABADB2", "#C6C8CD", "#1D1E20"),
    light: tone("#F5F5F6", "#FFFFFF", "#E8E9EB", "#1D1E20", "#505257", "#63656B", "#54575E", "#FFFFFF"),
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

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(" ");

export function applyStudioAccent(id: StudioAccentId, themeMode: Mode): void {
  const t = getAccentPalette(id)[themeMode];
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
