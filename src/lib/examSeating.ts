/** Date helpers for the exam seating table, whose column names and date formats vary by term. */

export type SeatingRow = Record<string, string>;

export function getSeatDateText(row: SeatingRow): string {
  return row.exam_date || row["Exam Date"] || row["Date"] || row["col_2"] || "";
}

/** Local midnight of the exam day in ms, or 0 when the date cannot be read. */
export function parseSeatDateMs(raw?: string): number {
  const text = String(raw || "").trim();
  if (!text) return 0;
  const first = text.split(/\s+/)[0];
  const dmy = first.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
  const ymd = first.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  let date: Date;
  if (dmy) {
    const year = dmy[3].length === 2 ? 2000 + Number(dmy[3]) : Number(dmy[3]);
    date = new Date(year, Number(dmy[2]) - 1, Number(dmy[1]));
  } else if (ymd) {
    date = new Date(Number(ymd[1]), Number(ymd[2]) - 1, Number(ymd[3]));
  } else {
    date = new Date(text);
    if (!Number.isNaN(date.getTime())) date.setHours(0, 0, 0, 0);
  }
  return Number.isNaN(date.getTime()) ? 0 : date.getTime();
}

/** Coming exams first (nearest on top), then past ones (latest on top), then undated rows. */
export function sortSeating<T extends SeatingRow>(seating: T[], todayIso: string): T[] {
  const today = parseSeatDateMs(todayIso);
  const rank = (time: number) => (time === 0 ? 2 : time >= today ? 0 : 1);
  return seating
    .map((row) => ({ row, time: parseSeatDateMs(getSeatDateText(row)) }))
    .sort((a, b) => {
      const byGroup = rank(a.time) - rank(b.time);
      if (byGroup !== 0) return byGroup;
      return rank(a.time) === 0 ? a.time - b.time : b.time - a.time;
    })
    .map((x) => x.row);
}

/** The nearest exam from today on, or the most recent one when none is left. */
export function pickNextSeat(
  seating: SeatingRow[],
  todayIso: string
): { row: SeatingRow | undefined; isUpcoming: boolean } {
  const today = parseSeatDateMs(todayIso);
  const dated = seating
    .map((row) => ({ row, time: parseSeatDateMs(getSeatDateText(row)) }))
    .filter((x) => x.time > 0)
    .sort((a, b) => a.time - b.time);
  const upcoming = dated.find((x) => x.time >= today);
  if (upcoming) return { row: upcoming.row, isUpcoming: true };
  return { row: dated.length > 0 ? dated[dated.length - 1].row : seating[0], isUpcoming: false };
}
