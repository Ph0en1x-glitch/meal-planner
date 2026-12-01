import { pragueHour } from "./prague";
import { RECIPES, dinnerWeek, localDate, makePlan } from "./testing/fixtures";
import { defaultSelection, firstSlotOfDay, flattenSlots, slotIndex, stepIndex, todayDay, weekdayIndex } from "./week";

const byId = new Map(RECIPES.map((r) => [r.id, r]));

describe("flattenSlots", () => {
  it("flattens the week in grid order (day, then breakfast → lunch → snack → dinner) with recipes attached", () => {
    const plan = makePlan({
      mealTypes: ["breakfast", "lunch", "dinner"],
      days: {
        0: [
          { meal: "dinner", kind: "cook", recipeId: "r-goulash" },
          { meal: "breakfast", kind: "quick", recipeId: "r-oats" },
          { meal: "lunch", kind: "empty" },
        ],
      },
    });
    const slots = flattenSlots(plan, byId);
    expect(slots.slice(0, 3).map((s) => [s.day, s.meal, s.recipe?.id ?? null])).toEqual([
      [0, "breakfast", "r-oats"],
      [0, "lunch", null],
      [0, "dinner", "r-goulash"],
    ]);
    expect(slots.map((s) => s.index)).toEqual(slots.map((_, i) => i));
    expect(slots[3]).toMatchObject({ day: 1, meal: "dinner" });
  });

  it("keeps a slot whose recipe is unknown (retired or not loaded yet) with recipe null", () => {
    const plan = makePlan({ days: { 0: [{ meal: "dinner", kind: "cook", recipeId: "gone" }] } });
    expect(flattenSlots(plan, byId)[0]).toMatchObject({ recipeId: "gone", recipe: null });
  });

  it("returns [] without a plan", () => {
    expect(flattenSlots(null, byId)).toEqual([]);
  });
});

describe("stepIndex (swipe logic)", () => {
  const slots = flattenSlots(dinnerWeek(), byId);
  it("moves to the next and previous slot in order", () => {
    expect(stepIndex(slots, 2, 1)).toBe(3);
    expect(stepIndex(slots, 2, -1)).toBe(1);
  });
  it("stops at the ends", () => {
    expect(stepIndex(slots, 0, -1)).toBe(0);
    expect(stepIndex(slots, slots.length - 1, 1)).toBe(slots.length - 1);
    expect(stepIndex([], 0, 1)).toBe(-1);
  });
});

describe("selection helpers", () => {
  const plan = makePlan({
    mealTypes: ["breakfast", "dinner"],
    days: {
      2: [
        { meal: "breakfast", kind: "quick", recipeId: "r-oats" },
        { meal: "dinner", kind: "cook", recipeId: "r-soup" },
      ],
    },
  });
  const slots = flattenSlots(plan, byId);

  it("finds today's day in the plan", () => {
    expect(todayDay(plan)).toBe(2);
    expect(todayDay(makePlan({ todayDay: 9 }))).toBeNull();
  });

  it("finds a slot's index and a day's first slot", () => {
    expect(slotIndex(slots, { day: 2, meal: "dinner" })).toBe(3);
    expect(slotIndex(slots, { day: 2, meal: "lunch" })).toBe(-1);
    expect(firstSlotOfDay(slots, 2)).toEqual({ day: 2, meal: "breakfast" });
  });

  it("selects today's upcoming meal by default, the last meal late in the day, else the first slot", () => {
    // That hour today in Prague (UTC+1 in winter, +2 in summer).
    const at = (h: number) => {
      for (const off of [1, 2]) {
        const d = new Date(`${localDate(0)}T${String(h).padStart(2, "0")}:00:00+0${off}:00`);
        if (pragueHour(d) === h) return d;
      }
      throw new Error("no such hour");
    };
    expect(defaultSelection(plan, slots, at(8))).toEqual({ day: 2, meal: "breakfast" });
    expect(defaultSelection(plan, slots, at(18))).toEqual({ day: 2, meal: "dinner" });
    expect(defaultSelection(plan, slots, at(23))).toEqual({ day: 2, meal: "dinner" });
    const old = makePlan({ todayDay: 12 });
    expect(defaultSelection(old, flattenSlots(old, byId), at(8))).toEqual({ day: 0, meal: "dinner" });
  });

  it("maps dates to Monday-first weekday indexes", () => {
    expect(weekdayIndex("2026-12-07")).toBe(0); // a Monday
    expect(weekdayIndex("2026-12-13")).toBe(6);
    expect(weekdayIndex("2027-01-01")).toBe(4); // a Friday
  });
});
