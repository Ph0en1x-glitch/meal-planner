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

/** Calendar days between two ISO dates, both read as UTC days. */
function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / MS_PER_DAY);
}

/** Cooked within the last 21 days; entries dated after `today` count as recent. */
export function isRecent(recipeId: RecipeId, history: HistoryEntry[], today: string): boolean {
  return history.some((h) => h.recipeId === recipeId && daysBetween(h.cookedOn, today) < RECENT_DAYS);
}
