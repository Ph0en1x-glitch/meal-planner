import { MEAL_ORDER } from "@meal-planner/core";
import type { AgeGroup, HistoryEntry, HouseholdProfile, MacroPreference, MealType, PantryItem } from "@meal-planner/core";
import type { Tx } from "./catalog";
import { minusDays } from "./dates";

export interface PlanningContext {
  householdId: string;
  profile: HouseholdProfile;
  pantry: PantryItem[];
  history: HistoryEntry[];
}

/**
 * Runs under the caller's RLS; the household comes from `my_household_id()`.
 * `picksBefore` (default `today`): dishes of the day count as history when dated before it.
 */
export async function loadPlanningContext(
  tx: Tx, today: string, opts: { picksBefore?: string } = {},
): Promise<PlanningContext> {
  const [h] = await tx<{ id: string | null }[]>`select public.my_household_id() as id`;
  if (!h?.id) throw new Error("no_household");

  const [p] = await tx<{
    adults: number; children: AgeGroup[]; blocked_product_ids: string[]; blocked_group_ids: string[];
    favorite_product_ids: string[]; disliked_product_ids: string[]; favorite_recipe_ids: string[];
    macro_preference: MacroPreference; kid_mode: boolean; weekly_budget_czk: string; cooks_per_week: number;
    meal_types: string[];
  }[]>`select * from household_profile where household_id = ${h.id}`;
  if (!p) throw new Error("no_household");

  const pantry = await tx<{ product_id: string; quantity: string }[]>`
    select product_id, quantity from pantry_items where household_id = ${h.id} order by product_id`;
  // Only the latest plan of each day counts: earlier same-day plans were discarded regenerations.
  // The created_on >= today-28 prefilter bounds the scan: a plan starts at most a day after creation and its
  // last day is 6 later, so anything created earlier than 28 days back is outside the 21-day window.
  // Leftovers add no history; a cook or quick slot counts on the day it falls (starts_on + day).
  const history = await tx<{ recipe_id: string; cooked_on: string }[]>`
    select s.recipe_id, (p.starts_on + s.day)::text as cooked_on
    from plan_slots s
    join (
      select distinct on (created_on) id, starts_on from plans
      where household_id = ${h.id} and created_on >= ${minusDays(today, 28)}::date
      order by created_on, created_at desc, id desc
    ) p on p.id = s.plan_id
    where s.kind in ('cook', 'quick') and p.starts_on + s.day >= ${minusDays(today, 21)}::date
    order by p.starts_on + s.day, s.position`;
  // Dishes of the day count on their Prague date (the last one shown that day), once that date is before
  // `picksBefore`: a pick dated today may still be replaced by a re-pick, like a same-day regeneration.
  const picks = await tx<{ recipe_id: string; picked_on: string }[]>`
    select recipe_id, picked_on::text as picked_on from day_pick_history
    where household_id = ${h.id} and picked_on < ${opts.picksBefore ?? today}::date
      and picked_on >= ${minusDays(today, 21)}::date
    order by picked_on`;
  const entries = [
    ...history.map((r) => ({ recipeId: r.recipe_id, cookedOn: r.cooked_on })),
    ...picks.map((r) => ({ recipeId: r.recipe_id, cookedOn: r.picked_on })),
  ].sort((a, b) => (a.cookedOn < b.cookedOn ? -1 : a.cookedOn > b.cookedOn ? 1 : 0));

  return {
    householdId: h.id,
    profile: {
      adults: p.adults, children: p.children, blockedProductIds: p.blocked_product_ids,
      blockedGroupIds: p.blocked_group_ids, favoriteProductIds: p.favorite_product_ids,
      dislikedProductIds: p.disliked_product_ids, favoriteRecipeIds: p.favorite_recipe_ids,
      macroPreference: p.macro_preference, kidMode: p.kid_mode,
      weeklyBudgetCzk: Number(p.weekly_budget_czk), cooksPerWeek: p.cooks_per_week,
      mealTypes: MEAL_ORDER.filter((m) => p.meal_types.includes(m)) as MealType[],
    },
    pantry: pantry.map((r) => ({ productId: r.product_id, quantity: Number(r.quantity) })),
    history: entries,
  };
}
