import { describe, expect, it } from "vitest";
import { classTypeName, fullDate, longDate, plural, readableName, shortDate } from "../text";

describe("readableName", () => {
  it.each([
    ["OBJECT ORIENTED PROGRAMMING - II", "Object Oriented Programming - II"],
    ["DESIGN AND ANALYSIS OF ALGORITHMS", "Design and Analysis of Algorithms"],
    ["AI & ML FOR IOT", "AI & ML for IOT"],
    ["THE ART OF AWS", "The Art of AWS"],
    ["Cloud Computing", "Cloud Computing"],
    ["", ""],
  ])("%s", (raw, shown) => expect(readableName(raw)).toBe(shown));
});

describe("dates and words", () => {
  it("writes dates the same in every time zone", () => {
    expect(longDate("2026-12-24")).toBe("Thursday 24 December");
    expect(shortDate("2026-12-24")).toBe("24 Dec");
    expect(fullDate("2026-12-24T18:30:00Z")).toBe("24 Dec 2026");
    expect(shortDate("not a date")).toBe("not a date");
    expect(fullDate(null)).toBe("");
  });

  it("names counts and class types", () => {
    expect([plural(1, "class", "classes"), plural(3, "class", "classes")]).toEqual(["1 class", "3 classes"]);
    expect([classTypeName("p"), classTypeName("X")]).toEqual(["Practical", "X"]);
  });
});
