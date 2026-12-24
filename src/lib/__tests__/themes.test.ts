import { describe, expect, it } from "vitest";
// @ts-expect-error Node modules have no types here, and only the tests use one
import { readFileSync } from "node:fs";
import { slabOf, STUDIO_ACCENTS } from "../themes";

const css: string = readFileSync("src/index.css", "utf8");
const cssBlock = (mode: "dark" | "light") => css.slice(css.indexOf(`[data-theme="${mode}"]`)).split("}")[0];
const cssValue = (mode: "dark" | "light", name: string) =>
  cssBlock(mode).match(new RegExp(`${name}: ([\\d ]+);`))![1].split(" ").map(Number);
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

function contrast(a: number[], b: number[]) {
  const light = (c: number[]) => {
    const [r, g, bl] = c.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [light(a), light(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe.each(STUDIO_ACCENTS.flatMap((p) => (["dark", "light"] as const).map((mode) => ({ name: p.name, mode, p, t: p[mode] }))))(
  "$name, $mode",
  ({ mode, p, t }) => {
    it("keeps every text readable", () => {
      const weak: string[] = [];
      const check = (what: string, text: number[], back: string | number[]) => {
        const ratio = contrast(text, typeof back === "string" ? rgb(back) : back);
        if (ratio < 4.5) weak.push(`${what} on ${back}: ${ratio.toFixed(2)}`);
      };
      for (const back of [t.canvas, t.panel, t.raised]) {
        check("ink", rgb(t.ink), back);
        check("soft", rgb(t.inkSoft), back);
        check("faint", rgb(t.inkFaint), back);
        check("accent", rgb(t.hex), back);
        for (const s of ["safe", "warn", "danger"]) check(s, cssValue(mode, `--status-${s}`), back);
      }
      check("button", rgb(t.fg), t.hex);
      const slab = slabOf(p, mode);
      for (const back of [slab.bg, slab.raised]) {
        for (const c of [p.dark.ink, p.dark.inkSoft, p.dark.hex]) check(`slab ${c}`, rgb(c), back);
        for (const s of ["safe", "warn", "danger"]) check(`slab ${s}`, cssValue("dark", `--status-${s}`), back);
      }
      expect(weak).toEqual([]);
    });
  }
);

it("starts with the same colours before the app has loaded", () => {
  for (const mode of ["dark", "light"] as const) {
    const t = STUDIO_ACCENTS[0][mode];
    expect(cssValue(mode, "--bg-canvas")).toEqual(rgb(t.canvas));
    expect(cssValue(mode, "--bg-surface-1")).toEqual(rgb(t.panel));
    expect(cssValue(mode, "--bg-surface-2")).toEqual(rgb(t.raised));
    expect(cssValue(mode, "--text-primary")).toEqual(rgb(t.ink));
    expect(cssValue(mode, "--text-secondary")).toEqual(rgb(t.inkSoft));
    expect(cssValue(mode, "--text-muted")).toEqual(rgb(t.inkFaint));
    expect(cssValue(mode, "--accent-primary")).toEqual(rgb(t.hex));
    expect(cssValue(mode, "--accent-fg")).toEqual(rgb(t.fg));
    const slab = slabOf(STUDIO_ACCENTS[0], mode);
    expect(cssValue(mode, "--slab-bg")).toEqual(rgb(slab.bg));
    expect(cssValue(mode, "--slab-raised")).toEqual(rgb(slab.raised));
  }
});
