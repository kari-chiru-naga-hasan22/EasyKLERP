export type StudioAccentId = "carbon-moss" | "burnished-brass" | "lavender-dusk" | "crimson-slate";

export interface StudioAccentPalette {
  id: StudioAccentId;
  name: string;
  subtitle: string;
  dark: {
    hex: string;
    rgb: string;
    soft: string;
    ring: string;
    fg: string;
  };
  light: {
    hex: string;
    rgb: string;
    soft: string;
    ring: string;
    fg: string;
  };
}

export const STUDIO_ACCENTS: StudioAccentPalette[] = [
  {
    id: "carbon-moss",
    name: "Carbon Moss",
    subtitle: "Botanical Emerald",
    dark: {
      hex: "#2FB379",
      rgb: "47 179 121",
      soft: "rgba(47, 179, 121, 0.14)",
      ring: "rgba(47, 179, 121, 0.45)",
      fg: "#0B0D0C",
    },
    light: {
      hex: "#166B4B",
      rgb: "22 107 75",
      soft: "rgba(22, 107, 75, 0.12)",
      ring: "rgba(22, 107, 75, 0.4)",
      fg: "#FFFFFF",
    },
  },
  {
    id: "burnished-brass",
    name: "Burnished Brass",
    subtitle: "Warm Gold",
    dark: {
      hex: "#E5A93C",
      rgb: "229 169 60",
      soft: "rgba(229, 169, 60, 0.15)",
      ring: "rgba(229, 169, 60, 0.45)",
      fg: "#0B0D0C",
    },
    light: {
      hex: "#B87914",
      rgb: "184 121 20",
      soft: "rgba(184, 121, 20, 0.12)",
      ring: "rgba(184, 121, 20, 0.4)",
      fg: "#FFFFFF",
    },
  },
  {
    id: "lavender-dusk",
    name: "Lavender Dusk",
    subtitle: "Soft Lavender",
    dark: {
      hex: "#C8A8FF",
      rgb: "200 168 255",
      soft: "rgba(200, 168, 255, 0.14)",
      ring: "rgba(200, 168, 255, 0.45)",
      fg: "#0B0D0C",
    },
    light: {
      hex: "#7A56B8",
      rgb: "122 86 184",
      soft: "rgba(122, 86, 184, 0.12)",
      ring: "rgba(122, 86, 184, 0.4)",
      fg: "#FFFFFF",
    },
  },
  {
    id: "crimson-slate",
    name: "Crimson Slate",
    subtitle: "Terracotta Coral",
    dark: {
      hex: "#E06C5A",
      rgb: "224 108 90",
      soft: "rgba(224, 108, 90, 0.14)",
      ring: "rgba(224, 108, 90, 0.45)",
      fg: "#0B0D0C",
    },
    light: {
      hex: "#B84233",
      rgb: "184 66 51",
      soft: "rgba(184, 66, 51, 0.12)",
      ring: "rgba(184, 66, 51, 0.4)",
      fg: "#FFFFFF",
    },
  },
];

const ACCENT_STORAGE_KEY = "easyklerp_studio_accent_v1";

export function getSavedStudioAccent(): StudioAccentId {
  try {
    const raw = localStorage.getItem(ACCENT_STORAGE_KEY);
    if (raw && STUDIO_ACCENTS.some((a) => a.id === raw)) {
      return raw as StudioAccentId;
    }
  } catch {
    // Ignore
  }
  return "carbon-moss";
}

export function getAccentPalette(id: StudioAccentId): StudioAccentPalette {
  return STUDIO_ACCENTS.find((a) => a.id === id) || STUDIO_ACCENTS[0];
}

export function applyStudioAccent(id: StudioAccentId, themeMode: "dark" | "light"): void {
  const palette = getAccentPalette(id);
  const tokens = themeMode === "dark" ? palette.dark : palette.light;
  const root = document.documentElement;
  root.dataset.accent = id;
  root.style.setProperty("--accent-primary", tokens.rgb);
  root.style.setProperty("--accent", tokens.hex);
  root.style.setProperty("--accent-soft", tokens.soft);
  root.style.setProperty("--accent-ring", tokens.ring);
  root.style.setProperty("--accent-fg", tokens.fg);
  try {
    localStorage.setItem(ACCENT_STORAGE_KEY, id);
  } catch {
    // Ignore
  }
}
