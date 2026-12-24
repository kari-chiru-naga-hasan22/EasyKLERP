import type { TermOption, TermOptionsBundle } from "./types";

const startYear = (label: string): number => Number(label.match(/20\d{2}/)?.[0] || 0);

/**
 * The student's own academic years, newest first. The ERP lists every year since 2007 and the
 * next one, in no order.
 */
export function studentYears(
  years: TermOption[],
  activeYearId: string,
  studyYear: number,
  shownYearId = ""
): TermOption[] {
  const newestFirst = [...years].sort((a, b) => startYear(b.label) - startYear(a.label));
  const active = startYear(years.find((y) => y.id === activeYearId)?.label || "");
  if (!active) return newestFirst;
  const first = active - (studyYear > 0 ? studyYear - 1 : 5);
  return newestFirst.filter(
    (y) => y.id === shownYearId || (startYear(y.label) >= first && startYear(y.label) <= active)
  );
}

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

/** Up to `count` semesters before the given one, newest first. */
export function getEarlierTerms(
  options: TermOptionsBundle,
  yearId: string,
  semId: string,
  count: number
): { yearId: string; semId: string; label: string }[] {
  const earlier: { yearId: string; semId: string; label: string }[] = [];
  let current: { yearId: string; semId: string } | null = { yearId, semId };
  while (current && earlier.length < count) {
    const previous = getPreviousTerm(options, current.yearId, current.semId);
    if (previous) earlier.push(previous);
    current = previous;
  }
  return earlier;
}
