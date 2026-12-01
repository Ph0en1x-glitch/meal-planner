import { isRecipeSafe, resolveBlocked } from "./allergy";
import type { Catalog, HouseholdProfile, MealType, Occasion, Recipe, RecipeId } from "./types";

export interface HistoryEntry { recipeId: RecipeId; cookedOn: string } // ISO date YYYY-MM-DD

const RECENT_DAYS = 21;
/** Upper bound (inclusive) on `minutes` for a quick recipe. */
export const QUICK_MINUTES = 20;
const MS_PER_DAY = 86_400_000;

/** Meal-type rule: regular slots take lunch/dinner, breakfast_in_bed takes breakfast, other occasions are unfiltered. */
function fitsSlot(r: Recipe, occasion: Occasion | undefined): boolean {
  if (!r.mealTypes || r.mealTypes.length === 0) return true;
  if (occasion === undefined) return r.mealTypes.includes("lunch") || r.mealTypes.includes("dinner");
  if (occasion === "breakfast_in_bed") return r.mealTypes.includes("breakfast");
  return true;
}

export interface EligibilityOptions {
  occasion?: Occasion;
  /** Require this meal type (recipes without meal types still fit); replaces the slot rule. */
  meal?: MealType;
  /** Require `minutes <= QUICK_MINUTES`. */
  quick?: boolean;
}

/** Recipes without meal types fit every meal. */
function hasMeal(r: Recipe, meal: MealType): boolean {
  return !r.mealTypes || r.mealTypes.length === 0 || r.mealTypes.includes(meal);
}

/**
 * Safe, kid-friendly when kidMode, tagged with the occasion when given, and fitting the meal:
 * `meal` when given, otherwise the slot rule of `fitsSlot`. `quick` also requires a quick recipe.
 */
export function eligibleRecipes(
  catalog: Catalog, profile: HouseholdProfile, opts: EligibilityOptions,
): Recipe[] {
  const blocked = resolveBlocked(profile, catalog);
  return catalog.recipes.filter((r) =>
    isRecipeSafe(r, blocked)
    && (!profile.kidMode || r.kidFriendly)
    && (!opts.occasion || r.occasions.includes(opts.occasion))
    && (opts.meal ? hasMeal(r, opts.meal) : fitsSlot(r, opts.occasion))
    && (!opts.quick || r.minutes <= QUICK_MINUTES));
}

/** Strict YYYY-MM-DD real calendar date, as UTC midnight ms; throws otherwise. */
function parseIsoDay(value: string): number {
  const ms = /^\d{4}-\d{2}-\d{2}$/.test(value) ? Date.parse(`${value}T00:00:00Z`) : NaN;
  if (Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 10) !== value) {
    throw new Error(`Invalid ISO date (expected YYYY-MM-DD): ${JSON.stringify(value)}`);
  }
  return ms;
}

/** Cooked within the last 21 days; entries dated after `today` count as recent. Throws on malformed dates. */
export function isRecent(recipeId: RecipeId, history: HistoryEntry[], today: string): boolean {
  const todayMs = parseIsoDay(today);
  return history.some((h) =>
    h.recipeId === recipeId && Math.round((todayMs - parseIsoDay(h.cookedOn)) / MS_PER_DAY) < RECENT_DAYS);
}
