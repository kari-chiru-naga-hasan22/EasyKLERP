const SMALL_WORDS = new Set(["a", "an", "and", "as", "at", "by", "for", "from", "in", "of", "on", "or", "the", "to", "using", "with"]);
const ACRONYMS = new Set(["AI", "ML", "IOT", "DBMS", "SQL", "AWS", "UI", "UX", "VLSI", "CAD", "CNC", "OS", "IT", "ES", "HTML", "CSS", "API", "3D", "2D", "R&D", "KLU", "CRT", "NLP", "LLM", "DSP", "PCB", "IC", "RF", "EV"]);
const ROMAN = /^(?:I{1,3}|IV|VI{0,3}|IX|X)$/;

/** "OBJECT ORIENTED PROGRAMMING - II" becomes "Object Oriented Programming - II". */
export function readableName(name: string | null | undefined): string {
  const text = (name || "").replace(/\s+/g, " ").trim();
  // Names that already mix cases were written by hand
  if (!text || text !== text.toUpperCase()) return text;
  let first = true;
  return text.replace(/[A-Z0-9&']+/g, (word) => {
    const isFirst = first;
    first = false;
    if (ACRONYMS.has(word) || ROMAN.test(word) || /\d/.test(word)) return word;
    const lower = word.toLowerCase();
    if (!isFirst && SMALL_WORDS.has(lower)) return lower;
    return lower.charAt(0).toUpperCase() + lower.slice(1);
  });
}

const asDate = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00Z`);
const format = (iso: string | null | undefined, options: Intl.DateTimeFormatOptions): string => {
  if (!iso) return "";
  const date = asDate(iso);
  return Number.isNaN(date.getTime())
    ? iso
    : new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...options }).format(date);
};

/** "Thursday 24 December" */
export const longDate = (iso?: string | null): string =>
  format(iso, { weekday: "long", day: "numeric", month: "long" }).replace(",", "");

/** "24 Dec" */
export const shortDate = (iso?: string | null): string => format(iso, { day: "numeric", month: "short" });

/** "24 Dec 2026" */
export const fullDate = (iso?: string | null): string =>
  format(iso, { day: "numeric", month: "short", year: "numeric" });

export const plural = (count: number, one: string, many = `${one}s`): string =>
  `${count} ${count === 1 ? one : many}`;

const CLASS_TYPES: Record<string, string> = { L: "Lecture", T: "Tutorial", P: "Practical", S: "Skill" };
export const classTypeName = (ltps: string | null | undefined): string => {
  const key = (ltps || "").trim().toUpperCase();
  return CLASS_TYPES[key] || key;
};
