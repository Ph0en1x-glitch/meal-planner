import { describe, expect, it } from "vitest";
import { generatePlan, rankCandidates, type PlanInput } from "../src/planner";
import { householdServings, scaleIngredients } from "../src/portions";
import { buildShoppingList } from "../src/shopping";
import type { Catalog, Product, Recipe } from "../src/types";
import { baseProfile, catalog, prod, recipe, withProducts } from "./fixtures";

// Runtime global in Node/vitest; the package compiles with lib ES2022 only (no DOM/Node types).
declare const performance: { now(): number };

const input = (o: Partial<PlanInput> = {}): PlanInput => ({ catalog, profile: baseProfile(), pantry: [],
  history: [], today: "2026-11-30", occasions: [], rng: () => 0, ...o });

const byId = (id: string) => catalog.recipes.find((r) => r.id === id)!;
const standaloneCost = (id: string) =>
  buildShoppingList(scaleIngredients(byId(id), 2, catalog.products), [], catalog.products).totalCzk;

describe("generatePlan (brief)", () => {
  it("returns cooksPerWeek distinct recipes", () => {
    const p = generatePlan(input());
    expect(p.slots).toHaveLength(3);
    expect(new Set(p.slots.map(s => s.recipeId)).size).toBe(3);
  });
  it("never includes a blocked product, even with few recipes left", () => {
    const p = generatePlan(input({ profile: { ...baseProfile(), blockedProductIds: ["wheat","chicken","milk"], cooksPerWeek: 7 } }));
    const used = p.slots.flatMap(s => s.ingredients.map(i => i.productId));
    expect(used.some(id => ["wheat","bread","pasta","toast","chicken","milk"].includes(id))).toBe(false);
    expect(p.warnings).toContain("not_enough_recipes");
  });
  it("allows repeats when history exhausts the pool", () => {
    const history = catalog.recipes.map(r => ({ recipeId: r.id, cookedOn: "2026-11-25" }));
    const p = generatePlan(input({ history }));
    expect(p.slots).toHaveLength(3);
    expect(p.warnings).toContain("repeats_allowed");
  });
  it("puts an occasion recipe into the requested slot", () => {
    const p = generatePlan(input({ occasions: [{ slot: 1, occasion: "romantic_dinner" }] }));
    expect(catalog.recipes.find(r => r.id === p.slots[1]!.recipeId)!.occasions).toContain("romantic_dinner");
  });
  it("swaps toward cheaper recipes under a tight budget and reports the overrun", () => {
    const loose = generatePlan(input({ profile: { ...baseProfile(), weeklyBudgetCzk: 10000 } }));
    const tight = generatePlan(input({ profile: { ...baseProfile(), weeklyBudgetCzk: 1 } }));
    expect(tight.shopping.totalCzk).toBeLessThanOrEqual(loose.shopping.totalCzk);
    expect(tight.overBudgetCzk).toBe(tight.shopping.totalCzk - 1);
  });
  it("is deterministic for the same rng", () => {
    expect(generatePlan(input())).toEqual(generatePlan(input()));
  });
});

