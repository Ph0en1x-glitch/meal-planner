import type {
  ChosenPack, Occasion, PantryItem, PlanResult, PlanSlot, PlanWarning, RecipeId, RecipeIngredient, ShoppingResult,
} from "@meal-planner/core";
import type { Tx } from "./catalog";

export interface PlanDto {
  id: string;
  createdOn: string;
  slots: { position: number; recipeId: RecipeId; occasion: Occasion | null }[];
  shopping: ShoppingResult;
  overBudgetCzk: number;
  warnings: PlanWarning[];
}

/** A stored plan rebuilt as core's `PlanResult`, plus what replace needs to write it back. */
export interface StoredPlan {
  id: string;
  householdId: string;
  plan: PlanResult;
  rejected: RecipeId[][];
}

interface PlanRow {
  id: string; household_id: string; created_on: string;
  total_czk: string; over_budget_czk: string; warnings: PlanWarning[]; leftovers: PantryItem[];
}
interface SlotRow {
  position: number; recipe_id: string; occasion: Occasion | null;
  ingredients: RecipeIngredient[]; rejected_recipe_ids: string[];
}
interface ItemRow {
  product_id: string; department: string; needed: string; packs: ChosenPack[]; cost_czk: string; checked: boolean;
}

/** Core shapes are interfaces, which postgres' JSONValue type does not accept; they are plain JSON. */
const jsonb = (tx: Tx, value: unknown) => tx.json(value as Parameters<Tx["json"]>[0]);

async function insertItems(
  tx: Tx, planId: string, householdId: string, shopping: ShoppingResult, checked: Set<string>,
): Promise<void> {
  if (shopping.items.length === 0) return;
  const rows = shopping.items.map((i) => ({
    product_id: i.productId, department: i.department, needed: i.needed, packs: i.packs,
    cost_czk: i.costCzk, checked: checked.has(i.productId),
  }));
  await tx`insert into shopping_list_items (plan_id, household_id, product_id, department, needed, packs, cost_czk, checked)
    select ${planId}, ${householdId}, x.product_id, x.department, x.needed, x.packs, x.cost_czk, x.checked
    from jsonb_to_recordset(${jsonb(tx, rows)}) as x(product_id text, department text, needed numeric, packs jsonb,
      cost_czk numeric, checked boolean)`;
}

const LEGACY_MEALS = ["dinner", "lunch", "breakfast"];
function legacyMeal(position: number): string {
  const meal = LEGACY_MEALS[Math.floor(position / 7)];
  if (!meal) throw new Error(`legacy plan has too many slots: position ${position}`);
  return meal;
}

/**
 * Stores a freshly generated plan for `householdId` (the household its profile was loaded from); returns its id.
 * The id is written explicitly rather than defaulted: if the caller switched household after the profile was
 * read, the insert policy rejects the stale id instead of saving a plan built from another household's allergies.
 */
export async function savePlan(
  tx: Tx, householdId: string, today: string, weeklyBudgetCzk: number, result: PlanResult,
): Promise<string> {
  const [plan] = await tx<{ id: string }[]>`
    insert into plans (household_id, created_on, starts_on, weekly_budget_czk, total_czk, over_budget_czk, warnings, leftovers)
    values (${householdId}, ${today}, ${today}, ${weeklyBudgetCzk}, ${result.shopping.totalCzk}, ${result.overBudgetCzk},
      ${result.warnings}, ${jsonb(tx, result.shopping.leftovers)})
    returning id`;
  const { id } = plan!;
  if (result.slots.length > 0) {
    // Transitional (until the week protocol): one dinner cook per day, day = position. The day check allows
    // 7 days only, so cooks beyond the 7th (cooksPerWeek goes to 21) take the other meals of days 0..6.
    const slots = result.slots.map((s, position) => ({
      position, day: position % 7, meal: legacyMeal(position),
      recipe_id: s.recipeId, occasion: s.occasion ?? null, ingredients: s.ingredients,
    }));
    await tx`insert into plan_slots (plan_id, position, day, meal, kind, recipe_id, occasion, ingredients)
      select ${id}, x.position, x.day, x.meal, 'cook', x.recipe_id, x.occasion, x.ingredients
      from jsonb_to_recordset(${jsonb(tx, slots)}) as x(position integer, day integer, meal text, recipe_id text,
        occasion text, ingredients jsonb)`;
  }
  await insertItems(tx, id, householdId, result.shopping, new Set());
  return id;
}

