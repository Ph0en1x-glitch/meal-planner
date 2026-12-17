import { describe, expect, it } from "vitest";
import { householdServings, scaleIngredients } from "../src/portions";
import { buildShoppingList } from "../src/shopping";
import { suggestDish, type SuggestInput } from "../src/today";
import type { Catalog, MealType, Recipe } from "../src/types";
import { baseProfile, catalog, recipe } from "./fixtures";

/** Core fixtures with meal types: bread_egg is a breakfast, everything else lunch/dinner. */
const todayCatalog: Catalog = {
  ...catalog,
  recipes: catalog.recipes.map((r): Recipe => ({
    ...r, mealTypes: r.id === "bread_egg" ? ["breakfast"] : ["lunch", "dinner"],
  })),
};

const input = (o: Partial<SuggestInput> = {}): SuggestInput => ({
  catalog: todayCatalog, profile: baseProfile(), meal: "dinner",
  pantry: [], history: [], today: "2026-12-17", rng: () => 0, ...o,
});

/** A catalog of the given recipes only (fixture products). */
const only = (recipes: Recipe[]): Catalog => ({ ...catalog, recipes });
const r = (id: string, o: Partial<Recipe> = {}) =>
  recipe([["rice", 100]], { id, mealTypes: ["dinner"] as MealType[], ...o });
const byId = new Map(todayCatalog.recipes.map((x) => [x.id, x]));

describe("suggestDish filters", () => {
  it("never suggests a recipe with a blocked allergen, including through components", () => {
    // Blocking wheat blocks bread, toast and pasta transitively; the nuts group blocks walnut/hazelnut.
    const profile = { ...baseProfile(), blockedProductIds: ["wheat"], blockedGroupIds: ["nuts"] };
    const seen = new Set<string>();
    for (let i = 0; i < 20; i++) {
      const res = suggestDish(input({ profile, exclude: [...seen] }));
      expect(res).not.toBeNull();
      seen.add(res!.recipeId);
    }
    for (const id of seen) {
      const ings = (byId.get(id) as Recipe).ingredients.map((x) => x.productId);
      for (const p of ["wheat", "bread", "toast", "pasta", "walnut", "hazelnut"]) expect(ings).not.toContain(p);
    }
    expect(seen.size).toBeGreaterThan(1);
  });

  it("keeps kid mode", () => {
    const profile = { ...baseProfile(), kidMode: true };
    for (let i = 0; i < 10; i++) {
      const res = suggestDish(input({ profile, rng: () => i / 10 }))!;
      expect((byId.get(res.recipeId) as Recipe).kidFriendly).toBe(true);
    }
  });

  it("picks a recipe of the asked meal", () => {
    expect(suggestDish(input({ meal: "breakfast" }))!.recipeId).toBe("bread_egg");
    const cat = only([r("b", { mealTypes: ["breakfast"] }), r("d", { mealTypes: ["dinner"] }), r("l", { mealTypes: ["lunch"] })]);
    expect(suggestDish(input({ catalog: cat, meal: "lunch" }))!.recipeId).toBe("l");
    expect(suggestDish(input({ catalog: cat, meal: "dinner" }))!.recipeId).toBe("d");
  });

  it("respects maxMinutes when something fits", () => {
    for (let i = 0; i < 10; i++) {
      const res = suggestDish(input({ maxMinutes: 20, rng: () => i / 10 }))!;
      expect((byId.get(res.recipeId) as Recipe).minutes).toBeLessThanOrEqual(20);
      expect(res.relaxed).toEqual([]);
    }
  });

  it("respects the occasion when something fits", () => {
    for (let i = 0; i < 10; i++) {
      const res = suggestDish(input({ occasion: "guests", rng: () => i / 10 }))!;
      expect((byId.get(res.recipeId) as Recipe).occasions).toContain("guests");
      expect(res.relaxed).toEqual([]);
    }
  });

  it("applies time and occasion together", () => {
    const cat = only([
      r("slow_guest", { minutes: 60, occasions: ["guests"] }),
      r("fast_guest", { minutes: 15, occasions: ["guests"] }),
      r("fast_plain", { minutes: 10 }),
    ]);
    expect(suggestDish(input({ catalog: cat, maxMinutes: 20, occasion: "guests" }))!.recipeId).toBe("fast_guest");
  });
});

