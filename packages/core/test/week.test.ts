import { describe, expect, it } from "vitest";
import { generatePlan } from "../src/planner";
import { householdServings, scaleIngredients } from "../src/portions";
import { buildShoppingList } from "../src/shopping";
import type { Catalog, MealType, Product, Recipe } from "../src/types";
import { generateWeek, NotEligibleError, replaceWeekSlot, type WeekInput, type WeekPlan, type WeekSlot } from "../src/week";
import { baseProfile, catalog, prod, recipe } from "./fixtures";

// Runtime global in Node/vitest; the package compiles with lib ES2022 only (no DOM/Node types).
declare const performance: { now(): number };

const WHEAT = ["wheat", "bread", "toast", "pasta"];

/** Core fixtures with meal types, plus quick breakfasts, quick snacks and one slow breakfast. */
const weekCatalog: Catalog = (() => {
  const main = catalog.recipes.map((r): Recipe => ({
    ...r, mealTypes: r.id === "bread_egg" ? ["breakfast"] : ["lunch", "dinner"],
  }));
  const q = (id: string, meal: MealType, ings: [string, number][], minutes: number) =>
    recipe(ings, { id, minutes, mealTypes: [meal] });
  return {
    ...catalog,
    recipes: [
      ...main,
      q("qb_egg_toast", "breakfast", [["toast", 100], ["egg", 2]], 10),
      q("qb_milk_rice", "breakfast", [["rice", 60], ["milk", 300]], 15),
      q("qb_cheese_tomato", "breakfast", [["cheese", 60], ["tomato", 150]], 5),
      q("qb_egg_potato", "breakfast", [["egg", 3], ["potato", 200]], 20),
      q("slow_breakfast", "breakfast", [["milk", 200], ["rice", 100]], 40),
      q("qs_walnut", "snack", [["walnut", 40]], 2),
      q("qs_cheese", "snack", [["cheese", 50]], 2),
      q("qs_tomato", "snack", [["tomato", 200]], 3),
      q("qs_egg", "snack", [["egg", 2]], 8),
    ],
  };
})();
const recipeById = new Map(weekCatalog.recipes.map((r) => [r.id, r]));
const rec = (id: string | undefined) => recipeById.get(id as string) as Recipe;

const weekInput = (
  o: { mealTypes?: MealType[]; cooksPerWeek?: number; weeklyBudgetCzk?: number } & Partial<WeekInput> = {},
): WeekInput => {
  const { mealTypes = ["dinner"], cooksPerWeek = 3, weeklyBudgetCzk, ...rest } = o;
  return {
    catalog: weekCatalog,
    profile: { ...baseProfile(), mealTypes, cooksPerWeek, ...(weeklyBudgetCzk !== undefined ? { weeklyBudgetCzk } : {}) },
    pantry: [], history: [], today: "2026-11-30", occasions: [], rng: () => 0, ...rest,
  };
};

/**
 * Invariants of every generated week: cook/quick slots carry a recipe, servings and ingredients;
 * leftovers point to a filled cook and carry nothing else; empty slots carry only day, meal,
 * position and kind.
 */
function expectWeekInvariants(w: WeekPlan): void {
  const byPos = new Map(w.slots.map((s) => [s.position, s]));
  for (const s of w.slots) {
    const at = `slot ${s.position} (${s.kind})`;
    if (s.kind === "cook" || s.kind === "quick") {
      expect(s.recipeId, at).toBeDefined();
      expect(typeof s.servings, at).toBe("number");
      expect(s.ingredients, at).toBeDefined();
    } else if (s.kind === "leftover") {
      const cook = byPos.get(s.cookPosition as number);
      expect(cook?.kind, at).toBe("cook");
      expect(cook?.recipeId, at).toBeDefined();
      expect(s.recipeId, at).toBe(cook?.recipeId);
      expect(s.servings, at).toBeUndefined();
      expect("ingredients" in s, at).toBe(false);
    } else {
      expect(Object.keys(s).sort(), at).toEqual(["day", "kind", "meal", "position"]);
    }
  }
}

/** generateWeek plus the shared invariants. */
function gen(input: WeekInput): WeekPlan {
  const w = generateWeek(input);
  expectWeekInvariants(w);
  return w;
}

const cooks = (w: WeekPlan) => w.slots.filter((s) => s.kind === "cook");
const quicks = (w: WeekPlan, meal?: MealType) => w.slots.filter((s) => s.kind === "quick" && (!meal || s.meal === meal));

/** Every quick-slot rule: quick recipe of the meal, ≤ 2 uses, never the same meal on adjacent days, never a cook. */
function expectQuickRules(w: WeekPlan, recipeOf: (id: string | undefined) => Recipe = rec): void {
  const cookIds = new Set(cooks(w).map((s) => s.recipeId));
  const uses = new Map<string, number>();
  for (const s of quicks(w)) {
    const r = recipeOf(s.recipeId);
    expect(r, `quick slot ${s.position}`).toBeDefined();
    expect(r.minutes).toBeLessThanOrEqual(20);
    expect(r.mealTypes ?? []).toContain(s.meal);
    expect(cookIds.has(r.id)).toBe(false);
    uses.set(r.id, (uses.get(r.id) ?? 0) + 1);
    // Judged by recipe and day, whatever the meal: never twice on one day or on adjacent days.
    for (const o of quicks(w)) {
      if (o.position === s.position || o.recipeId !== s.recipeId) continue;
      expect(Math.abs(o.day - s.day), `${r.id} ${s.day}${s.meal}/${o.day}${o.meal}`).toBeGreaterThan(1);
    }
  }
  for (const n of uses.values()) expect(n).toBeLessThanOrEqual(2);
}

