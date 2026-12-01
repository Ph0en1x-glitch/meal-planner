import { describe, expect, it } from "vitest";
import { layoutWeek, MEAL_ORDER, type WeekLayout } from "../src/week-layout";

const kinds = (l: WeekLayout) => l.slots.map(s => `${s.day}${s.meal[0]}:${s.kind[0]}`).join(" ");

describe("layoutWeek (brief)", () => {
  it("dinner-only, 7 cooks → 7 cooks", () => expect(layoutWeek(["dinner"], 7, []).slots.every(s => s.kind === "cook")).toBe(true));
  it("dinner-only, 4 cooks → cook every other day", () => {
    expect(kinds(layoutWeek(["dinner"], 4, []))).toBe("0d:c 1d:l 2d:c 3d:l 4d:c 5d:l 6d:c");
  });
  it("dinner-only, 3 cooks → day 6 empty + minCooks 4", () => {
    const l = layoutWeek(["dinner"], 3, []);
    expect(kinds(l)).toBe("0d:c 1d:l 2d:c 3d:l 4d:c 5d:l 6d:e");
    expect(l).toMatchObject({ minCooks: 4, notEnoughCooks: true });
  });
  it("lunch+dinner, 5 cooks covers all 14 within freshness", () => {
    const l = layoutWeek(["lunch", "dinner"], 5, []);
    expect(l.minCooks).toBe(5); expect(l.notEnoughCooks).toBe(false);
    const cooks = l.slots.filter(s => s.kind === "cook"); expect(cooks).toHaveLength(5);
    for (const s of l.slots.filter(s => s.kind === "leftover")) {
      const c = l.slots.find(x => x.position === s.cookPosition)!;
      expect(s.day - c.day).toBeGreaterThanOrEqual(0); expect(s.day - c.day).toBeLessThanOrEqual(1);
    }
    for (const c of cooks) expect(c.leftovers).toBeLessThanOrEqual(2);
  });
  it("lunch-only leftovers never pass the next day", () => {
    const l = layoutWeek(["lunch"], 3, []);
    for (const s of l.slots.filter(s => s.kind === "leftover")) expect(s.day - l.slots.find(x => x.position === s.cookPosition)!.day).toBe(1);
    expect(l.minCooks).toBe(4);
  });
  it("breakfast and snack are quick every day", () => {
    const l = layoutWeek(["breakfast", "snack", "dinner"], 7, []);
    expect(l.slots.filter(s => s.kind === "quick")).toHaveLength(14);
    expect(l.slots.map(s => s.position).slice(0, 3)).toEqual([0, 2, 3]);
  });
  it("occasion slots are fixed cooks; day-6 occasion has no leftovers", () => {
    const l = layoutWeek(["dinner"], 4, [{ day: 3, meal: "dinner", occasion: "romantic_dinner" }, { day: 6, meal: "dinner", occasion: "birthday" }]);
    expect(l.slots[3]).toMatchObject({ kind: "cook", occasion: "romantic_dinner" });
    expect(l.slots[6]).toMatchObject({ kind: "cook", occasion: "birthday", leftovers: 0 });
  });
  it("breakfast_in_bed is a quick slot with occasion", () => {
    expect(layoutWeek(["breakfast", "dinner"], 4, [{ day: 5, meal: "breakfast", occasion: "breakfast_in_bed" }]).slots.find(s => s.day === 5 && s.meal === "breakfast"))
      .toMatchObject({ kind: "quick", occasion: "breakfast_in_bed" });
  });
  it.each([
    [["dinner"], 3, [{ day: 1, meal: "lunch", occasion: "guests" }]],          // meal not selected
    [["snack", "dinner"], 3, [{ day: 1, meal: "snack", occasion: "picnic" }]],   // snack occasion
    [["lunch"], 3, [{ day: 1, meal: "lunch", occasion: "breakfast_in_bed" }]],  // wrong meal
    [[], 3, []], [["dinner"], -1, []], [["dinner"], 3, [{ day: 7, meal: "dinner", occasion: "guests" }]],
  ])("rejects invalid input %#", (m, c, o) => expect(() => layoutWeek(m as any, c, o as any)).toThrow());
});

