import { describe, expect, it } from "vitest";
import type { MealType } from "../src/types";
import { layoutWeek, MEAL_ORDER, type WeekLayout, type WeekOccasion } from "../src/week-layout";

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

  it("lunch+dinner, 7 cooks: exact layout (only the forced day-0 lunch cook; dinner cooks feed the next lunch)", () => {
    const l = layoutWeek(["lunch", "dinner"], 7, []);
    expect(kinds(l)).toBe("0l:c 0d:l 1l:l 1d:c 2l:l 2d:c 3l:l 3d:c 4l:l 4d:c 5l:l 5d:c 6l:l 6d:c");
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

const lunchCooks = (l: WeekLayout) => l.slots.filter(s => s.kind === "cook" && s.meal === "lunch").length;
const chainLengths = (l: WeekLayout) => l.slots.filter(s => s.kind === "cook").map(s => 1 + s.leftovers!);
const sumSq = (xs: number[]) => xs.reduce((a, x) => a + x * x, 0);

/**
 * Every valid full cover of the main slots by chains, by brute force over cook sets: a chain is its cook and the
 * following slots up to the next cook, at most 3, within the cook's day and the next, none from day 6, and every
 * occasion slot is a cook. Returns, per cook count, the best (lunch cooks, sum of squared chain lengths).
 */
function bruteForce(meals: MealType[], occasions: WeekOccasion[]): Map<number, [number, number]> {
  const main: { day: number; meal: MealType; fixed: boolean }[] = [];
  for (let day = 0; day < 7; day++) for (const meal of ["lunch", "dinner"] as const) {
    if (meals.includes(meal)) main.push({ day, meal, fixed: occasions.some(o => o.day === day && o.meal === meal) });
  }
  const n = main.length, both = meals.includes("lunch") && meals.includes("dinner");
  const best = new Map<number, [number, number]>();
  for (let m = 1; m < 1 << n; m += 2) {
    const starts = main.flatMap((_, i) => (m >> i & 1 ? [i] : []));
    if (main.some((s, i) => s.fixed && !(m >> i & 1))) continue;
    let ok = true, lunch = 0, sq = 0;
    starts.forEach((c, k) => {
      const end = (starts[k + 1] ?? n) - 1, len = end - c + 1;
      if (len > 3 || (len > 1 && (main[c]!.day === 6 || main[end]!.day > main[c]!.day + 1))) ok = false;
      if (both && main[c]!.meal === "lunch") lunch++;
      sq += len * len;
    });
    if (!ok) continue;
    const cur = best.get(starts.length);
    if (!cur || lunch < cur[0] || (lunch === cur[0] && sq < cur[1])) best.set(starts.length, [lunch, sq]);
  }
  return best;
}

describe("layoutWeek (cook placement DP)", () => {
  it.each([[5, 2], [6, 1], [7, 1], [8, 1], [9, 2]])("lunch+dinner, %i cooks → %i lunch cooks (brute-force optimum)", (n, lunch) => {
    const l = layoutWeek(["lunch", "dinner"], n, []);
    expect(l.notEnoughCooks).toBe(false);
    expect(l.slots.filter(s => s.kind === "cook")).toHaveLength(n);
    expect(lunchCooks(l)).toBe(lunch);
  });

  it("lunch+dinner, 7 cooks: no dinner cook without leftovers followed by a lunch cook", () => {
    const main = layoutWeek(["lunch", "dinner"], 7, []).slots;
    for (let i = 0; i + 1 < main.length; i++) {
      const [a, b] = [main[i]!, main[i + 1]!];
      expect(a.kind === "cook" && a.meal === "dinner" && a.leftovers === 0 && b.kind === "cook" && b.meal === "lunch", `${a.day}`)
        .toBe(false);
    }
  });

  it("dinner-only, 5 cooks is spread evenly (leftovers apart, not bunched at the end)", () => {
    const k = kinds(layoutWeek(["dinner"], 5, []));
    expect(k).not.toBe("0d:c 1d:c 2d:c 3d:l 4d:c 5d:l 6d:c");
    expect(k).toBe("0d:c 1d:l 2d:c 3d:c 4d:l 5d:c 6d:c");
  });

  it("dinner-only 6 cooks: one leftover, chains as even as possible", () => {
    expect(chainLengths(layoutWeek(["dinner"], 6, [])).sort()).toEqual([1, 1, 1, 1, 1, 2]);
  });

  it("drops the latest plain cooks, never an occasion cook, when cooks are short (mixed fixed cooks)", () => {
    const occ: WeekOccasion[] = [{ day: 3, meal: "dinner", occasion: "guests" }];
    const l = layoutWeek(["dinner"], 3, occ);
    expect(kinds(l)).toBe("0d:c 1d:l 2d:c 3d:c 4d:l 5d:e 6d:e");
    expect(l).toMatchObject({ minCooks: 4, notEnoughCooks: true });
    const ld = layoutWeek(["lunch", "dinner"], 3, [{ day: 5, meal: "lunch", occasion: "picnic" }, { day: 1, meal: "dinner", occasion: "guests" }]);
    expect(ld.slots.filter(s => s.kind === "cook").map(s => `${s.day}${s.meal[0]}`)).toEqual(["0l", "1d", "5l"]);
    expect(ld.slots.find(s => s.day === 5 && s.meal === "lunch")).toMatchObject({ kind: "cook", occasion: "picnic" });
    expect(ld.notEnoughCooks).toBe(true);
  });

  it("spare cooks around mixed occasion cooks keep every occasion a cook", () => {
    const occ: WeekOccasion[] = [{ day: 2, meal: "lunch", occasion: "picnic" }, { day: 4, meal: "dinner", occasion: "birthday" }];
    const l = layoutWeek(["lunch", "dinner"], 7, occ);
    expect(l.slots.filter(s => s.kind === "cook")).toHaveLength(7);
    for (const o of occ) expect(l.slots.find(s => s.day === o.day && s.meal === o.meal)).toMatchObject({ kind: "cook", occasion: o.occasion });
    expect(l.slots.some(s => s.kind === "empty")).toBe(false);
  });

  const configs: [MealType[], WeekOccasion[]][] = [
    [["dinner"], []], [["lunch"], []], [["lunch", "dinner"], []],
    [["dinner"], [{ day: 3, meal: "dinner", occasion: "guests" }]],
    [["lunch", "dinner"], [{ day: 2, meal: "lunch", occasion: "picnic" }]],
    [["lunch", "dinner"], [{ day: 1, meal: "dinner", occasion: "guests" }, { day: 5, meal: "lunch", occasion: "picnic" }]],
    [["breakfast", "lunch", "snack", "dinner"], [{ day: 6, meal: "dinner", occasion: "birthday" }]],
  ];
  it.each(configs)("is optimal against brute force for every cook count (%j %j)", (meals, occasions) => {
    const best = bruteForce(meals, occasions);
    const both = meals.includes("lunch") && meals.includes("dinner");
    for (let cooks = 0; cooks <= 14; cooks++) {
      const l = layoutWeek(meals, cooks, occasions);
      const n = l.slots.filter(s => s.meal === "lunch" || s.meal === "dinner").length;
      const target = Math.min(Math.max(cooks, occasions.filter(o => o.meal !== "breakfast").length), n);
      expect(l.minCooks).toBe(Math.min(...best.keys()));
      if (target < l.minCooks) continue;
      expect(l.notEnoughCooks).toBe(false);
      expect(l.slots.filter(s => s.kind === "cook"), `cooks ${cooks}`).toHaveLength(target);
      const [lunch, sq] = best.get(target)!;
      if (both) expect(lunchCooks(l), `cooks ${cooks}`).toBe(lunch);
      expect(sumSq(chainLengths(l)), `cooks ${cooks}`).toBe(sq);
    }
  });
});
