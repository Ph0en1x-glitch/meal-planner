import { describe, expect, it } from "vitest";
import { minusDays, plusDays, pragueToday } from "../src/dates";

describe("dates", () => {
  it("pragueToday follows Europe/Prague, CET and CEST", () => {
    expect(pragueToday(new Date("2026-11-30T23:30:00Z"))).toBe("2026-12-01");
    expect(pragueToday(new Date("2026-07-01T21:59:00Z"))).toBe("2026-07-01");
  });
  it("minusDays crosses month boundaries", () => {
    expect(minusDays("2026-03-01", 1)).toBe("2026-02-28");
  });
  it("plusDays crosses month and year boundaries", () => {
    expect(plusDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(plusDays("2026-02-28", 7)).toBe("2026-03-07");
  });
});