describe("layoutWeek (controller rulings and edges)", () => {
  it("MEAL_ORDER is the grid order", () => expect([...MEAL_ORDER]).toEqual(["breakfast", "lunch", "snack", "dinner"]));

  it("lunch+dinner, 7 cooks: exact layout (splits prefer dinner, then earliest)", () => {
    const l = layoutWeek(["lunch", "dinner"], 7, []);
    expect(kinds(l)).toBe("0l:c 0d:l 1l:l 1d:c 2l:l 2d:c 3l:c 3d:l 4l:l 4d:c 5l:l 5d:c 6l:l 6d:c");
    expect(l).toMatchObject({ minCooks: 5, notEnoughCooks: false });
  });

  it("positions are day*4 + MEAL_ORDER index, with gaps for unselected meals", () => {
    expect(layoutWeek(["dinner"], 7, []).slots.map(s => s.position)).toEqual([3, 7, 11, 15, 19, 23, 27]);
  });

  it("cook leftovers and leftover cookPosition agree", () => {
    const l = layoutWeek(["lunch", "dinner"], 5, []);
    for (const c of l.slots.filter(s => s.kind === "cook")) {
      expect(l.slots.filter(s => s.cookPosition === c.position)).toHaveLength(c.leftovers!);
    }
  });

  it("caps cooks at the number of main slots", () => {
    const l = layoutWeek(["breakfast", "dinner"], 20, []);
    expect(l.slots.filter(s => s.kind === "cook")).toHaveLength(7);
    expect(l.notEnoughCooks).toBe(false);
  });

  it("no main slots → minCooks 0, all quick", () => {
    const l = layoutWeek(["breakfast", "snack"], 0, []);
    expect(l).toMatchObject({ minCooks: 0, notEnoughCooks: false });
    expect(l.slots.every(s => s.kind === "quick")).toBe(true);
  });

  it("0 cooks → every main slot empty", () => {
    const l = layoutWeek(["dinner"], 0, []);
    expect(l.slots.every(s => s.kind === "empty")).toBe(true);
    expect(l.notEnoughCooks).toBe(true);
  });

  it("keeps all occasion cooks when cooksPerWeek is below their count", () => {
    const occ = [0, 2, 4].map(day => ({ day, meal: "dinner" as const, occasion: "guests" as const }));
    const l = layoutWeek(["dinner"], 1, occ);
    expect(kinds(l)).toBe("0d:c 1d:l 2d:c 3d:l 4d:c 5d:l 6d:e");
    expect(l).toMatchObject({ minCooks: 4, notEnoughCooks: true });
  });

  it("occasion cooks count toward cooksPerWeek and leftovers stop before them", () => {
    const l = layoutWeek(["dinner"], 5, [{ day: 3, meal: "dinner", occasion: "romantic_dinner" }, { day: 6, meal: "dinner", occasion: "birthday" }]);
    expect(kinds(l)).toBe("0d:c 1d:l 2d:c 3d:c 4d:l 5d:c 6d:c");
    expect(l).toMatchObject({ minCooks: 5, notEnoughCooks: false });
  });

  it.each([
    [["dessert"], 3, []],                                                     // unknown meal type
    [["dinner", "dinner"], 3, []],                                            // duplicate meal type
    [["dinner"], 2.5, []],                                                    // non-integer cooks
    [["dinner"], 3, [{ day: -1, meal: "dinner", occasion: "guests" }]],
    [["dinner"], 3, [{ day: 1.5, meal: "dinner", occasion: "guests" }]],
    [["dinner"], 3, [{ day: 1, meal: "dinner", occasion: "guests" }, { day: 1, meal: "dinner", occasion: "birthday" }]],
    [["breakfast", "dinner"], 3, [{ day: 1, meal: "breakfast", occasion: "birthday" }]],
    [["dinner"], 3, [{ day: 1, meal: "dinner", occasion: "party" }]],          // unknown occasion
  ])("rejects invalid input (extra) %#", (m, c, o) => expect(() => layoutWeek(m as any, c, o as any)).toThrow());
});
