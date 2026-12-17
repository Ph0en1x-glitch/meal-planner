import type { HistoryEntry } from "./eligibility";
import { createContext, pickBest, shoppingFor, validateProfile } from "./plan-context";
import type { ShoppingResult } from "./shopping";
import type { Catalog, HouseholdProfile, Occasion, PantryItem, Recipe, RecipeId } from "./types";

export type TodayMeal = "breakfast" | "lunch" | "dinner";
export type TodayRelaxation = "time" | "occasion" | "recent";
export type TodayWarning = "repeats_allowed" | "missing_price";

export interface SuggestInput {
  catalog: Catalog; profile: HouseholdProfile; meal: TodayMeal;
  /** Upper bound (inclusive) on the recipe's `minutes`; absent means any time. */
  maxMinutes?: number;
  occasion?: Occasion;
  /** Recipes already shown in this pick (rerolls); skipped while anything else fits. */
  exclude?: RecipeId[];
  pantry: PantryItem[]; history: HistoryEntry[]; today: string;
  /** Tie-breaker; defaults to Math.random. Inject for determinism. */
  rng?: () => number;
}

export interface DishSuggestion {
  recipeId: RecipeId;
  /** Household servings. */
  servings: number;
  /** Soft constraints the chosen dish does not meet, in relaxation order (recent → time → occasion). */
  relaxed: TodayRelaxation[];
  /** This dish alone at household servings, pantry subtracted. */
  shopping: ShoppingResult;
  warnings: TodayWarning[];
}

const MEALS = new Set<string>(["breakfast", "lunch", "dinner"] satisfies TodayMeal[]);

/**
 * One dish for today.
 * - Hard filters (never relaxed): allergens (transitive), kid mode and the meal.
 * - Soft filters: recipes outside the 21-day history, `maxMinutes` and `occasion`. When no
 *   hard-filtered recipe passes them, they are given up in the order recent → time → occasion (the
 *   time limit matters more to the user than avoiding a recent dish). Within a level fresh recipes are
 *   still preferred. `relaxed` lists the soft constraints the chosen dish actually misses. The level is
 *   chosen ignoring `exclude`, so rerolling never relaxes anything.
 * - `exclude` (already shown recipes) is skipped within that level while anything else is left; once
 *   every recipe of the level was shown, the cycle restarts and `repeats_allowed` is warned.
 * - The pick uses the week planner's score, tie window and `rng`; servings are the household's and the
 *   shopping list covers this dish only, minus the pantry.
 * Returns null only when no recipe passes the hard filters.
 */
export function suggestDish(input: SuggestInput): DishSuggestion | null {
  const { meal, maxMinutes, occasion, exclude = [] } = input;
  if (!MEALS.has(meal)) throw new Error(`Invalid meal: ${JSON.stringify(meal)}`);
  if (maxMinutes !== undefined && !(Number.isFinite(maxMinutes) && maxMinutes >= 0)) {
    throw new Error(`Invalid maxMinutes: ${maxMinutes}`);
  }
  validateProfile(input.profile);
  const ctx = createContext({ ...input, rng: input.rng ?? Math.random });

  const withOccasion = occasion === undefined ? [] : ctx.eligible({ meal, occasion });
  const plain = ctx.eligible({ meal });
  const inTime = (r: Recipe) => maxMinutes === undefined || r.minutes <= maxMinutes;
  const fresh = (r: Recipe) => !ctx.recent(r.id);

  // Levels, loosest last: recent → time → occasion. A level whose constraint was not set adds nothing.
  const base = occasion === undefined ? plain : withOccasion;
  const levels: (() => Recipe[])[] = [
    () => base.filter((r) => inTime(r) && fresh(r)),
    () => base.filter(inTime),
    () => base,
    () => plain,
  ];

  for (const level of levels) {
    const pool = level();
    if (pool.length === 0) continue;
    const skip = new Set(exclude);
    const unseen = pool.filter((r) => !skip.has(r.id));
    const warnings: TodayWarning[] = unseen.length === 0 ? ["repeats_allowed"] : [];
    const recipe = pickBest(ctx, unseen.length > 0 ? unseen : pool);
    const relaxed: TodayRelaxation[] = [];
    if (!fresh(recipe)) relaxed.push("recent");
    if (!inTime(recipe)) relaxed.push("time");
    if (occasion !== undefined && !recipe.occasions.includes(occasion)) relaxed.push("occasion");
    const shopping = shoppingFor(ctx, [{ recipe, servings: ctx.servings }]);
    warnings.push(...shopping.warnings);
    return { recipeId: recipe.id, servings: ctx.servings, relaxed, shopping, warnings };
  }
  return null;
}
