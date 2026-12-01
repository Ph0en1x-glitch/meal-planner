import { describe, expect, it } from "vitest";
import { eligibleRecipes, isRecent } from "../src/eligibility";
import { catalog, baseProfile, recipe, withProducts, prod } from "./fixtures";
import { generatePlan, replaceSlot } from "../src/planner";
import type { Recipe } from "../src/types";

const WHEAT = ["bread", "pasta", "toast", "wheat"];

describe("eligibleRecipes", () => {
  it("excludes every wheat-containing recipe when wheat is blocked (transitive)", () => {
    const result = eligibleRecipes(catalog, { ...baseProfile(), blockedProductIds: ["wheat"] }, {});
    expect(result.length).toBeGreaterThan(0);
    expect(result.some((r) => r.ingredients.some((i) => WHEAT.includes(i.productId)))).toBe(false);
    const excluded = catalog.recipes.filter((r) => !result.includes(r));
    expect(excluded.map((r) => r.id).sort()).toEqual(
      ["bread_egg", "chicken_pasta", "pasta_tomato", "toast_cheese"],
    );
  });

  it("kidMode keeps only kid-friendly recipes", () => {
    const r = eligibleRecipes(catalog, { ...baseProfile(), kidMode: true }, {});
    expect(r.length).toBeGreaterThan(0);
    expect(r.every((x) => x.kidFriendly)).toBe(true);
  });

  it("occasion keeps only tagged recipes", () => {
    const r = eligibleRecipes(catalog, baseProfile(), { occasion: "movie_night" });
    expect(r.length).toBeGreaterThan(0);
    expect(r.every((x) => x.occasions.includes("movie_night"))).toBe(true);
  });

  it("returns all recipes with no constraints", () => {
    expect(eligibleRecipes(catalog, baseProfile(), {})).toHaveLength(catalog.recipes.length);
  });

  it("disliked products are not an eligibility filter", () => {
    const r = eligibleRecipes(catalog, { ...baseProfile(), dislikedProductIds: ["chicken"] }, {});
    expect(r).toHaveLength(catalog.recipes.length);
  });
});

describe("eligibleRecipes meal and quick options", () => {
  const typed = {
    ...catalog,
    recipes: [
      recipe([["egg", 2]], { id: "e_breakfast", minutes: 10, mealTypes: ["breakfast"] }),
      recipe([["egg", 2]], { id: "e_slow_breakfast", minutes: 30, mealTypes: ["breakfast"] }),
      recipe([["rice", 100]], { id: "e_dinner", minutes: 20, mealTypes: ["dinner"] }),
      recipe([["rice", 100]], { id: "e_untyped", minutes: 21 }),
      recipe([["rice", 100]], { id: "e_bday_dinner", minutes: 50, mealTypes: ["dinner"], occasions: ["birthday"] }),
      recipe([["rice", 100]], { id: "e_bday_lunch", minutes: 50, mealTypes: ["lunch"], occasions: ["birthday"] }),
      recipe([["rice", 100]], { id: "e_bday_untyped", minutes: 50, occasions: ["birthday"] }),
    ],
  };
  const ids = (opts: Parameters<typeof eligibleRecipes>[2]) =>
    eligibleRecipes(typed, baseProfile(), opts).map((r) => r.id).sort();

  it("meal requires that meal type and keeps untyped recipes", () => {
    expect(ids({ meal: "breakfast" })).toEqual(["e_bday_untyped", "e_breakfast", "e_slow_breakfast", "e_untyped"]);
    expect(ids({ meal: "dinner" })).toEqual(["e_bday_dinner", "e_bday_untyped", "e_dinner", "e_untyped"]);
  });
  it("quick requires minutes <= 20", () => {
    expect(ids({ meal: "breakfast", quick: true })).toEqual(["e_breakfast"]);
    expect(ids({ quick: true })).toEqual(["e_dinner"]); // no meal: the lunch/dinner slot rule still applies
  });
  it("occasion with meal intersects the tag with the meal type; untyped occasion recipes stay", () => {
    expect(ids({ occasion: "birthday", meal: "dinner" })).toEqual(["e_bday_dinner", "e_bday_untyped"]);
  });
  it("without meal the existing slot rule applies", () => {
    expect(ids({})).toEqual(["e_bday_dinner", "e_bday_lunch", "e_bday_untyped", "e_dinner", "e_untyped"]);
  });
});

