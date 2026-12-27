import { describe, expect, it } from "vitest";
import { COMPANION_MODULES } from "../modules";

describe("dashboard on-demand loading", () => {
  it("does not trigger heavy companion ERP scrapes on dashboard mount", () => {
    expect(COMPANION_MODULES.dashboard).toEqual([]);
  });

  it("hydrates registered course credits and internals on cgpa tab only", () => {
    expect(COMPANION_MODULES.cgpa).toEqual(["courses"]);
  });

  it("keeps all other tabs strictly on-demand with no extra scrapes", () => {
    expect(COMPANION_MODULES.courses).toEqual([]);
    expect(COMPANION_MODULES.exams).toEqual([]);
    expect(COMPANION_MODULES.fees).toEqual([]);
    expect(COMPANION_MODULES.profile).toEqual([]);
    expect(COMPANION_MODULES.counselling).toEqual([]);
  });
});
