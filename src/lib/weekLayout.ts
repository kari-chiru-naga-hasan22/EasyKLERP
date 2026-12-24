import { getSlotTimeRange } from "./periodTimings";
import type { TimetableSlot } from "./types";

export interface PlacedSlot {
  slot: TimetableSlot;
  startMin: number;
  endMin: number;
  /** Classes at the same time stand side by side. */
  lane: number;
  lanes: number;
}

export function layoutDay(slots: TimetableSlot[]): { timed: PlacedSlot[]; untimed: TimetableSlot[] } {
  const timed: PlacedSlot[] = [];
  const untimed: TimetableSlot[] = [];
  for (const slot of slots) {
    const { startMin, endMin } = getSlotTimeRange(slot);
    if (startMin >= 0 && endMin > startMin) timed.push({ slot, startMin, endMin, lane: 0, lanes: 1 });
    else untimed.push(slot);
  }
  timed.sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin);

  let group: PlacedSlot[] = [];
  let laneEnds: number[] = [];
  const close = () => {
    group.forEach((p) => (p.lanes = laneEnds.length));
    group = [];
    laneEnds = [];
  };
  for (const p of timed) {
    if (group.length > 0 && p.startMin >= Math.max(...laneEnds)) close();
    const free = laneEnds.findIndex((end) => end <= p.startMin);
    p.lane = free >= 0 ? free : laneEnds.length;
    laneEnds[p.lane] = p.endMin;
    group.push(p);
  }
  close();
  return { timed, untimed };
}
