import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { resolveBlocked, type HouseholdProfile } from "@meal-planner/core";
import { loadContent, validateContent } from "../src/load";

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
});
