import type { AgeGroup, HistoryEntry, HouseholdProfile, MacroPreference, PantryItem } from "@meal-planner/core";
import type { Tx } from "./catalog";
import { minusDays } from "./dates";

export interface PlanningContext {
  householdId: string;
  profile: HouseholdProfile;
  pantry: PantryItem[];
  history: HistoryEntry[];
}

/** Runs under the caller's RLS; the household comes from `my_household_id()`. */
export async function loadPlanningContext(tx: Tx, today: string): Promise<PlanningContext> {
  const [h] = await tx<{ id: string | null }[]>`select public.my_household_id() as id`;
  if (!h?.id) throw new Error("no_household");

  const [p] = await tx<{
    adults: number; children: AgeGroup[]; blocked_product_ids: string[]; blocked_group_ids: string[];
    favorite_product_ids: string[]; disliked_product_ids: string[]; favorite_recipe_ids: string[];
    macro_preference: MacroPreference; kid_mode: boolean; weekly_budget_czk: string; cooks_per_week: number;
  }[]>`select * from household_profile where household_id = ${h.id}`;
  if (!p) throw new Error("no_household");

  const pantry = await tx<{ product_id: string; quantity: string }[]>`
    select product_id, quantity from pantry_items where household_id = ${h.id} order by product_id`;
  // Only the latest plan of each day counts: earlier same-day plans were discarded regenerations.
  const history = await tx<{ recipe_id: string; cooked_on: string }[]>`
    select s.recipe_id, p.created_on::text as cooked_on
    from plan_slots s
    join (
      select distinct on (created_on) id, created_on from plans
      where household_id = ${h.id} and created_on >= ${minusDays(today, 21)}::date
      order by created_on, created_at desc, id desc
    ) p on p.id = s.plan_id
    order by p.created_on, s.position`;

  return {
    householdId: h.id,
    profile: {
      adults: p.adults, children: p.children, blockedProductIds: p.blocked_product_ids,
      blockedGroupIds: p.blocked_group_ids, favoriteProductIds: p.favorite_product_ids,
      dislikedProductIds: p.disliked_product_ids, favoriteRecipeIds: p.favorite_recipe_ids,
      macroPreference: p.macro_preference, kidMode: p.kid_mode,
      weeklyBudgetCzk: Number(p.weekly_budget_czk), cooksPerWeek: p.cooks_per_week,
    },
    pantry: pantry.map((r) => ({ productId: r.product_id, quantity: Number(r.quantity) })),
    history: history.map((r) => ({ recipeId: r.recipe_id, cookedOn: r.cooked_on })),
  };
}
