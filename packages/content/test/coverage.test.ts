import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  layoutWeek, macrosPerServing, resolveBlocked, type HouseholdProfile, type MacroPreference, type MealType, type WeekPlan,
} from "@meal-planner/core";
import {
  OCCASIONS, coverageReport, glutenFreeWithOccasion, simulatePlan as plan, simulateWeek, simulationProfile,
} from "../src/coverage";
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

describe("week simulations on the real catalog", () => {
  const c = loadContent(CONTENT_DIR);
  const recipes = new Map(c.recipes.map((r) => [r.id, r]));
  const MAIN: readonly MealType[] = ["lunch", "dinner"];

  /** Runs the week planner and checks the rules every simulation shares. */
  const week = (partial: Partial<HouseholdProfile>): WeekPlan => {
    const w = simulateWeek(c, partial);
    const profile = simulationProfile(partial);
    const meals = profile.mealTypes ?? ["dinner"];
    expect(w.slots).toHaveLength(7 * meals.length);

    // Allergen safety: no blocked product (transitively) in any cook or quick slot.
    const blocked = resolveBlocked(profile, c.catalog);
    for (const s of w.slots.filter((x) => x.kind === "cook" || x.kind === "quick")) {
      for (const i of s.ingredients ?? []) expect(blocked.has(i.productId), `${s.recipeId}: ${i.productId}`).toBe(false);
      for (const i of recipes.get(s.recipeId!)!.ingredients) expect(blocked.has(i.productId), `${s.recipeId}`).toBe(false);
    }

    // Cook coverage: every main slot is covered, or the week reports not_enough_cooks with the layout's minimum.
    const minCooks = layoutWeek(meals, profile.cooksPerWeek, []).minCooks;
    expect(w.minCooks).toBe(minCooks);
    const uncovered = w.slots.filter((s) => MAIN.includes(s.meal) && s.kind === "empty");
    if (uncovered.length > 0) {
      expect(w.warnings, `uncovered main slots ${uncovered.map((s) => s.position).join(",")}`).toContain("not_enough_cooks");
      expect(profile.cooksPerWeek).toBeLessThan(minCooks);
    }
    for (const s of w.slots.filter((x) => MAIN.includes(x.meal) && x.kind !== "empty")) {
      expect(["cook", "leftover"]).toContain(s.kind);
      expect(s.recipeId, `main slot ${s.position}`).toBeDefined();
      if (profile.kidMode) expect(recipes.get(s.recipeId!)!.kidFriendly, `${s.recipeId}`).toBe(true);
    }

    // Quick slots: never empty, quick recipes of the meal, never a cook's recipe.
    const cookIds = new Set(w.slots.filter((s) => s.kind === "cook").map((s) => s.recipeId));
    for (const s of w.slots.filter((x) => !MAIN.includes(x.meal))) {
      expect(s.kind, `${s.meal} day ${s.day}`).toBe("quick");
      const r = recipes.get(s.recipeId!)!;
      expect(r, `${s.meal} day ${s.day}`).toBeDefined();
      expect(r.minutes).toBeLessThanOrEqual(20);
      expect(r.mealTypes).toContain(s.meal);
      expect(cookIds.has(r.id)).toBe(false);
      if (profile.kidMode) expect(r.kidFriendly, r.id).toBe(true);
    }
    return w;
  };

  /**
   * Strict quick repeat rules, judged by recipe and day whatever the meal: ≤ 2 uses a week, never twice on
   * one day (breakfast and snack), never on adjacent days (same meal or not).
   */
  const quickViolations = (w: WeekPlan): string[] => {
    const out: string[] = [];
    const quick = w.slots.filter((s) => s.kind === "quick");
    const uses = new Map<string, number>();
    for (const s of quick) {
      uses.set(s.recipeId!, (uses.get(s.recipeId!) ?? 0) + 1);
      for (const x of quick) {
        if (x.position <= s.position || x.recipeId !== s.recipeId) continue;
        const gap = x.day - s.day;
        if (gap === 0) out.push(`${s.recipeId} twice on day ${s.day} (${s.meal}, ${x.meal})`);
        else if (gap === 1) out.push(`${s.recipeId} on adjacent days ${s.day} ${s.meal}/${x.day} ${x.meal}`);
      }
    }
    for (const [id, n] of uses) if (n > 2) out.push(`${id} used ${n} times`);
    return out;
  };
  const expectStrictQuick = (w: WeekPlan) => {
    expect(w.warnings).not.toContain("repeats_allowed");
    expect(quickViolations(w)).toEqual([]);
  };

  it("(a) family 2+2, all four meals, 4 cooks, gluten+milk blocked, kid mode", () => {
    const w = week({
      adults: 2, children: ["3-7", "8-12"], kidMode: true, blockedGroupIds: ["gluten", "milk"],
      mealTypes: ["breakfast", "lunch", "snack", "dinner"], cooksPerWeek: 4,
    });
    expect(w.warnings).not.toContain("not_enough_recipes");
    expect(w.warnings).toContain("not_enough_cooks"); // 14 main slots need at least 5 cooks
    expectStrictQuick(w);
  });

  it("(b) one adult, breakfast+lunch+dinner, 3 cooks, high protein", () => {
    const w = week({ mealTypes: ["breakfast", "lunch", "dinner"], cooksPerWeek: 3, macroPreference: "high_protein" });
    expect(w.warnings).not.toContain("not_enough_recipes");
    expectStrictQuick(w);
  });

  it("(c) family 2+2, lunch+dinner, 7 cooks, 2500 CZK stays on budget", () => {
    const w = week({
      adults: 2, children: ["3-7", "8-12"], mealTypes: ["lunch", "dinner"], cooksPerWeek: 7, weeklyBudgetCzk: 2500,
    });
    expect(w.warnings).not.toContain("not_enough_recipes");
    expect(w.overBudgetCzk).toBe(0);
  });

  it("(d) all allergen groups blocked, breakfast+dinner, 4 cooks: no empty quick slot", () => {
    expect(c.allergyGroups).toHaveLength(14);
    const w = week({
      mealTypes: ["breakfast", "dinner"], cooksPerWeek: 4, blockedGroupIds: c.allergyGroups.map((g) => g.id),
    });
    // The pool is small: repeats may be relaxed, but only with the warning.
    if (quickViolations(w).length > 0) expect(w.warnings).toContain("repeats_allowed");
  });
});
