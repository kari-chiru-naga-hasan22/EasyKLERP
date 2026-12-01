import { describe, expect, it } from "vitest";
import { predictExternalMarks } from "../examPredictor";

describe("Internal-to-External Marks Predictor", () => {
  it("computes 60/40 pass threshold (16/40 min external) and Secured/Unreachable states", () => {
    const res = predictExternalMarks({
      internalScored: 52,
      internalMax: 60,
      externalMax: 40,
      minExternalPassPct: 40,
    });

    expect(res.minExternalPassMarks).toBe(16);

    const passRow = res.rows.find((r) => r.grade === "Pass")!;
    expect(passRow.status).toBe("secured");
    expect(passRow.requiredExternal).toBe(16);

    const cRow = res.rows.find((r) => r.grade === "C")!;
    expect(cRow.status).toBe("secured"); // 52 + 16 = 68 >= 50

    const oRow = res.rows.find((r) => r.grade === "O")!;
    expect(oRow.status).toBe("reachable");
    expect(oRow.requiredExternal).toBe(38); // 90 - 52 = 38/40

    // With low internal (20/60), O (90) is unreachable (needs 70/40)
    const lowRes = predictExternalMarks({
      internalScored: 20,
      internalMax: 60,
      externalMax: 40,
    });
    const lowO = lowRes.rows.find((r) => r.grade === "O")!;
    expect(lowO.status).toBe("unreachable");
  });
});