describe("suggestDish exclude", () => {
  const cat = only([r("a"), r("b"), r("c")]);

  it("skips excluded recipes while others fit", () => {
    const res = suggestDish(input({ catalog: cat, exclude: ["a", "b"] }))!;
    expect(res.recipeId).toBe("c");
    expect(res.warnings).not.toContain("repeats_allowed");
  });

  it("restarts the cycle with repeats_allowed when exclude would empty the pool", () => {
    const res = suggestDish(input({ catalog: cat, exclude: ["a", "b", "c"] }))!;
    expect(["a", "b", "c"]).toContain(res.recipeId);
    expect(res.warnings).toContain("repeats_allowed");
    expect(res.relaxed).toEqual([]);
  });

  it("does not relax constraints because of exclude; it cycles within them", () => {
    const c2 = only([r("fast", { minutes: 10 }), r("slow", { minutes: 50 })]);
    const res = suggestDish(input({ catalog: c2, maxMinutes: 20, exclude: ["fast"] }))!;
    expect(res.recipeId).toBe("fast");
    expect(res.relaxed).toEqual([]);
    expect(res.warnings).toContain("repeats_allowed");
  });

  it("successive rerolls never repeat until every fitting recipe was shown", () => {
    const seen: string[] = [];
    for (let i = 0; i < 3; i++) seen.push(suggestDish(input({ catalog: cat, exclude: seen }))!.recipeId);
    expect([...seen].sort()).toEqual(["a", "b", "c"]);
  });

  it("ignores unknown ids in exclude", () => {
    const res = suggestDish(input({ catalog: cat, exclude: ["nope"] }))!;
    expect(res.warnings).not.toContain("repeats_allowed");
  });
});

describe("suggestDish relaxation", () => {
  it("relaxes recent first: a recent dish that fits time and occasion beats a fresh one that does not", () => {
    const cat = only([r("fast_guest", { minutes: 10, occasions: ["guests"] }), r("slow", { minutes: 60 })]);
    const history = [{ recipeId: "fast_guest", cookedOn: "2026-12-10" }];
    const res = suggestDish(input({ catalog: cat, maxMinutes: 20, occasion: "guests", history }))!;
    expect(res.recipeId).toBe("fast_guest");
    expect(res.relaxed).toEqual(["recent"]);
  });

  it("relaxes time after recent, keeping the occasion", () => {
    const cat = only([r("slow_guest", { minutes: 60, occasions: ["guests"] }), r("fast_plain", { minutes: 10 })]);
    const res = suggestDish(input({ catalog: cat, maxMinutes: 20, occasion: "guests" }))!;
    expect(res.recipeId).toBe("slow_guest");
    expect(res.relaxed).toEqual(["time"]);
  });

  it("prefers a fresh dish when time is relaxed", () => {
    const cat = only([r("slow_a", { minutes: 60, occasions: ["guests"] }), r("slow_b", { minutes: 50, occasions: ["guests"] })]);
    const history = [{ recipeId: "slow_a", cookedOn: "2026-12-10" }];
    const res = suggestDish(input({ catalog: cat, maxMinutes: 20, occasion: "guests", history }))!;
    expect(res.recipeId).toBe("slow_b");
    expect(res.relaxed).toEqual(["time"]);
  });

  it("relaxes the occasion last", () => {
    const cat = only([r("slow_plain", { minutes: 60 })]);
    const res = suggestDish(input({ catalog: cat, maxMinutes: 20, occasion: "guests" }))!;
    expect(res.recipeId).toBe("slow_plain");
    expect(res.relaxed).toEqual(["time", "occasion"]);
  });

  it("relaxes only the occasion when no time limit was asked", () => {
    const cat = only([r("plain")]);
    const res = suggestDish(input({ catalog: cat, occasion: "picnic" }))!;
    expect(res.recipeId).toBe("plain");
    expect(res.relaxed).toEqual(["occasion"]);
  });

  it("reports only what the chosen dish does not meet", () => {
    const cat = only([r("only_one")]);
    const history = [{ recipeId: "only_one", cookedOn: "2026-12-16" }];
    const res = suggestDish(input({ catalog: cat, history }))!;
    expect(res.recipeId).toBe("only_one");
    expect(res.relaxed).toEqual(["recent"]);
    const all = suggestDish(input({ catalog: cat, history, maxMinutes: 5, occasion: "guests" }))!;
    expect(all.relaxed).toEqual(["recent", "time", "occasion"]);
  });

  it("prefers fresh recipes when not relaxing", () => {
    const cat = only([r("a"), r("b")]);
    const res = suggestDish(input({ catalog: cat, history: [{ recipeId: "a", cookedOn: "2026-12-16" }] }))!;
    expect(res.recipeId).toBe("b");
    expect(res.relaxed).toEqual([]);
  });

  it("never relaxes allergens, kid mode or the meal", () => {
    const cat = only([
      recipe([["walnut", 50]], { id: "nutty", mealTypes: ["dinner"] }),
      r("not_kid", { kidFriendly: false }),
      r("breakfast_only", { mealTypes: ["breakfast"], kidFriendly: true }),
    ]);
    const profile = { ...baseProfile(), blockedGroupIds: ["nuts"], kidMode: true };
    expect(suggestDish(input({ catalog: cat, profile, maxMinutes: 10, occasion: "guests" }))).toBeNull();
  });
});

