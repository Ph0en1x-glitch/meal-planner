import { isRecipeSafe, resolveBlocked } from "./allergy";
import type { Catalog, HouseholdProfile, Occasion, Recipe, RecipeId } from "./types";

export interface HistoryEntry { recipeId: RecipeId; cookedOn: string } // ISO date YYYY-MM-DD

const RECENT_DAYS = 21;
const MS_PER_DAY = 86_400_000;

/** Safe, kid-friendly when kidMode, tagged with the occasion when given. */
export function eligibleRecipes(
  catalog: Catalog, profile: HouseholdProfile, opts: { occasion?: Occasion },
): Recipe[] {
  const blocked = resolveBlocked(profile, catalog);
  return catalog.recipes.filter((r) =>
    isRecipeSafe(r, blocked)
    && (!profile.kidMode || r.kidFriendly)
    && (!opts.occasion || r.occasions.includes(opts.occasion)));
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
