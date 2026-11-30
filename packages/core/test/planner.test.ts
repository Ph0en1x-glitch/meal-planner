import { describe, expect, it } from "vitest";
import { generatePlan, rankCandidates, replaceSlot, type PlanInput } from "../src/planner";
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
    it.each([-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])("throws on adults %s", (adults) => {
      expect(() => generatePlan(input({ profile: { ...baseProfile(), adults } }))).toThrow(/adults/);
    });
    it.each([-1, Number.NaN, Number.POSITIVE_INFINITY])("throws on weeklyBudgetCzk %s", (weeklyBudgetCzk) => {
      expect(() => generatePlan(input({ profile: { ...baseProfile(), weeklyBudgetCzk } }))).toThrow(/weeklyBudgetCzk/);
    });
    it("throws on an unknown child age group", () => {
      const children = ["3-7", "toddler"] as unknown as ReturnType<typeof baseProfile>["children"];
      expect(() => generatePlan(input({ profile: { ...baseProfile(), children } }))).toThrow(/toddler/);
    });
    it("accepts adults 0 and weeklyBudgetCzk 0", () => {
      expect(() => generatePlan(input({ profile: { ...baseProfile(), adults: 0, children: ["8-12"], weeklyBudgetCzk: 0 } })))
        .not.toThrow();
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

  it("fills occasion slots first, so a plain slot cannot take the only occasion recipe", () => {
    // salmon_potato is the only romantic_dinner recipe and, as a favourite, the best plain pick too
    const profile = { ...baseProfile(), favoriteRecipeIds: ["salmon_potato"] };
    const p = generatePlan(input({ profile, occasions: [{ slot: 2, occasion: "romantic_dinner" }] }));
    expect(p.slots).toHaveLength(3);
    expect(p.warnings).not.toContain("not_enough_recipes");
    expect(p.slots[2]).toMatchObject({ recipeId: "salmon_potato", occasion: "romantic_dinner" });
    expect(p.slots.slice(0, 2).every((s) => s.occasion === undefined && s.recipeId !== "salmon_potato")).toBe(true);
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

  describe("invalid catalog numbers", () => {
    it("throws a named Error (not a TypeError) on a NaN recipe quantity", () => {
      const tiny: Catalog = { ...catalog, recipes: [recipe([["rice", Number.NaN]], { id: "nan_rice" })] };
      expect(() => generatePlan(input({ catalog: tiny, profile: { ...baseProfile(), cooksPerWeek: 1 } })))
        .toThrow(/nan_rice/);
    });
    it("throws a named Error (not a TypeError) on a NaN product macro", () => {
      const odd = prod("odd");
      odd.macros = { ...odd.macros, fat: Number.NaN };
      const tiny: Catalog = { ...withProducts(catalog, [odd]), recipes: [recipe([["odd", 100]], { id: "odd_dish" })] };
      expect(() => generatePlan(input({ catalog: tiny, profile: { ...baseProfile(), cooksPerWeek: 1 } })))
        .toThrow(/odd_dish/);
    });
    it("throws naming the recipe when a score overflows to a non-finite number", () => {
      // finite inputs, but 1e308 g x 50 g protein per 100 g overflows to Infinity, and the score becomes NaN
      const dense = prod("dense");
      dense.macros = { protein: 50, fat: 0, carbs: 0, kcal: 200 };
      const tiny: Catalog = { ...withProducts(catalog, [dense]), recipes: [
        recipe([["rice", 100]], { id: "plain" }), recipe([["dense", 1e308]], { id: "huge" })] };
      let error: unknown;
      try { generatePlan(input({ catalog: tiny, profile: { ...baseProfile(), cooksPerWeek: 1 } })); } catch (e) { error = e; }
      expect(error).toBeInstanceOf(Error);
      expect(error).not.toBeInstanceOf(TypeError);
      expect((error as Error).message).toMatch(/huge/);
    });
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

  it("budget swaps prefer a cheaper disliked-free recipe over a cheaper disliked one", () => {
    // pricey 400 (favourite, picked first); cheap_disliked 100 uses disliked d; cheap_ok 200.
    // Both lower the total; cheap_ok brings the week within the 250 budget, so swapping stops there.
    const cat = withProducts(catalog, [prod("x", [], [{ size: 1000, priceCzk: 400 }]),
      prod("d", [], [{ size: 1000, priceCzk: 100 }]), prod("y", [], [{ size: 1000, priceCzk: 200 }])]);
    const tiny: Catalog = { ...cat, recipes: [recipe([["x", 100]], { id: "pricey" }),
      recipe([["d", 100]], { id: "cheap_disliked" }), recipe([["y", 100]], { id: "cheap_ok" })] };
    const profile = { ...baseProfile(), cooksPerWeek: 1, favoriteRecipeIds: ["pricey"], dislikedProductIds: ["d"] };
    expect(generatePlan(input({ catalog: tiny, profile: { ...profile, weeklyBudgetCzk: 10000 } })).slots[0]!.recipeId)
      .toBe("pricey");
    const p = generatePlan(input({ catalog: tiny, profile: { ...profile, weeklyBudgetCzk: 250 } }));
    expect(p.slots[0]!.recipeId).toBe("cheap_ok");
    expect(p.overBudgetCzk).toBe(0);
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

describe("replaceSlot (brief)", () => {
  it("swaps one slot for a different recipe and leaves the rest untouched", () => {
    const p = generatePlan(input());
    const q = replaceSlot(input(), p, 0);
    expect(q.slots[0]!.recipeId).not.toBe(p.slots[0]!.recipeId);
    expect(q.slots.slice(1)).toEqual(p.slots.slice(1));
    expect(new Set(q.slots.map((s) => s.recipeId)).size).toBe(q.slots.length);
  });
  it("warns not_enough_recipes when no alternative exists", () => {
    const tiny = { ...catalog, recipes: catalog.recipes.slice(0, 3) };
    const pt = generatePlan(input({ catalog: tiny }));
    expect(replaceSlot(input({ catalog: tiny }), pt, 0).warnings).toContain("not_enough_recipes");
  });
});

describe("replaceSlot (rulings)", () => {
  it.each([-1, 3, 0.5, Number.NaN])("throws on slot %s", (slot) => {
    expect(() => replaceSlot(input(), generatePlan(input()), slot)).toThrow(/slot/);
  });

  it("keeps the slot's occasion and picks an eligible recipe for it", () => {
    // a local catalog with a second romantic_dinner recipe, so there is an alternative
    const romanticRice = recipe([["salmon", 200], ["rice", 150]], { id: "salmon_rice", occasions: ["romantic_dinner"] });
    const cat: Catalog = { ...catalog, recipes: [...catalog.recipes, romanticRice] };
    const occasions = [{ slot: 1, occasion: "romantic_dinner" as const }];
    const p = generatePlan(input({ catalog: cat, occasions }));
    const q = replaceSlot(input({ catalog: cat, occasions }), p, 1);
    expect(p.slots[1]!.occasion).toBe("romantic_dinner");
    expect(q.slots[1]!.recipeId).not.toBe(p.slots[1]!.recipeId);
    expect(["salmon_potato", "salmon_rice"]).toContain(q.slots[1]!.recipeId);
    expect(q.slots[1]!.occasion).toBe("romantic_dinner");
    expect(q.warnings).not.toContain("not_enough_recipes");
  });

  it("excludes rejected ids, so repeated taps give distinct recipes instead of alternating", () => {
    let plan = generatePlan(input());
    const original = plan.slots[0]!.recipeId;
    const rejected: string[] = [];
    const picks: string[] = [];
    for (let i = 0; i < 4; i++) {
      rejected.push(plan.slots[0]!.recipeId);
      plan = replaceSlot(input(), plan, 0, rejected);
      picks.push(plan.slots[0]!.recipeId);
    }
    expect(new Set(picks).size).toBe(4);
    expect(picks).not.toContain(original);
    expect(plan.warnings).not.toContain("not_enough_recipes");
  });

  it("excludes rejected ids from the recent pool too, and leaves the plan unchanged when none remain", () => {
    const recipes = ["cur", "fresh", "old"].map((id) => recipe([["rice", 100]], { id }));
    const tiny: Catalog = { ...catalog, recipes };
    const profile = { ...baseProfile(), cooksPerWeek: 1 };
    const history = [{ recipeId: "old", cookedOn: "2026-11-25" }];
    const base = input({ catalog: tiny, profile, history });
    const cur = { slots: [{ recipeId: "cur", ingredients: [{ productId: "rice", quantity: 100 }] }],
      shopping: buildShoppingList([{ productId: "rice", quantity: 100 }], [], tiny.products),
      overBudgetCzk: 0, warnings: [] } as ReturnType<typeof generatePlan>;
    expect(replaceSlot(base, cur, 0, ["fresh"]).slots[0]!.recipeId).toBe("old");
    const q = replaceSlot(base, cur, 0, ["fresh", "old"]);
    expect(q.slots).toEqual(cur.slots);
    expect(q.warnings).toEqual(["not_enough_recipes"]);
  });

  it("returns slots, shopping and overBudget unchanged when nothing else fits", () => {
    const tiny = { ...catalog, recipes: catalog.recipes.slice(0, 3) };
    const pt = generatePlan(input({ catalog: tiny, profile: { ...baseProfile(), weeklyBudgetCzk: 1 } }));
    const q = replaceSlot(input({ catalog: tiny, profile: { ...baseProfile(), weeklyBudgetCzk: 1 } }), pt, 1);
    expect(q.slots).toEqual(pt.slots);
    expect(q.shopping).toEqual(pt.shopping);
    expect(q.overBudgetCzk).toBe(pt.overBudgetCzk);
    expect(q.warnings).toEqual([...new Set([...pt.warnings, "not_enough_recipes"])]);
  });

  it("rebuilds shopping over all slots and recomputes overBudgetCzk", () => {
    const profile = { ...baseProfile(), weeklyBudgetCzk: 1 };
    const p = generatePlan(input({ profile }));
    const q = replaceSlot(input({ profile }), p, 2);
    const expected = buildShoppingList(q.slots.flatMap((s) => s.ingredients), [], catalog.products);
    expect(q.shopping).toEqual(expected);
    expect(q.overBudgetCzk).toBe(Math.round((expected.totalCzk - 1) * 100) / 100);
  });

  it("allows recent recipes with repeats_allowed when only recent ones remain", () => {
    const p = generatePlan(input());
    const history = catalog.recipes.filter((r) => !p.slots.some((s) => s.recipeId === r.id))
      .map((r) => ({ recipeId: r.id, cookedOn: "2026-11-25" }));
    const q = replaceSlot(input({ history }), p, 0);
    expect(q.slots[0]!.recipeId).not.toBe(p.slots[0]!.recipeId);
    expect(q.warnings).toContain("repeats_allowed");
  });

  it("ranks a lower-scoring non-recent recipe above recent ones", () => {
    const recipes = [recipe([["rice", 100]], { id: "cur" }), recipe([["rice", 100]], { id: "recent1" }),
      recipe([["rice", 100]], { id: "recent2" }), recipe([["rice", 100]], { id: "fresh" })];
    const tiny: Catalog = { ...catalog, recipes };
    // favourites score higher; the only non-recent alternative is not a favourite
    const profile = { ...baseProfile(), cooksPerWeek: 1, favoriteRecipeIds: ["recent1", "recent2"] };
    const history = ["recent1", "recent2"].map((recipeId) => ({ recipeId, cookedOn: "2026-11-25" }));
    const base = input({ catalog: tiny, profile, history });
    const cur = { slots: [{ recipeId: "cur", ingredients: [{ productId: "rice", quantity: 100 }] }],
      shopping: buildShoppingList([{ productId: "rice", quantity: 100 }], [], tiny.products),
      overBudgetCzk: 0, warnings: [] } as ReturnType<typeof generatePlan>;
    const q = replaceSlot(base, cur, 0);
    expect(q.slots[0]!.recipeId).toBe("fresh");
    expect(q.warnings).not.toContain("repeats_allowed");
  });

  it("drops a stale missing_price when the new shopping has none, and dedupes", () => {
    const free = prod("herbs", [], []);
    const cat = withProducts(catalog, [free]);
    const recipes = [recipe([["herbs", 10]], { id: "herb_tea" }), recipe([["rice", 100]], { id: "rice_only" })];
    const tiny = { ...cat, recipes };
    const profile = { ...baseProfile(), cooksPerWeek: 1, favoriteRecipeIds: ["herb_tea"] };
    const p = generatePlan(input({ catalog: tiny, profile }));
    expect(p.slots[0]!.recipeId).toBe("herb_tea");
    expect(p.warnings).toContain("missing_price");
    const q = replaceSlot(input({ catalog: tiny, profile }), p, 0);
    expect(q.slots[0]!.recipeId).toBe("rice_only");
    expect(q.warnings).not.toContain("missing_price");
  });
});
