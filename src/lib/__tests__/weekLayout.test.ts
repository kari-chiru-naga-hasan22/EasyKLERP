import { describe, expect, it } from "vitest";
import type { TimetableSlot } from "../types";
import { layoutDay } from "../weekLayout";

const slot = (start_time: string, end_time: string) =>
  ({ course_code: "X", start_time, end_time, period_start: 99, period_end: 99 }) as unknown as TimetableSlot;
const places = (...slots: TimetableSlot[]) => layoutDay(slots).timed.map((p) => [p.startMin, p.lane, p.lanes]);

describe("layoutDay", () => {
  it("gives classes after each other the whole width", () => {
    expect(places(slot("9:20", "11:00"), slot("07:10", "08:50"), slot("11:00", "12:00"))).toEqual([
      [430, 0, 1],
      [560, 0, 1],
      [660, 0, 1],
    ]);
  });

  it("puts classes at the same time side by side, and only those", () => {
    expect(places(slot("9:00", "11:00"), slot("10:00", "12:00"), slot("11:00", "12:00"), slot("13:00", "14:00"))).toEqual([
      [540, 0, 2],
      [600, 1, 2],
      [660, 0, 2],
      [780, 0, 1],
    ]);
  });

  it("keeps classes without a time apart, so none disappears", () => {
    expect(layoutDay([slot("", ""), slot("9:00", "10:00")]).untimed).toHaveLength(1);
  });
});