/** Every quick recipe tagged both breakfast and snack, so the two meals share one pool. */
const sharedQuickCatalog: Catalog = {
  ...weekCatalog,
  recipes: [
    ...weekCatalog.recipes.map((r): Recipe => (r.minutes <= 20 && (r.mealTypes ?? []).some((m) => m === "breakfast" || m === "snack")
      ? { ...r, mealTypes: ["breakfast", "snack"] } : r)),
    recipe([["milk", 200]], { id: "qx_milk", minutes: 2, mealTypes: ["breakfast", "snack"] }),
    recipe([["potato", 200]], { id: "qx_potato", minutes: 15, mealTypes: ["breakfast", "snack"] }),
  ],
};
const sharedById = new Map(sharedQuickCatalog.recipes.map((r) => [r.id, r]));
const sharedRec = (id: string | undefined) => sharedById.get(id as string) as Recipe;

describe("generateWeek (brief)", () => {
  it("cook servings include leftovers; leftovers share the cook recipe and add no ingredients", () => {
    const w = gen(weekInput({ mealTypes: ["dinner"], cooksPerWeek: 4 }));
    const cook = w.slots[0]!, left = w.slots[1]!;
    expect(cook.servings).toBe(householdServings(baseProfile()) * 2);
    expect(left).toMatchObject({ kind: "leftover", recipeId: cook.recipeId, cookPosition: cook.position });
    expect(left.ingredients ?? []).toEqual([]);
    // Concrete scaling and the leftover's shape.
    expect(cook.ingredients).toEqual(scaleIngredients(rec(cook.recipeId), 4, weekCatalog.products));
    expect(left.servings).toBeUndefined();
    expect("ingredients" in left).toBe(false);
  });

  it("quick slots use quick recipes of that meal, ≤2 uses, never on adjacent days", () => {
    const w = gen(weekInput({ mealTypes: ["breakfast", "dinner"], cooksPerWeek: 4 }));
    const breakfasts = quicks(w, "breakfast");
    expect(breakfasts).toHaveLength(7);
    expect(breakfasts.map((s) => s.day)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(w.warnings).not.toContain("repeats_allowed");
    expectQuickRules(w);
    expect(breakfasts.some((s) => s.recipeId === "slow_breakfast")).toBe(false);
    for (const s of breakfasts) {
      expect(s.servings).toBe(householdServings(baseProfile()));
      expect(s.ingredients).toEqual(scaleIngredients(rec(s.recipeId), 2, weekCatalog.products));
    }
  });

  it("no cook recipe repeats within the week", () => {
    const w = gen(weekInput({ mealTypes: ["lunch", "dinner"], cooksPerWeek: 7 }));
    const ids = cooks(w).map((s) => s.recipeId);
    expect(ids).toHaveLength(7);
    expect(ids.every((id) => id !== undefined)).toBe(true);
    expect(new Set(ids).size).toBe(7);
    expect(w.warnings).not.toContain("not_enough_cooks");
    // Each cook's recipe has its own meal type.
    for (const s of cooks(w)) expect(rec(s.recipeId).mealTypes).toContain(s.meal);
  });

  it("blocked products never appear in any slot", () => {
    const profile = { ...baseProfile(), blockedProductIds: ["wheat"], mealTypes: ["breakfast", "lunch", "snack", "dinner"] as MealType[], cooksPerWeek: 7 };
    const w = gen({ ...weekInput(), profile });
    expect(w.slots).toHaveLength(28);
    for (const s of w.slots) {
      if (s.recipeId === undefined) continue;
      expect(rec(s.recipeId).ingredients.some((i) => WHEAT.includes(i.productId)), `slot ${s.position}`).toBe(false);
      expect((s.ingredients ?? []).some((i) => WHEAT.includes(i.productId))).toBe(false);
    }
    expect(w.shopping.items.some((i) => WHEAT.includes(i.productId))).toBe(false);
    expect(quicks(w).every((s) => s.recipeId !== undefined)).toBe(true);
  });

  it("not_enough_cooks carries minCooks and leaves empty slots", () => {
    const w = gen(weekInput({ mealTypes: ["dinner"], cooksPerWeek: 3 }));
    expect(w.warnings).toContain("not_enough_cooks");
    expect(w.minCooks).toBe(4);
    const empty = w.slots.filter((s) => s.kind === "empty");
    expect(empty).toHaveLength(1);
    expect(empty[0]!.recipeId).toBeUndefined();
    expect(empty[0]!.servings).toBeUndefined();
    expect(empty[0]!.ingredients).toBeUndefined();
    expect(cooks(w)).toHaveLength(3);
    expect(w.slots).toHaveLength(7);
  });

  it("budget swaps never touch occasion slots and keep quick rules", () => {
    const occasions = [
      { day: 2, meal: "dinner" as const, occasion: "birthday" as const },
      { day: 0, meal: "breakfast" as const, occasion: "breakfast_in_bed" as const },
    ];
    const all: MealType[] = ["breakfast", "lunch", "snack", "dinner"];
    const loose = gen(weekInput({ mealTypes: all, cooksPerWeek: 7, weeklyBudgetCzk: 100_000, occasions }));
    const tight = gen(weekInput({ mealTypes: all, cooksPerWeek: 7, weeklyBudgetCzk: 1, occasions }));
    expect(loose.overBudgetCzk).toBe(0);
    // Four quick snacks and five quick breakfasts are enough for the strict repeat rules.
    expect(loose.warnings).not.toContain("repeats_allowed");
    expect(tight.warnings).not.toContain("repeats_allowed");
    expect(tight.shopping.totalCzk).toBeLessThan(loose.shopping.totalCzk);
    expect(tight.overBudgetCzk).toBeCloseTo(tight.shopping.totalCzk - 1, 2);
    for (const w of [loose, tight]) {
      const birthday = w.slots.find((s) => s.occasion === "birthday")!;
      expect(birthday).toMatchObject({ kind: "cook", recipeId: "chicken_pasta" });
      const bib = w.slots.find((s) => s.occasion === "breakfast_in_bed")!;
      expect(bib).toMatchObject({ kind: "quick", day: 0, meal: "breakfast", recipeId: "bread_egg" });
      expectQuickRules(w);
      const cookIds = cooks(w).map((s) => s.recipeId);
      expect(new Set(cookIds).size).toBe(cookIds.length);
      // Leftovers keep following their cook after swaps.
      for (const s of w.slots.filter((x) => x.kind === "leftover")) {
        expect(s.recipeId).toBe(w.slots.find((x) => x.position === s.cookPosition)!.recipeId);
      }
    }
    // The budget is computed over all cooks (with leftover portions) and all quick slots.
    const expected = buildShoppingList(tight.slots.flatMap((s) => s.ingredients ?? []), [], weekCatalog.products);
    expect(tight.shopping).toEqual(expected);
  });

  it("day-6 occasion cook has household servings", () => {
    const w = gen(weekInput({
      mealTypes: ["dinner"], cooksPerWeek: 4, occasions: [{ day: 6, meal: "dinner", occasion: "birthday" }],
    }));
    const s = w.slots.find((x) => x.day === 6)!;
    expect(s).toMatchObject({ kind: "cook", occasion: "birthday", recipeId: "chicken_pasta", leftovers: 0 });
    expect(s.servings).toBe(householdServings(baseProfile()));
    expect(s.ingredients).toEqual(scaleIngredients(rec("chicken_pasta"), 2, weekCatalog.products));
  });

  it("generatePlan behaviour and tests are unchanged", () => {
    // Pinned from the planner before the plan-context extraction.
    let seed = 7;
    const rng = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const a = generatePlan({ catalog, profile: { ...baseProfile(), cooksPerWeek: 7 }, pantry: [], history: [],
      today: "2026-11-30", occasions: [{ slot: 2, occasion: "guests" }], rng });
    expect(a.slots.map((s) => s.recipeId)).toEqual(
      ["toast_cheese", "hazelnut_rice", "chicken_pasta", "potato_cheese", "salmon_potato", "pasta_tomato", "chicken_rice"]);
    expect(a.shopping.totalCzk).toBe(761);
    expect(a.warnings).toEqual([]);
    const b = generatePlan({ catalog, profile: { ...baseProfile(), cooksPerWeek: 5, weeklyBudgetCzk: 100 }, pantry: [],
      history: [], today: "2026-11-30", occasions: [], rng: () => 0.5 });
    expect(b.slots.map((s) => s.recipeId)).toEqual(
      ["potato_cheese", "rice_milk_pudding", "pasta_tomato", "toast_cheese", "rice_veg"]);
    expect(b.shopping.totalCzk).toBe(305);
    expect(b.overBudgetCzk).toBe(205);
  });
});

describe("generateWeek (quick repeats by recipe and day)", () => {
  const both: MealType[] = ["breakfast", "snack", "dinner"];

  it("a recipe tagged breakfast and snack is never repeated on one day or adjacent days (strict)", () => {
    const w = gen({ ...weekInput({ mealTypes: both, cooksPerWeek: 4 }), catalog: sharedQuickCatalog });
    expect(quicks(w)).toHaveLength(14);
    expect(w.warnings).not.toContain("repeats_allowed");
    expectQuickRules(w, sharedRec);
  });

  it("keeps the rule after replacing any quick slot", () => {
    const input = { ...weekInput({ mealTypes: both, cooksPerWeek: 4 }), catalog: sharedQuickCatalog };
    const w = gen(input);
    let strict = 0;
    for (const s of quicks(w)) {
      const r = replaceWeekSlot(input, w, { day: s.day, meal: s.meal });
      expectWeekInvariants(r);
      if (!r.warnings.includes("repeats_allowed")) { expectQuickRules(r, sharedRec); strict++; }
    }
    expect(strict).toBe(quicks(w).length);
  });

  it("the budget swap keeps the rule", () => {
    const w = gen({ ...weekInput({ mealTypes: both, cooksPerWeek: 4, weeklyBudgetCzk: 1 }), catalog: sharedQuickCatalog });
    expect(w.warnings).not.toContain("repeats_allowed");
    expectQuickRules(w, sharedRec);
  });

  it("the relaxed path still fills every quick slot, ending with same-day repeats", () => {
    const one: Catalog = { ...sharedQuickCatalog, recipes: sharedQuickCatalog.recipes.filter((r) =>
      !(r.mealTypes ?? []).includes("snack") || r.id === "qx_milk") };
    const w = gen({ ...weekInput({ mealTypes: both, cooksPerWeek: 4 }), catalog: one });
    expect(quicks(w).map((s) => s.recipeId)).toEqual(Array(14).fill("qx_milk"));
    expect(w.warnings).toContain("repeats_allowed");
    expect(w.warnings).not.toContain("not_enough_recipes");
  });

  it("three shared recipes over breakfast and snack: relaxed, but never three days in a row", () => {
    const three: Catalog = { ...sharedQuickCatalog, recipes: sharedQuickCatalog.recipes.filter((r) =>
      !(r.mealTypes ?? []).includes("snack") || ["qx_milk", "qx_potato", "qs_cheese"].includes(r.id)) };
    const w = gen({ ...weekInput({ mealTypes: both, cooksPerWeek: 4 }), catalog: three });
    expect(quicks(w)).toHaveLength(14);
    expect(w.warnings).toContain("repeats_allowed");
    for (const id of ["qx_milk", "qx_potato", "qs_cheese"]) {
      const days = new Set(quicks(w).filter((s) => s.recipeId === id).map((s) => s.day));
      for (let d = 0; d < 5; d++) expect(days.has(d) && days.has(d + 1) && days.has(d + 2), `${id} from day ${d}`).toBe(false);
    }
    // Never twice on one day either: the same-day level is not needed.
    for (let d = 0; d < 7; d++) {
      const [b, sn] = [quicks(w, "breakfast")[d]!, quicks(w, "snack")[d]!];
      expect(b.recipeId).not.toBe(sn.recipeId);
    }
  });

  it("never makes a three-day run while a weaker relaxation is enough", () => {
    // Two snack recipes over 7 days: alternation (third uses, no adjacent repeat) is enough.
    const two: Catalog = { ...weekCatalog, recipes: weekCatalog.recipes.filter((r) =>
      !(r.mealTypes ?? []).includes("snack") || ["qs_cheese", "qs_tomato"].includes(r.id)) };
    const w = gen({ ...weekInput({ mealTypes: ["snack", "dinner"], cooksPerWeek: 4 }), catalog: two });
    const s = quicks(w, "snack");
    for (let d = 1; d < 7; d++) expect(s[d]!.recipeId).not.toBe(s[d - 1]!.recipeId);
  });
});

describe("generateWeek (rulings)", () => {
  it("relaxes quick repeats with repeats_allowed when the pool is small, still filling every slot", () => {
    const small: Catalog = { ...weekCatalog, recipes: weekCatalog.recipes.filter((r) =>
      !(r.mealTypes ?? []).includes("breakfast") || ["qb_milk_rice", "qb_cheese_tomato"].includes(r.id)) };
    const w = gen({ ...weekInput({ mealTypes: ["breakfast", "dinner"], cooksPerWeek: 4 }), catalog: small });
    const b = quicks(w, "breakfast");
    expect(b.every((s) => s.recipeId === "qb_milk_rice" || s.recipeId === "qb_cheese_tomato")).toBe(true);
    expect(w.warnings).toContain("repeats_allowed");
    // Adjacent days are relaxed before a third use, so two recipes alternate: 4 + 3 uses, never twice in a row.
    for (let d = 1; d < 7; d++) expect(b[d]!.recipeId).not.toBe(b[d - 1]!.recipeId);
  });

  it("allows a third use only when adjacent-day relaxation is not enough", () => {
    const one: Catalog = { ...weekCatalog, recipes: weekCatalog.recipes.filter((r) =>
      !(r.mealTypes ?? []).includes("snack") || r.id === "qs_cheese") };
    const w = gen({ ...weekInput({ mealTypes: ["snack", "dinner"], cooksPerWeek: 4 }), catalog: one });
    expect(quicks(w, "snack").map((s) => s.recipeId)).toEqual(Array(7).fill("qs_cheese"));
    expect(w.warnings).toContain("repeats_allowed");
  });

  it("an empty quick pool turns the quick slots empty and warns not_enough_recipes", () => {
    const none: Catalog = { ...weekCatalog, recipes: weekCatalog.recipes.filter((r) => !(r.mealTypes ?? []).includes("snack")) };
    const w = gen({ ...weekInput({ mealTypes: ["snack", "dinner"], cooksPerWeek: 4 }), catalog: none });
    const snacks = w.slots.filter((s) => s.meal === "snack");
    expect(snacks).toHaveLength(7);
    expect(snacks.every((s) => s.kind === "empty" && s.recipeId === undefined)).toBe(true);
    expect(w.warnings).toContain("not_enough_recipes");
  });

  it("cooks and quick slots avoid recipes from the last 21 days", () => {
    const history = ["chicken_rice", "potato_cheese", "qb_egg_toast"]
      .map((recipeId) => ({ recipeId, cookedOn: "2026-11-25" }));
    const w = gen(weekInput({ mealTypes: ["breakfast", "dinner"], cooksPerWeek: 4, history }));
    const used = new Set(w.slots.map((s) => s.recipeId));
    for (const id of history.map((h) => h.recipeId)) expect(used.has(id)).toBe(false);
    expect(w.warnings).not.toContain("repeats_allowed");
  });

  it("falls back to quick breakfasts without the tag when breakfast_in_bed has no recipe", () => {
    const profile = { ...baseProfile(), blockedProductIds: ["wheat"], mealTypes: ["breakfast", "dinner"] as MealType[], cooksPerWeek: 4 };
    const w = gen({ ...weekInput(), profile, occasions: [{ day: 3, meal: "breakfast", occasion: "breakfast_in_bed" }] });
    const s = w.slots.find((x) => x.day === 3 && x.meal === "breakfast")!;
    expect(s.occasion).toBe("breakfast_in_bed");
    expect(s.recipeId).toBeDefined();
    expect(rec(s.recipeId).mealTypes).toContain("breakfast");
    expect(rec(s.recipeId).minutes).toBeLessThanOrEqual(20);
    expect(w.warnings).toContain("not_enough_recipes");
  });

  it("an occasion cook uses a recipe tagged with that occasion and the slot's meal", () => {
    const w = gen(weekInput({ mealTypes: ["lunch", "dinner"], cooksPerWeek: 5,
      occasions: [{ day: 1, meal: "lunch", occasion: "guests" }] }));
    const s = w.slots.find((x) => x.day === 1 && x.meal === "lunch")!;
    expect(s.kind).toBe("cook");
    expect(rec(s.recipeId).occasions).toContain("guests");
    expect(rec(s.recipeId).mealTypes).toContain("lunch");
  });

  it("cooks use only recipes with their slot's meal type; untyped recipes fit everywhere", () => {
    const typed: Catalog = { ...weekCatalog, recipes: [
      ...weekCatalog.recipes.map((r) => (r.mealTypes?.includes("dinner") ? { ...r, mealTypes: ["lunch"] as MealType[] } : r)),
      recipe([["rice", 100]], { id: "untyped_rice" }),
    ] };
    const w = gen({ ...weekInput({ mealTypes: ["dinner"], cooksPerWeek: 7 }), catalog: typed });
    expect(cooks(w).map((s) => s.recipeId)).toEqual(["untyped_rice"]);
    // Cooks are capped to minCooks (4): the one recipe covers its cook and a leftover.
    expect(w.slots.filter((s) => s.kind === "empty")).toHaveLength(5);
    expect(w.warnings).toContain("not_enough_recipes");
  });

  it("an occasion cook without an occasion recipe falls back to a plain recipe of its meal, keeping the occasion", () => {
    // chicken_pasta is the only birthday recipe; blocking chicken removes it.
    const profile = { ...baseProfile(), blockedProductIds: ["chicken"], mealTypes: ["dinner"] as MealType[], cooksPerWeek: 4 };
    const w = gen({ ...weekInput(), profile, occasions: [{ day: 2, meal: "dinner", occasion: "birthday" }] });
    const s = w.slots.find((x) => x.day === 2)!;
    expect(s).toMatchObject({ kind: "cook", occasion: "birthday" });
    expect(rec(s.recipeId).occasions).not.toContain("birthday");
    expect(rec(s.recipeId).mealTypes).toContain("dinner");
    expect(rec(s.recipeId).ingredients.some((i) => i.productId === "chicken")).toBe(false);
    expect(w.warnings).toContain("not_enough_recipes");
    const ids = cooks(w).map((c) => c.recipeId);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("unfillable cooks become empty together with their leftovers; filled cooks keep their servings", () => {
    const two: Catalog = { ...weekCatalog, recipes: weekCatalog.recipes.filter((r) =>
      !(r.mealTypes ?? []).includes("dinner") || ["rice_veg", "potato_cheese"].includes(r.id)) };
    const w = gen({ ...weekInput({ mealTypes: ["dinner"], cooksPerWeek: 4 }), catalog: two });
    // Layout: cooks on days 0, 2, 4 (each with one leftover) and 6; only the first two get recipes.
    expect(w.slots.map((s) => s.kind)).toEqual(["cook", "leftover", "cook", "leftover", "empty", "empty", "empty"]);
    expect(cooks(w).map((s) => s.servings)).toEqual([4, 4]);
    expect(w.warnings).toContain("not_enough_recipes");
    expect(w.warnings).not.toContain("not_enough_cooks");
    expect(w.minCooks).toBe(4);
  });

  it("caps cooks to the eligible cook recipes: fewer cooks with leftovers fill the week", () => {
    const keep = (ids: string[]): Catalog => ({ ...weekCatalog, recipes: weekCatalog.recipes.filter((r) =>
      !(r.mealTypes ?? []).some((m) => m === "lunch" || m === "dinner") || ids.includes(r.id)) });
    const four = keep(["rice_veg", "potato_cheese", "pasta_tomato", "chicken_rice"]);
    const d = gen({ ...weekInput({ mealTypes: ["dinner"], cooksPerWeek: 7 }), catalog: four });
    expect(d.slots.map((s) => s.kind)).toEqual(["cook", "leftover", "cook", "leftover", "cook", "leftover", "cook"]);
    expect(d.warnings).toContain("not_enough_recipes");
    expect(d.warnings).not.toContain("not_enough_cooks");

    const six = keep(["rice_veg", "potato_cheese", "pasta_tomato", "chicken_rice", "tomato_egg", "walnut_salad"]);
    const ld = gen({ ...weekInput({ mealTypes: ["lunch", "dinner"], cooksPerWeek: 14 }), catalog: six });
    expect(ld.slots.some((s) => s.kind === "empty")).toBe(false);
    expect(cooks(ld)).toHaveLength(6);
    expect(new Set(cooks(ld).map((s) => s.recipeId)).size).toBe(6);
    expect(ld.warnings).toContain("not_enough_recipes");
  });

  it("never caps below minCooks: unfillable cooks then stay empty", () => {
    const one: Catalog = { ...weekCatalog, recipes: weekCatalog.recipes.filter((r) =>
      !(r.mealTypes ?? []).includes("dinner") || r.id === "rice_veg") };
    const w = gen({ ...weekInput({ mealTypes: ["dinner"], cooksPerWeek: 7 }), catalog: one });
    expect(w.slots.map((s) => s.kind)).toEqual(["cook", "leftover", "empty", "empty", "empty", "empty", "empty"]);
    expect(w.warnings).toContain("not_enough_recipes");
    expect(w.warnings).not.toContain("not_enough_cooks");
  });

  it("defaults to dinner when the profile has no mealTypes", () => {
    const profile = { ...baseProfile(), cooksPerWeek: 4 };
    const w = gen({ ...weekInput(), profile });
    expect(w.slots.map((s) => s.meal)).toEqual(Array(7).fill("dinner"));
    expect(w.minCooks).toBe(4);
  });

  it("is deterministic for the same rng and input", () => {
    const mk = () => {
      let seed = 3;
      return gen(weekInput({ mealTypes: ["breakfast", "lunch", "snack", "dinner"], cooksPerWeek: 6,
        rng: () => (seed = (seed * 16807) % 2147483647) / 2147483647 }));
    };
    expect(mk()).toEqual(mk());
  });

  it("returns slots in position order with layout fields intact", () => {
    const w = gen(weekInput({ mealTypes: ["breakfast", "lunch", "snack", "dinner"], cooksPerWeek: 7 }));
    expect(w.slots.map((s) => s.position)).toEqual([...w.slots.map((s) => s.position)].sort((a, b) => a - b));
    for (const s of w.slots) expect(s.position).toBe(s.day * 4 + ["breakfast", "lunch", "snack", "dinner"].indexOf(s.meal));
    for (const s of cooks(w)) expect(s.servings).toBe(2 * (1 + (s.leftovers ?? 0)));
  });

  describe("validation", () => {
    it("throws on an occasion on a snack (layoutWeek)", () => {
      expect(() => gen(weekInput({ mealTypes: ["snack", "dinner"],
        occasions: [{ day: 0, meal: "snack", occasion: "picnic" }] }))).toThrow(/snack/);
    });
    it("throws on an occasion on an unselected meal", () => {
      expect(() => gen(weekInput({ mealTypes: ["dinner"],
        occasions: [{ day: 0, meal: "lunch", occasion: "guests" }] }))).toThrow(/not selected/);
    });
    it("throws on invalid profile fields via the shared validation", () => {
      expect(() => gen({ ...weekInput(), profile: { ...baseProfile(), adults: -1 } })).toThrow(/Invalid adults/);
      expect(() => gen({ ...weekInput(), profile: { ...baseProfile(), weeklyBudgetCzk: NaN } }))
        .toThrow(/Invalid weeklyBudgetCzk/);
    });
    it("cooksPerWeek 0 gives a week of empty main slots", () => {
      const w = gen(weekInput({ mealTypes: ["dinner"], cooksPerWeek: 0 }));
      expect(w.slots.every((s: WeekSlot) => s.kind === "empty" && s.recipeId === undefined)).toBe(true);
      expect(w.warnings).toContain("not_enough_cooks");
      expect(w.shopping.totalCzk).toBe(0);
    });
  });

  describe("performance", () => {
    function syntheticCatalog(): Catalog {
      let seed = 42;
      const rand = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
      const products: Product[] = Array.from({ length: 200 }, (_, i) => {
        const size = 250 * (1 + Math.floor(rand() * 4));
        const price = 20 + Math.floor(rand() * 180);
        return prod(`sp${i}`, [], [{ size, priceCzk: price }, { size: size * 2, priceCzk: Math.round(price * 1.8) }]);
      });
      const meals: MealType[][] = [["lunch", "dinner"], ["dinner"], ["lunch"], ["breakfast"], ["snack"]];
      const recipes: Recipe[] = Array.from({ length: 500 }, (_, i) => recipe(
        Array.from({ length: 8 }, () => [`sp${Math.floor(rand() * 200)}`, 50 + Math.floor(rand() * 400)] as [string, number]),
        { id: `sr${String(i).padStart(3, "0")}`, mealTypes: meals[i % meals.length]!, minutes: i % 5 >= 3 ? 15 : 40 }));
      return { products: new Map(products.map((p) => [p.id, p])), recipes, allergyGroups: [] };
    }
    const big = syntheticCatalog();
    const timed = () => {
      const t0 = performance.now();
      const w = gen({ ...weekInput({ mealTypes: ["breakfast", "lunch", "snack", "dinner"], cooksPerWeek: 7,
        weeklyBudgetCzk: 1 }), catalog: big });
      return { w, ms: performance.now() - t0 };
    };

    it("plans all four meals with 7 cooks over 500 recipes under a tight budget in < 400 ms", () => {
      timed(); // warm-up
      const { w, ms } = timed();
      expect(w.slots).toHaveLength(28);
      expect(w.slots.every((s) => s.kind === "leftover" || s.recipeId !== undefined)).toBe(true);
      expect(ms).toBeLessThan(400);
    });
  });
});

describe("replaceWeekSlot", () => {
  const at = (s: WeekSlot) => ({ day: s.day, meal: s.meal });
  /** Replace and re-check the invariants on the returned plan. */
  const swap = (input: WeekInput, w: WeekPlan, s: WeekSlot, exclude?: string[]) => {
    const r = replaceWeekSlot(input, w, at(s), exclude);
    expectWeekInvariants(r);
    return r;
  };
  const filled = (w: WeekPlan) => w.slots.filter((s) => s.kind === "cook" || s.kind === "quick");

  it("replacing a cook updates all its leftovers, keeps servings and rescales ingredients", () => {
    const input = weekInput({ mealTypes: ["lunch", "dinner"], cooksPerWeek: 4 });
    const w = gen(input);
    const cook = cooks(w).find((c) => w.slots.some((s) => s.cookPosition === c.position)) as WeekSlot;
    const r = swap(input, w, cook);
    const next = r.slots.find((s) => s.position === cook.position) as WeekSlot;
    expect(next.recipeId).not.toBe(cook.recipeId);
    expect(next.kind).toBe("cook");
    expect(next.servings).toBe(cook.servings);
    expect(next.ingredients).toEqual(scaleIngredients(rec(next.recipeId), cook.servings as number, weekCatalog.products));
    const lefts = r.slots.filter((s) => s.cookPosition === cook.position);
    expect(lefts.length).toBeGreaterThan(0);
    expect(lefts.every((s) => s.kind === "leftover" && s.recipeId === next.recipeId)).toBe(true);
    // Nothing else changed, and no cook recipe repeats.
    for (const s of r.slots) if (s.position !== cook.position && s.cookPosition !== cook.position) {
      expect(s).toEqual(w.slots.find((x) => x.position === s.position));
    }
    const ids = cooks(r).map((s) => s.recipeId);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("rebuilds shopping from all filled slots at their servings and recomputes overBudgetCzk", () => {
    const input = weekInput({ mealTypes: ["breakfast", "dinner"], cooksPerWeek: 4, weeklyBudgetCzk: 1 });
    const w = gen(input);
    const cook = cooks(w)[0] as WeekSlot;
    const r = swap(input, w, cook);
    const expected = buildShoppingList(filled(r).flatMap((s) => s.ingredients ?? []), [], weekCatalog.products);
    expect(r.shopping).toEqual(expected);
    expect(r.shopping).not.toEqual(w.shopping);
    expect(r.overBudgetCzk).toBe(Math.round(Math.max(0, expected.totalCzk - 1) * 100) / 100);
    expect(r.overBudgetCzk).toBeGreaterThan(0);
    expect(r.minCooks).toBe(w.minCooks);
  });

  describe("with an explicit recipeId", () => {
    it("puts that recipe in a cook: servings kept, ingredients rescaled, leftovers follow, shopping rebuilt", () => {
      const input = weekInput({ mealTypes: ["lunch", "dinner"], cooksPerWeek: 4, weeklyBudgetCzk: 1 });
      const w = gen(input);
      const cook = cooks(w).find((c) => w.slots.some((s) => s.cookPosition === c.position)) as WeekSlot;
      // A recipe already used elsewhere in the week and recent: an explicit pick ignores both rules.
      const other = cooks(w).find((c) => c.position !== cook.position) as WeekSlot;
      const r = replaceWeekSlot({ ...input, history: [{ recipeId: other.recipeId as string, cookedOn: "2026-11-29" }] },
        w, at(cook), [other.recipeId as string], { recipeId: other.recipeId as string });
      expectWeekInvariants(r);
      const next = r.slots.find((s) => s.position === cook.position) as WeekSlot;
      expect(next).toEqual({ ...cook, recipeId: other.recipeId,
        ingredients: scaleIngredients(rec(other.recipeId), cook.servings as number, weekCatalog.products) });
      expect(r.slots.filter((s) => s.cookPosition === cook.position).every((s) => s.recipeId === other.recipeId)).toBe(true);
      const expected = buildShoppingList(filled(r).flatMap((s) => s.ingredients ?? []), [], weekCatalog.products);
      expect(r.shopping).toEqual(expected);
      expect(r.overBudgetCzk).toBe(Math.round(Math.max(0, expected.totalCzk - 1) * 100) / 100);
      expect(r.warnings).not.toContain("not_enough_recipes");
      expect(r.warnings).not.toContain("repeats_allowed");
    });

    it("the current recipe returns the plan unchanged", () => {
      const input = weekInput({ mealTypes: ["dinner"], cooksPerWeek: 4 });
      const w = gen(input);
      const cook = cooks(w)[0] as WeekSlot;
      expect(replaceWeekSlot(input, w, at(cook), [], { recipeId: cook.recipeId as string })).toBe(w);
      // Unless it no longer fits the household.
      const blocked = rec(cook.recipeId).ingredients.map((i) => i.productId);
      expect(() => replaceWeekSlot({ ...input, profile: { ...input.profile, blockedProductIds: blocked } }, w, at(cook), [],
        { recipeId: cook.recipeId as string })).toThrow(NotEligibleError);
    });

    it("throws NotEligibleError for another meal, a slow quick, a blocked, kid-unfriendly or unknown recipe", () => {
      const input = weekInput({ mealTypes: ["breakfast", "dinner"], cooksPerWeek: 4 });
      const w = gen(input);
      const cook = cooks(w)[0] as WeekSlot, quick = quicks(w, "breakfast")[0] as WeekSlot;
      const bad = (i: WeekInput, s: WeekSlot, recipeId: string) => {
        expect(() => replaceWeekSlot(i, w, at(s), [], { recipeId }), recipeId).toThrow(NotEligibleError);
        expect(() => replaceWeekSlot(i, w, at(s), [], { recipeId }), recipeId).toThrow("not_eligible");
      };
      bad(input, cook, "qb_egg_toast");
      bad(input, quick, "slow_breakfast");
      bad(input, quick, "chicken_rice");
      bad(input, cook, "no_such_recipe");
      bad({ ...input, profile: { ...input.profile, blockedProductIds: ["chicken"] } }, cook, "chicken_rice");
      bad({ ...input, profile: { ...input.profile, kidMode: true } }, cook, "rice_veg");
      // A leftover is still not_replaceable, whatever the recipe.
      const left = gen(weekInput({ mealTypes: ["dinner"], cooksPerWeek: 4 })).slots.find((s) => s.kind === "leftover") as WeekSlot;
      expect(() => replaceWeekSlot(input, w, at(left), [], { recipeId: "chicken_rice" })).toThrow("not_replaceable");
    });

    it("accepts a quick recipe of the slot's meal", () => {
      const input = weekInput({ mealTypes: ["breakfast", "dinner"], cooksPerWeek: 4 });
      const w = gen(input);
      const quick = quicks(w, "breakfast")[0] as WeekSlot;
      const id = ["qb_egg_toast", "qb_milk_rice"].find((x) => x !== quick.recipeId)!;
      const r = replaceWeekSlot(input, w, at(quick), [], { recipeId: id });
      expect(r.slots.find((s) => s.position === quick.position)!.recipeId).toBe(id);
    });
  });

  it("throws not_replaceable for leftover, empty and absent slots", () => {
    const input = weekInput({ mealTypes: ["dinner"], cooksPerWeek: 4 });
    const w = gen(input);
    const left = w.slots.find((s) => s.kind === "leftover") as WeekSlot;
    expect(() => replaceWeekSlot(input, w, at(left))).toThrow("not_replaceable");
    expect(() => replaceWeekSlot(input, w, { day: 0, meal: "snack" })).toThrow("not_replaceable");
    expect(() => replaceWeekSlot(input, w, { day: 9, meal: "dinner" })).toThrow("not_replaceable");
    const few = gen(weekInput({ mealTypes: ["dinner"], cooksPerWeek: 1 }));
    const empty = few.slots.find((s) => s.kind === "empty") as WeekSlot;
    expect(() => replaceWeekSlot(input, few, at(empty))).toThrow("not_replaceable");
  });

  it("a quick replacement keeps the quick rules (≤ 2 uses, non-adjacent, never a cook recipe)", () => {
    const input = weekInput({ mealTypes: ["breakfast", "dinner"], cooksPerWeek: 4 });
    const w = gen(input);
    expect(w.warnings).not.toContain("repeats_allowed");
    let strict = 0;
    for (const s of quicks(w, "breakfast")) {
      const r = swap(input, w, s);
      const after = r.slots.find((x) => x.position === s.position) as WeekSlot;
      expect(after.kind).toBe("quick");
      expect(after.recipeId).not.toBe(s.recipeId);
      expect(after.servings).toBe(2);
      expect(after.ingredients).toEqual(scaleIngredients(rec(after.recipeId), 2, weekCatalog.products));
      // Only the replaced slot differs.
      expect(r.slots.filter((x, i) => x !== w.slots[i] && x.position !== s.position)).toEqual([]);
      if (!r.warnings.includes("repeats_allowed")) { expectQuickRules(r); strict++; }
    }
    expect(strict).toBeGreaterThan(0);
  });

  it("a quick replacement that cannot keep the rules is relaxed with repeats_allowed", () => {
    // 3 quick recipes over 7 days: every day has a neighbour or a full recipe against it.
    const three: Catalog = { ...weekCatalog, recipes: weekCatalog.recipes.filter((r) =>
      !(r.mealTypes ?? []).includes("breakfast") || ["qb_milk_rice", "qb_cheese_tomato", "qb_egg_toast"].includes(r.id)) };
    const input = { ...weekInput({ mealTypes: ["breakfast", "dinner"], cooksPerWeek: 4 }), catalog: three };
    const w = gen(input);
    const results = quicks(w, "breakfast").map((s) => swap(input, w, s));
    expect(results.some((r) => r.warnings.includes("repeats_allowed"))).toBe(true);
    for (const r of results) expect(quicks(r, "breakfast")).toHaveLength(7);
  });

  it("accumulating exclude yields distinct cook recipes", () => {
    const input = weekInput({ mealTypes: ["dinner"], cooksPerWeek: 3 });
    const w = gen(input);
    const cook = cooks(w)[0] as WeekSlot;
    const seen = [cook.recipeId as string];
    for (let i = 0; i < 3; i++) {
      const r = swap(input, w, cook, seen);
      const id = r.slots.find((s) => s.position === cook.position)?.recipeId as string;
      expect(seen).not.toContain(id);
      seen.push(id);
    }
    expect(new Set(seen).size).toBe(seen.length);
  });

  it("accumulating exclude yields distinct quick recipes", () => {
    const input = weekInput({ mealTypes: ["snack", "dinner"], cooksPerWeek: 4 });
    const w = gen(input);
    const q = quicks(w, "snack")[0] as WeekSlot;
    const seen = [q.recipeId as string];
    for (let i = 0; i < 3; i++) {
      const r = swap(input, w, q, seen);
      const id = r.slots.find((s) => s.position === q.position)?.recipeId as string;
      expect(seen).not.toContain(id);
      seen.push(id);
    }
  });

  it("a cook never takes a recipe used by another cook or a quick slot", () => {
    const input = weekInput({ mealTypes: ["dinner"], cooksPerWeek: 3 });
    const w = gen(input);
    const cook = cooks(w)[0] as WeekSlot;
    const others = new Set(cooks(w).filter((c) => c !== cook).map((c) => c.recipeId));
    for (let i = 0; i < 4; i++) {
      const r = swap(input, w, cook, [...(i ? ["x"] : [])]);
      expect(others.has(r.slots.find((s) => s.position === cook.position)?.recipeId)).toBe(false);
    }
  });

  it("with no alternative the plan is unchanged plus not_enough_recipes", () => {
    const input = weekInput({ mealTypes: ["dinner"], cooksPerWeek: 3 });
    const w = gen(input);
    const cook = cooks(w)[0] as WeekSlot;
    const all = weekCatalog.recipes.map((r) => r.id);
    const r = swap(input, w, cook, all);
    expect(r.slots).toEqual(w.slots);
    expect(r.shopping).toEqual(w.shopping);
    expect(r.overBudgetCzk).toBe(w.overBudgetCzk);
    expect(r.warnings).toEqual([...new Set([...w.warnings, "not_enough_recipes"])]);
    const qin = weekInput({ mealTypes: ["snack", "dinner"], cooksPerWeek: 4 });
    const qw = gen(qin);
    const q = quicks(qw, "snack")[0] as WeekSlot;
    const qr = swap(qin, qw, q, all);
    expect(qr.slots).toEqual(qw.slots);
    expect(qr.warnings).toContain("not_enough_recipes");
  });

  it("warnings drop a stale missing_price, deduplicate and keep first-occurrence order", () => {
    const input = weekInput({ mealTypes: ["dinner"], cooksPerWeek: 3 });
    const w = gen(input);
    const stale: WeekPlan = { ...w, warnings: ["missing_price", "not_enough_cooks", "repeats_allowed"] };
    const r = swap(input, stale, cooks(w)[0] as WeekSlot);
    expect(r.warnings).toEqual(["not_enough_cooks", "repeats_allowed"]);
    const again = swap(input, { ...w, warnings: ["repeats_allowed"] }, cooks(w)[0] as WeekSlot, weekCatalog.recipes.map((x) => x.id));
    expect(again.warnings).toEqual(["repeats_allowed", "not_enough_recipes"]);
  });

  it("an occasion cook is replaced within its occasion pool, falling back to a plain recipe with a warning", () => {
    const tagged: Catalog = { ...weekCatalog, recipes: weekCatalog.recipes.map((r) =>
      r.id === "chicken_rice" ? { ...r, occasions: ["birthday"] } : r) };
    const input = { ...weekInput({ mealTypes: ["dinner"], cooksPerWeek: 3, occasions: [{ day: 2, meal: "dinner", occasion: "birthday" }] }), catalog: tagged };
    const w = gen(input);
    const oc = w.slots.find((s) => s.day === 2 && s.meal === "dinner") as WeekSlot;
    expect(["chicken_pasta", "chicken_rice"]).toContain(oc.recipeId);
    const r = swap(input, w, oc);
    const id = r.slots.find((s) => s.position === oc.position)?.recipeId as string;
    expect(["chicken_pasta", "chicken_rice"]).toContain(id);
    expect(id).not.toBe(oc.recipeId);
    const r2 = swap(input, w, oc, ["chicken_pasta", "chicken_rice"]);
    const id2 = r2.slots.find((s) => s.position === oc.position)?.recipeId as string;
    expect(["chicken_pasta", "chicken_rice"]).not.toContain(id2);
    expect(r2.warnings).toContain("not_enough_recipes");
    expect(r2.slots.find((s) => s.position === oc.position)?.occasion).toBe("birthday");
  });

  it("new picks respect an allergen added after the plan was generated (cook and quick)", () => {
    const input = weekInput({ mealTypes: ["breakfast", "dinner"], cooksPerWeek: 4 });
    const w = gen(input);
    const blocked = { ...input, profile: { ...input.profile, blockedProductIds: ["wheat"] } };
    const hasWheat = (id: string | undefined) => rec(id).ingredients.some((i) => WHEAT.includes(i.productId));
    for (const s of filled(w)) {
      const r = swap(blocked, w, s);
      const next = r.slots.find((x) => x.position === s.position) as WeekSlot;
      expect(hasWheat(next.recipeId), `slot ${s.position}`).toBe(false);
      expect((next.ingredients ?? []).some((i) => WHEAT.includes(i.productId))).toBe(false);
    }
  });

  it("does not mutate the input plan", () => {
    const input = weekInput({ mealTypes: ["breakfast", "dinner"], cooksPerWeek: 4 });
    const w = gen(input);
    const before = structuredClone(w);
    for (const s of filled(w)) replaceWeekSlot(input, w, at(s));
    expect(w).toEqual(before);
  });

  it("throws recipe_not_in_catalog when a plan recipe is missing from the catalog", () => {
    const input = weekInput({ mealTypes: ["dinner"], cooksPerWeek: 3 });
    const w = gen(input);
    const [a, b] = cooks(w) as WeekSlot[];
    const without: Catalog = { ...weekCatalog, recipes: weekCatalog.recipes.filter((r) => r.id !== b!.recipeId) };
    expect(() => replaceWeekSlot({ ...input, catalog: without }, w, at(a!))).toThrow("recipe_not_in_catalog");
  });
});
