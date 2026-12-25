import { describe, expect, it } from "vitest";
import { decodeFreeSlotCode, encodeFreeSlotCode, intersectFreeSlots } from "../freeSlots";
import type { TimetableSlot } from "../types";

function makeBusy(daySlots: Record<string, number[]>): Record<string, TimetableSlot[]> {
  const out: Record<string, TimetableSlot[]> = {};
  for (const [day, periods] of Object.entries(daySlots)) {
    out[day] = periods.map((p) => ({
      period_start: p,
      period_end: p,
      start_time: "09:20",
      end_time: "10:10",
      course_code: "SECRET_COURSE_24CS999",
      label: "SECRET_STUDENT_NAME",
      room: "SECRET_ROOM",
    }));
  }
  return out;
}

describe("freeSlots", () => {
  it("encodes EK1- bitmask with zero PII and accurately intersects 3 friends", () => {
    const me = makeBusy({
      MON: [1, 2, 3, 4, 7, 8, 9, 10], // free on P5, P6
      TUE: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
    });
    const friendA = makeBusy({
      MON: [1, 2, 3, 7, 8, 9, 10], // free on P4, P5, P6
      TUE: [1, 2, 5, 6, 7, 8, 9, 10],
    });
    const friendB = makeBusy({
      MON: [1, 2, 3, 4, 6, 7, 8, 9, 10], // free ONLY on P5
      TUE: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
    });

    const codeMe = encodeFreeSlotCode(me);
    const codeA = encodeFreeSlotCode(friendA);
    const codeB = encodeFreeSlotCode(friendB);

    expect(codeMe.startsWith("EK1-")).toBe(true);
    expect(codeMe.length).toBe(15); // "EK1-" + 11 base64 chars (6 days * 11 periods = 66 bits)
    expect(codeMe).not.toContain("SECRET");

    const mMe = decodeFreeSlotCode(codeMe)!;
    const mA = decodeFreeSlotCode(codeA)!;
    const mB = decodeFreeSlotCode(codeB)!;
    expect(mMe).not.toBeNull();

    const { commonMatrix, windows } = intersectFreeSlots([mMe, mA, mB], 10);
    // On MON (day index 0), only P5 (period index 4) is free across all 3
    expect(commonMatrix[0][4]).toBe(true);
    expect(commonMatrix[0][5]).toBe(false);
    // On TUE (day index 1), P3..P4 are busy for me & friendB
    expect(commonMatrix[1].some(Boolean)).toBe(false);

    const monWindow = windows.find((w) => w.day === "MON");
    expect(monWindow).toBeDefined();
    expect(monWindow!.periodStart).toBe(5);
    expect(monWindow!.periodEnd).toBe(5);
    expect(monWindow!.startTime).toBe("11:10");
    expect(monWindow!.endTime).toBe("12:00");
  });
});