describe("suggestDish result", () => {
  it("serves the household and lists shopping minus the pantry", () => {
    const profile = { ...baseProfile(), adults: 2, children: ["3-7" as const] };
    const pantry = [{ productId: "rice", quantity: 50 }];
    const cat = only([recipe([["chicken", 300], ["rice", 150]], { id: "cr", mealTypes: ["dinner"] })]);
    const res = suggestDish(input({ catalog: cat, profile, pantry }))!;
    const servings = householdServings(profile);
    expect(res.servings).toBe(servings);
    const expected = buildShoppingList(scaleIngredients(cat.recipes[0] as Recipe, servings, cat.products), pantry, cat.products);
    expect(res.shopping).toEqual(expected);
    const rice = res.shopping.items.find((i) => i.productId === "rice")!;
    expect(rice.needed).toBeCloseTo(150 * servings / 2 - 50, 5);
  });

  it("carries missing_price from the shopping list into warnings", () => {
    const cat: Catalog = {
      ...catalog,
      products: new Map([...catalog.products, ["free", { ...(catalog.products.get("rice")!), id: "free", packs: [] }]]),
      recipes: [recipe([["free", 100]], { id: "x", mealTypes: ["dinner"] })],
    };
    const res = suggestDish(input({ catalog: cat }))!;
    expect(res.warnings).toContain("missing_price");
  });

  it("is deterministic for the same rng and input", () => {
    const seeded = () => {
      let seed = 42;
      return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    };
    const a = suggestDish(input({ rng: seeded() }));
    const b = suggestDish(input({ rng: seeded() }));
    expect(a).toEqual(b);
  });

  it("the rng breaks ties among equally good recipes", () => {
    const cat = only([r("a"), r("b"), r("c")]);
    const picks = new Set([0, 0.4, 0.8].map((x) => suggestDish(input({ catalog: cat, rng: () => x }))!.recipeId));
    expect(picks).toEqual(new Set(["a", "b", "c"]));
  });

  it("returns null only when nothing at all fits", () => {
    const profile = { ...baseProfile(), blockedProductIds: ["rice", "tomato", "chicken", "potato", "egg", "cheese", "pasta", "toast", "bread", "salmon", "milk"] };
    expect(suggestDish(input({ profile }))).toBeNull();
    expect(suggestDish(input({ catalog: only([]) }))).toBeNull();
  });

  it("rejects invalid input", () => {
    expect(() => suggestDish(input({ maxMinutes: -1 }))).toThrow(/maxMinutes/);
    expect(() => suggestDish(input({ maxMinutes: Number.NaN }))).toThrow(/maxMinutes/);
    expect(() => suggestDish(input({ meal: "snack" as never }))).toThrow(/meal/);
    expect(() => suggestDish(input({ today: "17.12.2026" }))).toThrow(/ISO date/);
  });
});
