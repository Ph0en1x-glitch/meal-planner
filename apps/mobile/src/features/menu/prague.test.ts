import { addDays, pragueHour, pragueToday } from "./prague";
import { makePlan } from "./testing/fixtures";
import { defaultSelection, flattenSlots, todayDay } from "./week";

describe("Prague calendar", () => {
  // 23:30 UTC on Dec 6 is already 00:30 on Dec 7 in Prague (UTC+1 in winter).
  const nearMidnight = new Date("2026-12-06T23:30:00Z");

  it("gives today's date and hour in Prague, not UTC or the device zone", () => {
    expect(pragueToday(nearMidnight)).toBe("2026-12-07");
    expect(pragueHour(nearMidnight)).toBe(0);
    expect(pragueToday(new Date("2026-07-01T21:59:00Z"))).toBe("2026-07-01"); // 23:59 CEST
    expect(pragueToday(new Date("2026-07-01T22:00:00Z"))).toBe("2026-07-02");
    expect(pragueHour(new Date("2026-07-01T16:30:00Z"))).toBe(18);
  });

  it("adds calendar days across month ends", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });

  it("finds today's plan day and meal by the Prague clock", () => {
    const plan = makePlan({
      mealTypes: ["breakfast", "dinner"],
      days: { 2: [{ meal: "breakfast", kind: "quick", recipeId: "r-oats" }, { meal: "dinner", kind: "cook", recipeId: "r-soup" }] },
    });
    // Rebase the plan so its day 2 is 2026-12-07.
    const shifted = {
      ...plan,
      days: plan.days.map((d) => ({ ...d, date: addDays("2026-12-05", d.day), slots: d.slots.map((s) => ({ ...s, date: addDays("2026-12-05", d.day) })) })),
    };
    expect(todayDay(shifted, nearMidnight)).toBe(2);
    // 00:30 in Prague: breakfast is next, although it is 23:30 (dinner time) in UTC.
    expect(defaultSelection(shifted, flattenSlots(shifted, new Map()), nearMidnight)).toEqual({ day: 2, meal: "breakfast" });
  });
});
