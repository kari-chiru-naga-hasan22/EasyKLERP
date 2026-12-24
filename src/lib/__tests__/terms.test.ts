import { describe, expect, it } from "vitest";
import { getEarlierTerms, studentYears } from "../terms";

const options = {
  academic_years: [
    { id: "32", label: "2027-2028" },
    { id: "31", label: "2008-2009" },
    { id: "29", label: "2026-2027" },
    { id: "19", label: "2025-2026" },
    { id: "16", label: "2024-2025" },
    { id: "15", label: "2023-2024" },
  ],
  semesters: [
    { id: "1", label: "Odd Sem" },
    { id: "2", label: "Even Sem" },
    { id: "3", label: "Summer Term" },
  ],
};

describe("studentYears", () => {
  it("lists a third-year student's own years, newest first", () => {
    const years = studentYears(options.academic_years, "29", 3).map((y) => y.label);
    expect(years).toEqual(["2026-2027", "2025-2026", "2024-2025"]);
  });

  it("keeps the year on screen and copes with an unknown study year", () => {
    expect(studentYears(options.academic_years, "29", 1, "15").map((y) => y.id)).toEqual(["29", "15"]);
    expect(studentYears(options.academic_years, "29", 0).map((y) => y.id)).toEqual(["29", "19", "16", "15"]);
    expect(studentYears(options.academic_years, "", 3)).toHaveLength(6);
  });
});

describe("getEarlierTerms", () => {
  it("walks back one semester at a time", () => {
    expect(getEarlierTerms(options, "29", "2", 4).map((t) => t.label)).toEqual([
      "2026-2027 Odd Sem",
      "2025-2026 Even Sem",
      "2025-2026 Odd Sem",
      "2024-2025 Even Sem",
    ]);
  });
});