describe("generatePlan (rulings)", () => {
  describe("input validation", () => {
    it.each([-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])("throws on cooksPerWeek %s", (cooksPerWeek) => {
      expect(() => generatePlan(input({ profile: { ...baseProfile(), cooksPerWeek } }))).toThrow(/cooksPerWeek/);
    });
    it("cooksPerWeek 0 gives an empty plan", () => {
      const p = generatePlan(input({ profile: { ...baseProfile(), cooksPerWeek: 0 } }));
      expect(p.slots).toEqual([]);
      expect(p.shopping.totalCzk).toBe(0);
      expect(p.overBudgetCzk).toBe(0);
      expect(p.warnings).toEqual([]);
    });
    it.each([-1, 3, 0.5])("throws on occasion slot %s out of range or non-integer", (slot) => {
      expect(() => generatePlan(input({ occasions: [{ slot, occasion: "guests" }] }))).toThrow(/slot/);
    });
    it("throws on duplicate occasion slots", () => {
      expect(() => generatePlan(input({ occasions: [
        { slot: 1, occasion: "guests" }, { slot: 1, occasion: "birthday" }] }))).toThrow(/slot/);
    });
    it("propagates malformed history dates", () => {
      expect(() => generatePlan(input({ history: [{ recipeId: "tomato_egg", cookedOn: "2026-13-01" }] })))
        .toThrow(/Invalid ISO date/);
    });
  });

  it("scales every slot to household servings", () => {
    const profile = { ...baseProfile(), children: ["3-7" as const] };
    const p = generatePlan(input({ profile }));
    for (const s of p.slots) {
      expect(s.ingredients).toEqual(scaleIngredients(byId(s.recipeId), householdServings(profile), catalog.products));
    }
  });

  it("slots are dense: a skipped slot is omitted and later slots shift down, keeping their occasion", () => {
    // no recipe is tagged "picnic", so slot 0 is skipped
    const p = generatePlan(input({ occasions: [
      { slot: 0, occasion: "picnic" }, { slot: 2, occasion: "romantic_dinner" }] }));
    expect(p.slots).toHaveLength(2);
    expect(p.warnings).toContain("not_enough_recipes");
    expect(p.slots[0]!.occasion).toBeUndefined();
    expect(p.slots[1]).toMatchObject({ recipeId: "salmon_potato", occasion: "romantic_dinner" });
  });

  it("breaks ties within 0.25 by recipe id using rng, clamping rng() === 1", () => {
    const twin = (id: string) => recipe([["rice", 100]], { id });
    const tiny: Catalog = { ...catalog, recipes: [twin("b"), twin("a"), twin("c")] };
    const pick = (r: number) => generatePlan(input({
      catalog: tiny, profile: { ...baseProfile(), cooksPerWeek: 1 }, rng: () => r })).slots[0]!.recipeId;
    expect(pick(0)).toBe("a");
    expect(pick(0.5)).toBe("b");
    expect(pick(0.99)).toBe("c");
    expect(pick(1)).toBe("c");
  });

  it("swaps lower the total strictly under a tight budget", () => {
    const loose = generatePlan(input({ profile: { ...baseProfile(), weeklyBudgetCzk: 10000 } }));
    const tight = generatePlan(input({ profile: { ...baseProfile(), weeklyBudgetCzk: 1 } }));
    expect(tight.shopping.totalCzk).toBeLessThan(loose.shopping.totalCzk);
    expect(new Set(tight.slots.map((s) => s.recipeId)).size).toBe(3);
  });

  it("reports overBudgetCzk 0 within budget and leaves the plan untouched", () => {
    const p = generatePlan(input({ profile: { ...baseProfile(), weeklyBudgetCzk: 10000 } }));
    expect(p.overBudgetCzk).toBe(0);
    expect(p).toEqual(generatePlan(input({ profile: { ...baseProfile(), weeklyBudgetCzk: 100000 } })));
  });

  it("swaps never touch occasion slots", () => {
    const occasions = [{ slot: 0, occasion: "romantic_dinner" as const }];
    const loose = generatePlan(input({ occasions, profile: { ...baseProfile(), weeklyBudgetCzk: 10000 } }));
    const tight = generatePlan(input({ occasions, profile: { ...baseProfile(), weeklyBudgetCzk: 1 } }));
    expect(tight.slots[0]).toEqual(loose.slots[0]);
    expect(tight.slots[0]).toMatchObject({ recipeId: "salmon_potato", occasion: "romantic_dinner" });
  });

  it("swaps never introduce a recent or duplicate recipe", () => {
    // mark the four cheapest recipes as recently cooked
    const cheapest = catalog.recipes.map((r) => r.id)
      .sort((a, b) => standaloneCost(a) - standaloneCost(b) || (a < b ? -1 : 1)).slice(0, 4);
    const history = cheapest.map((recipeId) => ({ recipeId, cookedOn: "2026-11-20" }));
    const tight = generatePlan(input({ history, profile: { ...baseProfile(), weeklyBudgetCzk: 1 } }));
    expect(tight.slots).toHaveLength(3);
    expect(tight.warnings).not.toContain("repeats_allowed");
    expect(tight.slots.some((s) => cheapest.includes(s.recipeId))).toBe(false);
    expect(new Set(tight.slots.map((s) => s.recipeId)).size).toBe(3);
  });

  it("merges missing_price from shopping and deduplicates warnings", () => {
    const free = prod("herbs", [], []);
    const cat = withProducts(catalog, [free]);
    const only = { ...cat, recipes: [recipe([["herbs", 10]], { id: "herb_tea" })] };
    const p = generatePlan(input({ catalog: only, profile: { ...baseProfile(), cooksPerWeek: 3 } }));
    expect(p.slots.map((s) => s.recipeId)).toEqual(["herb_tea"]);
    expect(p.warnings).toEqual(["not_enough_recipes", "missing_price"]);
  });

  it("treats a NaN rng as 0", () => {
    const twin = (id: string) => recipe([["rice", 100]], { id });
    const tiny: Catalog = { ...catalog, recipes: [twin("b"), twin("a")] };
    const p = generatePlan(input({ catalog: tiny, profile: { ...baseProfile(), cooksPerWeek: 1 }, rng: () => Number.NaN }));
    expect(p.slots[0]!.recipeId).toBe("a");
  });

  it("when the costliest slot cannot improve, tries the next slot", () => {
    // a_s and c_s share one 1000 g pack of s; b_t uses t alone.
    // Week [a_s, b_t] = 400 + 300. Contributions: a_s 400 > b_t 300.
    // a_s -> c_s keeps 700 (no gain); b_t -> c_s shares the s pack: 400.
    const cat = withProducts(catalog, [
      prod("s", [], [{ size: 1000, priceCzk: 400 }]), prod("t", [], [{ size: 1000, priceCzk: 300 }])]);
    const tiny: Catalog = { ...cat, recipes: [
      recipe([["s", 400]], { id: "a_s" }), recipe([["t", 100]], { id: "b_t" }), recipe([["s", 400]], { id: "c_s" })] };
    const profile = { ...baseProfile(), cooksPerWeek: 2, favoriteRecipeIds: ["a_s", "b_t"] };
    const loose = generatePlan(input({ catalog: tiny, profile: { ...profile, weeklyBudgetCzk: 10000 } }));
    expect(loose.slots.map((s) => s.recipeId)).toEqual(["a_s", "b_t"]);
    expect(loose.shopping.totalCzk).toBe(700);
    const tight = generatePlan(input({ catalog: tiny, profile: { ...profile, weeklyBudgetCzk: 1 } }));
    expect(tight.slots.map((s) => s.recipeId)).toEqual(["a_s", "c_s"]);
    expect(tight.shopping.totalCzk).toBe(400);
    expect(tight.overBudgetCzk).toBe(399);
  });

  it("rankCandidates puts non-recent recipes first, each group in compare order", () => {
    const r = (id: string) => recipe([["rice", 100]], { id });
    const pool = [r("d"), r("a"), r("c"), r("b")];
    const recent = new Set(["a", "c"]);
    const ranked = rankCandidates(pool, (id) => recent.has(id), (x, y) => (x.id < y.id ? 1 : -1));
    expect(ranked.map((x) => x.id)).toEqual(["d", "b", "c", "a"]);
  });

  describe("performance", () => {
    // Deterministic synthetic catalog: 200 products with 2 pack options, 500 recipes x 8 ingredients.
    function syntheticCatalog(): Catalog {
      let seed = 42;
      const rand = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
      const products: Product[] = Array.from({ length: 200 }, (_, i) => {
        const size = 250 * (1 + Math.floor(rand() * 4));
        const price = 20 + Math.floor(rand() * 180);
        return prod(`sp${i}`, [], [{ size, priceCzk: price }, { size: size * 2, priceCzk: Math.round(price * 1.8) }]);
      });
      const recipes: Recipe[] = Array.from({ length: 500 }, (_, i) => recipe(
        Array.from({ length: 8 }, () => [`sp${Math.floor(rand() * 200)}`, 50 + Math.floor(rand() * 400)] as [string, number]),
        { id: `sr${String(i).padStart(3, "0")}` }));
      return { products: new Map(products.map((p) => [p.id, p])), recipes, allergyGroups: [] };
    }
    const big = syntheticCatalog();
    const timed = (cooksPerWeek: number) => {
      const t0 = performance.now();
      const p = generatePlan(input({ catalog: big, profile: { ...baseProfile(), cooksPerWeek, weeklyBudgetCzk: 1 } }));
      return { p, ms: performance.now() - t0 };
    };

    it("plans 14 slots over 500 recipes under a tight budget in < 300 ms", () => {
      timed(7); // warm-up; also exercises the 7-slot path
      const { p, ms } = timed(14);
      expect(p.slots).toHaveLength(14);
      expect(new Set(p.slots.map((s) => s.recipeId)).size).toBe(14);
      expect(ms).toBeLessThan(300);
    });
  });
});
