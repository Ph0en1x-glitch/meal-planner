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

  it("builds the date from formatToParts, whatever the formatted string looks like", () => {
    // An engine whose en-CA format is "12/7/2026": the parts still give the ISO date.
    const usLike = new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Prague", year: "numeric", month: "2-digit", day: "2-digit" });
    expect(usLike.format(nearMidnight)).toBe("12/07/2026");
    expect(pragueToday(nearMidnight, usLike)).toBe("2026-12-07");
  });

  it("falls back to the CET/CEST offset when the parts are unusable", () => {
    const broken = { formatToParts: () => [{ type: "literal", value: "?" }] } as unknown as Intl.DateTimeFormat;
    expect(pragueToday(nearMidnight, broken)).toBe("2026-12-07"); // 23:30 UTC + 1 h (winter)
    expect(pragueToday(new Date("2026-07-01T22:30:00Z"), broken)).toBe("2026-07-02"); // + 2 h (summer)
    expect(pragueToday(new Date("2026-07-01T21:30:00Z"), broken)).toBe("2026-07-01");
    const throwing = { formatToParts: () => { throw new RangeError("no tz data"); } } as unknown as Intl.DateTimeFormat;
    expect(pragueToday(new Date("2026-03-29T00:30:00Z"), throwing)).toBe("2026-03-29"); // before the switch
    expect(pragueToday(new Date("2026-10-24T22:30:00Z"), throwing)).toBe("2026-10-25"); // still summer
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
