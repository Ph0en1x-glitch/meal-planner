import { describe, expect, it } from "vitest";
import { createChecks, findCookSlot, redact, safeUuid, slotsOf } from "./e2e.mjs";

const plan = { days: [{ slots: [{ kind: "leftover" }, { kind: "cook", day: 0, meal: "dinner" }] }, { slots: [{ kind: "cook", day: 1 }] }] };

describe("e2e helpers", () => {
  it("flattens slots and finds the first cook", () => {
    expect(slotsOf(plan)).toHaveLength(3);
    expect(findCookSlot(plan)).toEqual({ kind: "cook", day: 0, meal: "dinner" });
    expect(findCookSlot({ days: [{ slots: [{ kind: "empty" }] }] })).toBeUndefined();
  });
  it("collects failures", () => {
    const c = createChecks();
    expect(c.check("a", true)).toBe(true);
    expect(c.check("b", false)).toBe(false);
    expect(c.failures).toEqual(["b"]);
  });
  it("sanitizes ids and redacts tokens", () => {
    expect(safeUuid("ab12-'; drop")).toBe("ab12-d");
    expect(redact("x eyJhbGci.eyJzdWIi.sig-1 y")).toBe("x <token> y");
  });
});
