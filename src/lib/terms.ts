import type { TermOption, TermOptionsBundle } from "./types";

const startYear = (label: string): number => Number(label.match(/20\d{2}/)?.[0] || 0);

/** The semester before the given one: Even goes back to Odd, Odd to last year's Even. */
export function getPreviousTerm(
  options: TermOptionsBundle,
  yearId: string,
  semId: string
): { yearId: string; semId: string; label: string } | null {
  const sem = options.semesters.find((s) => s.id === semId);
  const year = options.academic_years.find((y) => y.id === yearId);
  if (!sem || !year) return null;
  const find = (word: string) =>
    options.semesters.find((s: TermOption) => s.label.toLowerCase().includes(word));

  if (/even|summer/i.test(sem.label)) {
    const target = find(/summer/i.test(sem.label) ? "even" : "odd");
    return target ? { yearId, semId: target.id, label: `${year.label} ${target.label}` } : null;
  }
  if (/odd/i.test(sem.label)) {
    const target = find("even");
    const prevYear = options.academic_years.find(
      (y) => startYear(y.label) > 0 && startYear(y.label) === startYear(year.label) - 1
    );
    return target && prevYear
      ? { yearId: prevYear.id, semId: target.id, label: `${prevYear.label} ${target.label}` }
      : null;
  }
  return null;
}
