import {
  generatePlan, generateWeek, macrosPerServing, resolveBlocked, type HouseholdProfile, type Occasion, type PlanResult,
  type WeekPlan,
} from "@meal-planner/core";
import type { Content, Cuisine, MealType, RecipeRecord } from "./types";

export const CUISINES: readonly Cuisine[] = ["international", "slavic", "czech", "ukrainian"];
export const MEAL_TYPES: readonly MealType[] = ["breakfast", "lunch", "dinner", "snack", "dessert"];
export const OCCASIONS: readonly Occasion[] = [
  "birthday", "guests", "holiday", "kids_party", "romantic_dinner", "movie_night", "picnic", "breakfast_in_bed",
];

export interface CoverageReport {
  total: number; byCuisine: Record<Cuisine, number>; kidFriendly: number;
  byOccasion: Record<Occasion, number>; byMealType: Record<MealType, number>; quick: number /* ≤30 min */;
  freeOf: Record<string /* allergen group id */, number>; highProtein: number; lowCarb: number; lowFat: number;
}

const QUICK_MINUTES = 30;
const HIGH_PROTEIN_SHARE = 0.3;
const LOW_CARB_SHARE = 0.25;
const LOW_FAT_SHARE = 0.2;

/** Household defaults for simulations: one adult, 1500 CZK, three cooks, nothing blocked. */
export function simulationProfile(partial: Partial<HouseholdProfile> = {}): HouseholdProfile {
  return {
    adults: 1, children: [], blockedProductIds: [], blockedGroupIds: [], favoriteProductIds: [],
    dislikedProductIds: [], favoriteRecipeIds: [], macroPreference: "balanced", kidMode: false,
    weeklyBudgetCzk: 1500, cooksPerWeek: 3, ...partial,
  };
}

/** Recipes safe for a household that blocks exactly these allergen groups (via `resolveBlocked`). */
function safeRecipes(c: Content, groupIds: string[]): RecipeRecord[] {
  const blocked = resolveBlocked(simulationProfile({ blockedGroupIds: groupIds }), c.catalog);
  return c.recipes.filter((r) => r.ingredients.every((i) => !blocked.has(i.productId)));
}

/** Energy shares of protein, fat and carbs in one serving (all 0 when the recipe has no energy). */
export function macroShares(c: Content, r: RecipeRecord): { protein: number; fat: number; carbs: number } {
  const m = macrosPerServing(r, c.catalog.products);
  const p = m.protein * 4, f = m.fat * 9, ch = m.carbs * 4;
  const sum = p + f + ch;
  return sum > 0 ? { protein: p / sum, fat: f / sum, carbs: ch / sum } : { protein: 0, fat: 0, carbs: 0 };
}

export function coverageReport(c: Content): CoverageReport {
  const count = (pred: (r: RecipeRecord) => boolean) => c.recipes.filter(pred).length;
  const tally = <K extends string>(keys: readonly K[], pred: (r: RecipeRecord, k: K) => boolean) =>
    Object.fromEntries(keys.map((k) => [k, count((r) => pred(r, k))])) as Record<K, number>;
  const shares = new Map(c.recipes.map((r) => [r.id, macroShares(c, r)]));
  const share = (r: RecipeRecord) => shares.get(r.id) as ReturnType<typeof macroShares>;
  return {
    total: c.recipes.length,
    byCuisine: tally(CUISINES, (r, k) => r.cuisine === k),
    kidFriendly: count((r) => r.kidFriendly),
    byOccasion: tally(OCCASIONS, (r, k) => r.occasions.includes(k)),
    byMealType: tally(MEAL_TYPES, (r, k) => r.mealTypes.includes(k)),
    quick: count((r) => r.minutes <= QUICK_MINUTES),
    freeOf: Object.fromEntries(c.allergyGroups.map((g) => [g.id, safeRecipes(c, [g.id]).length])),
    highProtein: count((r) => share(r).protein >= HIGH_PROTEIN_SHARE),
    lowCarb: count((r) => share(r).carbs <= LOW_CARB_SHARE),
    lowFat: count((r) => share(r).fat <= LOW_FAT_SHARE),
  };
}

/** Gluten-free recipes tagged with the occasion. */
export function glutenFreeWithOccasion(c: Content, o: Occasion): number {
  return safeRecipes(c, ["gluten"]).filter((r) => r.occasions.includes(o)).length;
}

/** The real planner over the catalog: fixed rng and date, empty history and pantry, no occasions. */
export function simulatePlan(c: Content, partial: Partial<HouseholdProfile> = {}): PlanResult {
  return generatePlan({
    catalog: c.catalog, profile: simulationProfile(partial), pantry: [], history: [],
    today: "2026-12-07", occasions: [], rng: () => 0.5,
  });
}

/** The real week planner over the catalog: rng 0.5, plan created 2026-12-08, empty history and pantry, no occasions. */
export function simulateWeek(c: Content, partial: Partial<HouseholdProfile> = {}): WeekPlan {
  return generateWeek({
    catalog: c.catalog, profile: simulationProfile(partial), pantry: [], history: [],
    today: "2026-12-08", occasions: [], rng: () => 0.5,
  });
}