async function loadRows(tx: Tx, planId: string, lock = false) {
  const [plan] = await tx<PlanRow[]>`
    select id, household_id, created_on::text as created_on, total_czk, over_budget_czk, warnings, leftovers
    from plans where id = ${planId} ${lock ? tx`for update` : tx``}`;
  if (!plan) return null;
  const [slots, items] = await Promise.all([
    tx<SlotRow[]>`select position, recipe_id, occasion, ingredients, rejected_recipe_ids
      from plan_slots where plan_id = ${planId} order by position`,
    tx<ItemRow[]>`select product_id, department, needed, packs, cost_czk, checked
      from shopping_list_items where plan_id = ${planId}
      order by department collate "C", product_id collate "C"`,
  ]);
  return { plan, slots, items };
}

function toShopping(plan: PlanRow, items: ItemRow[]): ShoppingResult {
  return {
    items: items.map((i) => ({
      productId: i.product_id, department: i.department, needed: Number(i.needed), packs: i.packs,
      costCzk: Number(i.cost_czk), checked: i.checked,
    })),
    totalCzk: Number(plan.total_czk),
    leftovers: plan.leftovers,
    warnings: plan.warnings.includes("missing_price") ? ["missing_price"] : [],
  };
}

/**
 * Loads a plan visible to the caller (RLS), or null. Locks the plan row first, so concurrent replaces
 * of the same plan run one after another and each starts from the previous one's committed state.
 */
export async function loadPlan(tx: Tx, planId: string): Promise<StoredPlan | null> {
  const rows = await loadRows(tx, planId, true);
  if (!rows) return null;
  const { plan, slots, items } = rows;
  return {
    id: plan.id,
    householdId: plan.household_id,
    plan: {
      slots: slots.map((s): PlanSlot => ({
        recipeId: s.recipe_id, ...(s.occasion !== null ? { occasion: s.occasion } : {}), ingredients: s.ingredients,
      })),
      shopping: toShopping(plan, items),
      overBudgetCzk: Number(plan.over_budget_czk),
      warnings: plan.warnings,
    },
    rejected: slots.map((s) => s.rejected_recipe_ids),
  };
}

/**
 * Writes `next` (core's `replaceSlot` result for `slot`) over the stored plan. The plan's
 * weekly_budget_czk is the budget at creation and is deliberately not refreshed here.
 */
export async function saveReplacement(tx: Tx, stored: StoredPlan, slot: number, next: PlanResult): Promise<void> {
  await tx`update plans set total_czk = ${next.shopping.totalCzk}, over_budget_czk = ${next.overBudgetCzk},
      warnings = ${next.warnings}, leftovers = ${jsonb(tx, next.shopping.leftovers)}
    where id = ${stored.id}`;
  const before = stored.plan.slots[slot]!, after = next.slots[slot]!;
  if (after.recipeId === before.recipeId) return;
  await tx`update plan_slots set recipe_id = ${after.recipeId}, ingredients = ${jsonb(tx, after.ingredients)},
      rejected_recipe_ids = ${[...stored.rejected[slot]!, before.recipeId]}
    where plan_id = ${stored.id} and position = ${slot}`;
  // Ticks are read from the deleted rows themselves, so one committed after loadPlan is kept too.
  // A tick survives only if the product now needs no more than before: what was bought may not cover more.
  const old = await tx<{ product_id: string; checked: boolean; needed: string }[]>`
    delete from shopping_list_items where plan_id = ${stored.id} returning product_id, checked, needed`;
  const tickedNeed = new Map(old.filter((r) => r.checked).map((r) => [r.product_id, Number(r.needed)]));
  const checked = new Set(next.shopping.items
    .filter((i) => i.needed <= (tickedNeed.get(i.productId) ?? -Infinity))
    .map((i) => i.productId));
  await insertItems(tx, stored.id, stored.householdId, next.shopping, checked);
}

/** The plan as the app sees it, read back from the stored rows. */
export async function readPlanDto(tx: Tx, planId: string): Promise<PlanDto> {
  const rows = await loadRows(tx, planId);
  if (!rows) throw new Error(`plan ${planId} vanished`);
  const { plan, slots, items } = rows;
  return {
    id: plan.id,
    createdOn: plan.created_on,
    slots: slots.map((s) => ({ position: s.position, recipeId: s.recipe_id, occasion: s.occasion })),
    shopping: toShopping(plan, items),
    overBudgetCzk: Number(plan.over_budget_czk),
    warnings: plan.warnings,
  };
}
