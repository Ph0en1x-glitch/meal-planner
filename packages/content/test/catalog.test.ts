import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { resolveBlocked, type HouseholdProfile } from "@meal-planner/core";
import { loadContent, PHOTOS_REQUIRED, validateContent, validatePhotos } from "../src/load";

const CONTENT_DIR = fileURLToPath(new URL("../../../content", import.meta.url));
const EU14 = [
  "gluten", "crustaceans", "eggs", "fish", "peanuts", "soy", "milk",
  "nuts", "celery", "mustard", "sesame", "sulphites", "lupin", "molluscs",
];

function profileBlocking(groupIds: string[]): HouseholdProfile {
  return {
    adults: 2, children: [], blockedProductIds: [], blockedGroupIds: groupIds,
    favoriteProductIds: [], dislikedProductIds: [], favoriteRecipeIds: [],
    macroPreference: "balanced", kidMode: false, weeklyBudgetCzk: 1500, cooksPerWeek: 3,
  };
}

describe("real product catalog", () => {
  const c = loadContent(CONTENT_DIR);

  it("validates without errors", () => {
    expect(validateContent({ ...c, recipes: [] }).filter((i) => i.level === "error")).toEqual([]);
  });

  it("has 300-400 products across all 12 departments", () => {
    expect(c.products.length).toBeGreaterThanOrEqual(300);
    expect(c.products.length).toBeLessThanOrEqual(400);
    expect(new Set(c.products.map((p) => p.department)).size).toBe(12);
  });

  it("has exactly the 14 EU allergen groups, none empty", () => {
    expect(c.allergyGroups.map((g) => g.id).sort()).toEqual([...EU14].sort());
    for (const g of c.allergyGroups) expect(g.productIds.length).toBeGreaterThan(0);
  });

  it("blocking milk blocks a composite containing it", () => {
    const blocked = resolveBlocked(profileBlocking(["milk"]), c.catalog);
    expect(blocked.has("butter")).toBe(true);
    expect(blocked.has("milk_chocolate")).toBe(true);
  });

  it("blocking gluten reaches pasta and bread through components", () => {
    const blocked = resolveBlocked(profileBlocking(["gluten"]), c.catalog);
    for (const id of ["spaghetti", "rohlik", "bread_rye_wheat", "fish_fingers", "frozen_pizza"]) {
      expect(blocked.has(id), id).toBe(true);
    }
  });

  it("blocks processed foods conservatively for their typical allergens", () => {
    const expected: Record<string, string[]> = {
      gluten: ["liver_pate", "frankfurters", "spekacky", "bouillon_chicken", "bouillon_veg", "bouillon_beef", "veg_seasoning"],
      milk: ["wafers", "liver_pate", "frankfurters", "spekacky", "salami", "chorizo", "instant_cocoa", "choco_cereal",
        "toast_bread", "hamburger_buns", "bouillon_chicken", "bouillon_veg", "bouillon_beef", "frozen_pizza", "ham",
        "breadcrumbs"],
      soy: ["wafers", "liver_pate", "frankfurters", "spekacky", "salami", "chorizo", "choco_cereal", "toast_bread",
        "hamburger_buns", "dark_chocolate", "milk_chocolate", "white_chocolate", "cooking_chocolate", "croissant",
        "butter_biscuits", "bouillon_chicken", "bouillon_veg", "chicken_nuggets", "ham", "breadcrumbs"],
      eggs: ["ice_cream", "breadcrumbs", "fish_fingers", "chicken_nuggets"],
      sesame: ["breadcrumbs", "fish_fingers"],
      fish: ["red_curry_paste", "green_curry_paste"],
      celery: ["worcestershire_sauce", "bbq_sauce", "ketchup", "pickles", "frankfurters", "spekacky", "tartar_sauce"],
      mustard: ["worcestershire_sauce", "bbq_sauce", "ketchup", "pickles", "frankfurters", "spekacky", "salami", "chorizo"],
      sulphites: ["white_wine_cooking"],
    };
    for (const [group, ids] of Object.entries(expected)) {
      const blocked = resolveBlocked(profileBlocking([group]), c.catalog);
      for (const id of ids) expect(blocked.has(id), `${group}: ${id}`).toBe(true);
    }
  });
});

describe("product-level blocking through components", () => {
  const c = loadContent(CONTENT_DIR);
  const blockedBy = (productIds: string[]) =>
    resolveBlocked({ ...profileBlocking([]), blockedProductIds: productIds }, c.catalog);
  const unsafeRecipes = (productIds: string[]) => {
    const blocked = blockedBy(productIds);
    return new Set(c.recipes.filter((r) => r.ingredients.some((i) => blocked.has(i.productId))).map((r) => r.id));
  };
  const expectBlocked = (productIds: string[], ids: string[]) => {
    const blocked = blockedBy(productIds);
    for (const id of ids) expect(blocked.has(id), `${productIds.join("+")}: ${id}`).toBe(true);
  };

  it("sesame_seeds blocks tahini, sesame oil and the recipes that use them", () => {
    expectBlocked(["sesame_seeds"], ["tahini", "sesame_oil", "hummus"]);
    const recipes = unsafeRecipes(["sesame_seeds"]);
    for (const id of ["r_i2_hummus_spiced_beef", "r_i2_baked_falafel_pita", "r_i2_baba_ganoush",
      "r_i2_egg_fried_rice", "r_i2_chicken_ramen", "r_i2_vegetable_chow_mein"]) {
      expect(recipes.has(id), id).toBe(true);
    }
  });

  it("pollock_fillet, eggs or wheat_flour each block crab sticks", () => {
    for (const p of ["pollock_fillet", "eggs", "wheat_flour"]) expectBlocked([p], ["crab_sticks"]);
  });

  it("salmon_fillet blocks smoked salmon", () => {
    expectBlocked(["salmon_fillet"], ["smoked_salmon"]);
  });

  it("celeriac blocks the stock cubes and vegetable seasoning", () => {
    expectBlocked(["celeriac"], ["bouillon_chicken", "bouillon_veg", "bouillon_beef", "veg_seasoning"]);
  });

  it("wheat_flour blocks semolina, couscous, bulgur and pasta", () => {
    expectBlocked(["wheat_flour"], ["semolina", "couscous", "bulgur", "spaghetti", "penne", "lasagne_sheets"]);
  });

  it("milk blocks cheeses, yogurts, creams and quark", () => {
    expectBlocked(["milk"], [
      "whole_milk", "lactose_free_milk", "kefir", "buttermilk", "yogurt_plain", "greek_yogurt", "skyr", "fruit_yogurt",
      "tvaroh_low_fat", "tvaroh_half_fat", "tvaroh_full_fat", "sour_cream", "whipping_cream", "cooking_cream", "butter",
      "ghee", "edam", "gouda", "emmental", "cheddar", "mozzarella", "grana_padano", "feta", "bryndza", "cottage_cheese",
      "ricotta", "mascarpone", "hermelin", "olomoucke_tvaruzky", "halloumi", "processed_cheese", "tzatziki",
    ]);
  });
});

describe("photo manifest", () => {
  it("has no photo errors (missing prompts allowed until PHOTOS_REQUIRED)", () => {
    const c = loadContent(CONTENT_DIR);
    const errs = validatePhotos(c).filter((m) => PHOTOS_REQUIRED || !/^prompts: missing prompt /.test(m));
    expect(errs).toEqual([]);
  });
});