describe("isRecent", () => {
  const h = (d: string) => [{ recipeId: "r1", cookedOn: d }];
  it("20 days ago is recent", () => expect(isRecent("r1", h("2026-11-10"), "2026-11-30")).toBe(true));
  it("22 days ago is not", () => expect(isRecent("r1", h("2026-11-08"), "2026-11-30")).toBe(false));
  it("exactly 21 days is not recent", () => expect(isRecent("r1", h("2026-11-09"), "2026-11-30")).toBe(false));
  it("same day is recent", () => expect(isRecent("r1", h("2026-11-30"), "2026-11-30")).toBe(true));
  it("future-dated entry counts as recent", () => expect(isRecent("r1", h("2026-12-05"), "2026-11-30")).toBe(true));
  it("other recipes are ignored", () => expect(isRecent("r2", h("2026-11-29"), "2026-11-30")).toBe(false));
  it("any recent entry wins over old ones", () => {
    const hist = [{ recipeId: "r1", cookedOn: "2026-01-01" }, { recipeId: "r1", cookedOn: "2026-11-25" }];
    expect(isRecent("r1", hist, "2026-11-30")).toBe(true);
  });
  it("spans month/year and DST boundaries correctly", () => {
    expect(isRecent("r1", h("2026-03-20"), "2026-04-09")).toBe(true);  // 20 days over DST
    expect(isRecent("r1", h("2026-03-19"), "2026-04-09")).toBe(false); // 21 days
    expect(isRecent("r1", h("2025-12-20"), "2026-01-09")).toBe(true);
  });
  it("empty history is not recent", () => expect(isRecent("r1", [], "2026-11-30")).toBe(false));
  it.each(["", "2026-02-30", "2026-11-30T10:00:00Z", "2026-1-5", "garbage"])(
    "throws on malformed cookedOn %j", (bad) => {
      expect(() => isRecent("r1", h(bad), "2026-11-30")).toThrow(JSON.stringify(bad));
    });
  it.each(["", "2026-02-30", "2026-11-30T10:00:00Z"])("throws on malformed today %j", (bad) => {
    expect(() => isRecent("r1", h("2026-11-10"), bad)).toThrow(/Invalid ISO date/);
    expect(() => isRecent("r1", [], bad)).toThrow(/Invalid ISO date/);
  });
});

describe("meal types", () => {
  const cheap = (id: string, mealTypes?: Recipe["mealTypes"], occasions: Recipe["occasions"] = []) =>
    recipe([["mt_cheap", 100]], { id, mealTypes, occasions });
  const main = (id: string) => recipe([["mt_pricey", 500]], { id, mealTypes: ["lunch", "dinner"] });
  const base = withProducts(catalog, [
    prod("mt_cheap", [], [{ size: 1000, priceCzk: 10 }]), prod("mt_pricey", [], [{ size: 1000, priceCzk: 300 }]),
  ]);
  const mk = (rs: Recipe[]) => ({ ...base, recipes: rs });
  const cat = mk([
    cheap("dessert", ["dessert"]), cheap("porridge", ["breakfast"]), cheap("snack", ["snack"]),
    main("m1"), main("m2"), main("m3"), main("m4"),
  ]);
  const ids = (rs: Recipe[]) => rs.map((r) => r.id).sort();

  it("regular slots accept only lunch/dinner recipes", () => {
    expect(ids(eligibleRecipes(cat, baseProfile(), {}))).toEqual(["m1", "m2", "m3", "m4"]);
  });

  it("a tight budget never puts dessert, porridge or snack into a regular slot", () => {
    const input = { catalog: cat, profile: { ...baseProfile(), cooksPerWeek: 3, weeklyBudgetCzk: 1 }, pantry: [],
      history: [], today: "2026-12-07", occasions: [], rng: () => 0.5 };
    const plan = generatePlan(input);
    expect(plan.slots).toHaveLength(3);
    for (const s of plan.slots) expect(["m1", "m2", "m3", "m4"]).toContain(s.recipeId);
    const swapped = replaceSlot(input, plan, 0, []);
    expect(["m1", "m2", "m3", "m4"]).toContain(swapped.slots[0]!.recipeId);
  });

  it("breakfast_in_bed accepts only breakfast recipes", () => {
    const c = mk([cheap("porridge", ["breakfast"], ["breakfast_in_bed"]), cheap("dinner_bib", ["dinner"], ["breakfast_in_bed"]), main("m1")]);
    expect(ids(eligibleRecipes(c, baseProfile(), { occasion: "breakfast_in_bed" }))).toEqual(["porridge"]);
  });

  it("other occasions have no meal-type filter", () => {
    const c = mk([cheap("cake", ["dessert"], ["birthday"]), main("m1")]);
    expect(ids(eligibleRecipes(c, baseProfile(), { occasion: "birthday" }))).toEqual(["cake"]);
  });

  it("recipes without mealTypes (undefined or empty) stay eligible everywhere", () => {
    const c = mk([cheap("legacy", undefined, ["breakfast_in_bed"]), cheap("empty", [], ["breakfast_in_bed"])]);
    expect(ids(eligibleRecipes(c, baseProfile(), {}))).toEqual(["empty", "legacy"]);
    expect(ids(eligibleRecipes(c, baseProfile(), { occasion: "breakfast_in_bed" }))).toEqual(["empty", "legacy"]);
  });
});
