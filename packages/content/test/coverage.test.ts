import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { macrosPerServing, type MacroPreference } from "@meal-planner/core";
import { OCCASIONS, coverageReport, glutenFreeWithOccasion, simulatePlan as plan } from "../src/coverage";
import { loadContent } from "../src/load";
import type { Cuisine } from "../src/types";

const CONTENT_DIR = fileURLToPath(new URL("../../../content", import.meta.url));

describe("catalog coverage", () => {
  const c = loadContent(CONTENT_DIR);
  const r = coverageReport(c);

  it("has 430-500 recipes with cuisine shares within 5 pp of 45/30/15/10", () => {
    expect(r.total).toBeGreaterThanOrEqual(430);
    expect(r.total).toBeLessThanOrEqual(500);
    for (const [k, share] of Object.entries({ international: 0.45, slavic: 0.3, czech: 0.15, ukrainian: 0.1 })) {
      expect(Math.abs(r.byCuisine[k as Cuisine] / r.total - share), k).toBeLessThanOrEqual(0.05);
    }
  });

  it("has at least 90 kid-friendly recipes", () => {
    expect(r.kidFriendly).toBeGreaterThanOrEqual(90);
  });

  it("has at least 10 recipes per occasion", () => {
    for (const o of OCCASIONS) expect(r.byOccasion[o], o).toBeGreaterThanOrEqual(10);
  });

  it("has at least 45 breakfasts and 80 quick recipes", () => {
    expect(r.byMealType.breakfast).toBeGreaterThanOrEqual(45);
    expect(r.quick).toBeGreaterThanOrEqual(80);
  });

  it("has at least 100 recipes free of each major allergen", () => {
    for (const g of ["gluten", "milk", "eggs", "nuts", "fish", "soy"]) {
      expect(r.freeOf[g], g).toBeGreaterThanOrEqual(100);
    }
  });

  it("has at least 50 high-protein, low-carb and low-fat recipes", () => {
    expect(r.highProtein).toBeGreaterThanOrEqual(50);
    expect(r.lowCarb).toBeGreaterThanOrEqual(50);
    expect(r.lowFat).toBeGreaterThanOrEqual(50);
  });

  it("keeps at least 3 recipes per occasion under a gluten allergy", () => {
    for (const o of OCCASIONS) expect(glutenFreeWithOccasion(c, o), o).toBeGreaterThanOrEqual(3);
  });
});

describe("planner simulations on the real catalog", () => {
  const c = loadContent(CONTENT_DIR);
  const recipes = new Map(c.recipes.map((r) => [r.id, r]));
  const MIN_MAIN_KCAL = 250;
  /** Regular slots get a lunch/dinner recipe that is a real meal: at least 250 kcal per serving. */
  const expectMains = (result: ReturnType<typeof plan>) => {
    for (const s of result.slots) {
      const r = recipes.get(s.recipeId)!;
      const t = r.mealTypes;
      expect(t.includes("lunch") || t.includes("dinner"), `${s.recipeId} (${t.join("/")})`).toBe(true);
      const kcal = macrosPerServing(r, c.catalog.products).kcal;
      expect(kcal, `${s.recipeId} kcal/serving`).toBeGreaterThanOrEqual(MIN_MAIN_KCAL);
    }
  };

  it("loadContent carries mealTypes into the planner catalog", () => {
    expect(c.catalog.recipes.every((r) => r.mealTypes && r.mealTypes.length > 0)).toBe(true);
  });

  it("fills a kid-mode week for a family avoiding gluten and milk", () => {
    const result = plan(c, {
      adults: 2, children: ["3-7", "8-12"], kidMode: true, blockedGroupIds: ["gluten", "milk"],
      cooksPerWeek: 7, weeklyBudgetCzk: 2500,
    });
    expect(result.warnings).not.toContain("not_enough_recipes");
    expectMains(result);
  });

  it("feeds a family of four for a week on 1500 CZK", () => {
    const budget = plan(c, { adults: 2, children: ["3-7", "8-12"], cooksPerWeek: 7, weeklyBudgetCzk: 1500 });
    expect(budget.slots).toHaveLength(7);
    expect(budget.overBudgetCzk).toBe(0);
    expectMains(budget);
  });

  it.each(["high_protein", "low_carb", "low_fat"] satisfies MacroPreference[])("fills 7 slots for %s", (pref) => {
    const result = plan(c, { macroPreference: pref, cooksPerWeek: 7 });
    expect(result.slots).toHaveLength(7);
    expectMains(result);
  });
});
