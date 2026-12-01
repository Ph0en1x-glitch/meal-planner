import {
  MEAL_ORDER, type ChosenPack, type MealType, type Occasion, type PantryItem, type RecipeId, type RecipeIngredient,
  type ShoppingResult, type SlotKind, type WeekPlan, type WeekSlot, type WeekWarning,
} from "@meal-planner/core";
import type { Tx } from "./catalog";
import { plusDays } from "./dates";

const DAYS = 7;

export interface WeekSlotDto {
  day: number;
  date: string;
  meal: MealType;
  kind: SlotKind;
  recipeId: RecipeId | null;
  /** cook: household × (1 + leftovers); quick: household; leftover/empty: null. */
  servings: number | null;
  /** leftover → the slot of its cook; otherwise null. */
  cookOf: { day: number; meal: MealType } | null;
  occasion: Occasion | null;
}

export interface PlanDto {
  id: string;
  createdOn: string;
  startsOn: string;
  mealTypes: MealType[];
  minCooks: number;
  days: { day: number; date: string; slots: WeekSlotDto[] }[];
  shopping: ShoppingResult;
  overBudgetCzk: number;
  warnings: WeekWarning[];
}

/** What a new plan stores besides core's `WeekPlan`. */
export interface PlanMeta {
  createdOn: string;
  /** Day 0 of the week: the day after `createdOn`. */
  startsOn: string;
  mealTypes: MealType[];
  weeklyBudgetCzk: number;
}

/** A stored plan rebuilt as core's `WeekPlan` (empty slots included), plus what replace needs to write it back. */
export interface StoredPlan {
  id: string;
  householdId: string;
  /** Day 0 of the plan. */
  startsOn: string;
  plan: WeekPlan;
  /** The plan's meals: `plans.meal_types`, plus any meal a stored row has. */
  meals: MealType[];
  /** Rejected recipes per stored slot position. */
  rejected: Map<number, RecipeId[]>;
}

interface PlanRow {
  id: string; household_id: string; created_on: string; starts_on: string; meal_types: string[]; min_cooks: number;
  total_czk: string; over_budget_czk: string; warnings: WeekWarning[]; leftovers: PantryItem[];
}
interface SlotRow {
  position: number; day: number; meal: MealType; kind: Exclude<SlotKind, "empty">; recipe_id: string;
  occasion: Occasion | null; cook_position: number | null; servings: string | null;
  ingredients: RecipeIngredient[]; rejected_recipe_ids: string[];
}
interface ItemRow {
  product_id: string; department: string; needed: string; packs: ChosenPack[]; cost_czk: string; checked: boolean;
}

/** Core shapes are interfaces, which postgres' JSONValue type does not accept; they are plain JSON. */
const jsonb = (tx: Tx, value: unknown) => tx.json(value as Parameters<Tx["json"]>[0]);
const gridPosition = (day: number, meal: MealType) => day * MEAL_ORDER.length + (MEAL_ORDER as readonly MealType[]).indexOf(meal);
/**
 * Position of a rebuilt empty slot. Stored rows of plans from before 0007 do not sit at their grid position
 * (legacy position 5 is the day-5 dinner, grid position 5 the day-1 lunch), so empty slots are moved out of the
 * range any stored row can use; core identifies slots by position.
 */
const EMPTY_POSITION_OFFSET = 1000;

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

/**
 * Stores a freshly generated week for `householdId` (the household its profile was loaded from); returns its id.
 * The id is written explicitly rather than defaulted: if the caller switched household after the profile was
 * read, the insert policy rejects the stale id instead of saving a plan built from another household's allergies.
 * One plan_slots row per non-empty slot; empty slots are rebuilt from `plans.meal_types` on read.
 * Leftovers store their cook's recipe and position, no servings and `[]` ingredients.
 */
export async function savePlan(tx: Tx, householdId: string, meta: PlanMeta, week: WeekPlan): Promise<string> {
  const [plan] = await tx<{ id: string }[]>`
    insert into plans (household_id, created_on, starts_on, meal_types, min_cooks, weekly_budget_czk, total_czk,
      over_budget_czk, warnings, leftovers)
    values (${householdId}, ${meta.createdOn}, ${meta.startsOn}, ${meta.mealTypes}, ${week.minCooks},
      ${meta.weeklyBudgetCzk}, ${week.shopping.totalCzk}, ${week.overBudgetCzk}, ${week.warnings},
      ${jsonb(tx, week.shopping.leftovers)})
    returning id`;
  const { id } = plan!;
  const slots = week.slots.filter((s) => s.kind !== "empty").map((s) => {
    if (s.recipeId === undefined) throw new Error(`${s.kind} slot at position ${s.position} has no recipe`);
    const leftover = s.kind === "leftover";
    return {
      position: s.position, day: s.day, meal: s.meal, kind: s.kind, recipe_id: s.recipeId, occasion: s.occasion ?? null,
      cook_position: leftover ? s.cookPosition : null,
      servings: leftover ? null : s.servings, ingredients: leftover ? [] : s.ingredients,
    };
  });
  if (slots.length > 0) {
    await tx`insert into plan_slots (plan_id, position, day, meal, kind, recipe_id, occasion, cook_position, servings,
        ingredients)
      select ${id}, x.position, x.day, x.meal, x.kind, x.recipe_id, x.occasion, x.cook_position, x.servings, x.ingredients
      from jsonb_to_recordset(${jsonb(tx, slots)}) as x(position integer, day integer, meal text, kind text,
        recipe_id text, occasion text, cook_position integer, servings numeric, ingredients jsonb)`;
  }
  await insertItems(tx, id, householdId, week.shopping, new Set());
  return id;
}

async function loadRows(tx: Tx, planId: string, lock = false) {
  const [plan] = await tx<PlanRow[]>`
    select id, household_id, created_on::text as created_on, starts_on::text as starts_on, meal_types, min_cooks,
      total_czk, over_budget_czk, warnings, leftovers
    from plans where id = ${planId} ${lock ? tx`for update` : tx``}`;
  if (!plan) return null;
  const [slots, items] = await Promise.all([
    tx<SlotRow[]>`select position, day, meal, kind, recipe_id, occasion, cook_position, servings, ingredients,
        rejected_recipe_ids
      from plan_slots where plan_id = ${planId} order by position`,
    tx<ItemRow[]>`select product_id, department, needed, packs, cost_czk, checked
      from shopping_list_items where plan_id = ${planId}
      order by department collate "C", product_id collate "C"`,
  ]);
  return { plan, slots, items };
}

/** The plan's meals in grid order: its `meal_types`, plus any meal a row has (legacy plans stored lunches too). */
function mealsOf(plan: PlanRow, slots: SlotRow[]): MealType[] {
  return MEAL_ORDER.filter((m) => plan.meal_types.includes(m) || slots.some((s) => s.meal === m));
}

/** Every (day, meal) of the plan in grid order, with its stored row or none (an empty slot). */
function grid(meals: MealType[], slots: SlotRow[]): { day: number; meal: MealType; row?: SlotRow }[] {
  const at = new Map(slots.map((s) => [`${s.day}|${s.meal}`, s]));
  const cells = [];
  for (let day = 0; day < DAYS; day++) {
    for (const meal of meals) cells.push({ day, meal, row: at.get(`${day}|${meal}`) });
  }
  return cells;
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

/** A stored row as core's `WeekSlot`. Legacy cooks (before 0007) have no servings: `servings` stays undefined. */
function toWeekSlot(r: SlotRow, slots: SlotRow[]): WeekSlot {
  const base = {
    day: r.day, meal: r.meal, position: r.position, kind: r.kind, recipeId: r.recipe_id,
    ...(r.occasion !== null ? { occasion: r.occasion } : {}),
  };
  if (r.kind === "leftover") return { ...base, cookPosition: r.cook_position! };
  return {
    ...base,
    ...(r.kind === "cook"
      ? { leftovers: slots.filter((s) => s.kind === "leftover" && s.cook_position === r.position).length } : {}),
    ...(r.servings !== null ? { servings: Number(r.servings) } : {}),
    ingredients: r.ingredients,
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
  const meals = mealsOf(plan, slots);
  return {
    id: plan.id,
    householdId: plan.household_id,
    startsOn: plan.starts_on,
    meals,
    plan: {
      slots: grid(meals, slots).map(({ day, meal, row }): WeekSlot =>
        row ? toWeekSlot(row, slots) : { day, meal, position: EMPTY_POSITION_OFFSET + gridPosition(day, meal), kind: "empty" }),
      shopping: toShopping(plan, items),
      overBudgetCzk: Number(plan.over_budget_czk),
      warnings: plan.warnings,
      minCooks: plan.min_cooks,
    },
    rejected: new Map(slots.map((s) => [s.position, s.rejected_recipe_ids])),
  };
}

/**
 * Writes `next` (core's `replaceWeekSlot` result for the slot at `at`) over the stored plan: totals and
 * warnings always; on a new recipe, the slot's recipe, ingredients and rejects, its leftovers' recipe, and
 * the shopping items. The plan's weekly_budget_czk is the budget at creation and is deliberately not refreshed.
 */
export async function saveReplacement(
  tx: Tx, stored: StoredPlan, at: { day: number; meal: MealType }, next: WeekPlan,
): Promise<void> {
  await tx`update plans set total_czk = ${next.shopping.totalCzk}, over_budget_czk = ${next.overBudgetCzk},
      warnings = ${next.warnings}, leftovers = ${jsonb(tx, next.shopping.leftovers)}
    where id = ${stored.id}`;
  const find = (p: WeekPlan) => p.slots.find((s) => s.day === at.day && s.meal === at.meal);
  const before = find(stored.plan), after = find(next);
  if (!before || !after || before.recipeId === undefined || after.recipeId === before.recipeId) return;
  const rejected = [...(stored.rejected.get(before.position) ?? []), before.recipeId];
  await tx`update plan_slots set recipe_id = ${after.recipeId!}, ingredients = ${jsonb(tx, after.ingredients)},
      rejected_recipe_ids = ${rejected}
    where plan_id = ${stored.id} and position = ${before.position}`;
  await tx`update plan_slots set recipe_id = ${after.recipeId!}
    where plan_id = ${stored.id} and kind = 'leftover' and cook_position = ${before.position}`;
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

/** The plan as the app sees it, read back from the stored rows; empty slots are rebuilt from the plan's meals. */
export async function readPlanDto(tx: Tx, planId: string): Promise<PlanDto> {
  const rows = await loadRows(tx, planId);
  if (!rows) throw new Error(`plan ${planId} vanished`);
  const { plan, slots, items } = rows;
  const meals = mealsOf(plan, slots);
  const byPosition = new Map(slots.map((s) => [s.position, s]));
  const days = Array.from({ length: DAYS }, (_, day) => ({ day, date: plusDays(plan.starts_on, day), slots: [] as WeekSlotDto[] }));
  for (const { day, meal, row } of grid(meals, slots)) {
    const cook = row?.kind === "leftover" ? byPosition.get(row.cook_position!) : undefined;
    days[day]!.slots.push({
      day, date: days[day]!.date, meal,
      kind: row?.kind ?? "empty",
      recipeId: row?.recipe_id ?? null,
      servings: row && row.kind !== "leftover" && row.servings !== null ? Number(row.servings) : null,
      cookOf: cook ? { day: cook.day, meal: cook.meal } : null,
      occasion: row?.occasion ?? null,
    });
  }
  return {
    id: plan.id,
    createdOn: plan.created_on,
    startsOn: plan.starts_on,
    mealTypes: meals,
    minCooks: plan.min_cooks,
    days,
    shopping: toShopping(plan, items),
    overBudgetCzk: Number(plan.over_budget_czk),
    warnings: plan.warnings,
  };
}

/** Which plan `get` reads: a given id, the plan covering a date, or (neither) the plan covering today else the latest. */
export type PlanLookup = { planId: string } | { date: string } | { today: string };

/**
 * The id of the household's plan for `lookup`, or null. A plan covers date D when starts_on <= D <= starts_on + 6;
 * among several (regenerations) the latest created wins. With `today` and no covering plan, the latest plan.
 * Filters by `householdId` on top of RLS, so only the caller's current household is ever read.
 */
export async function findPlanId(tx: Tx, householdId: string, lookup: PlanLookup): Promise<string | null> {
  const first = (rows: { id: string }[]) => rows[0]?.id ?? null;
  if ("planId" in lookup) {
    return first(await tx<{ id: string }[]>`
      select id from plans where id = ${lookup.planId} and household_id = ${householdId}`);
  }
  const date = "date" in lookup ? lookup.date : lookup.today;
  const covering = first(await tx<{ id: string }[]>`
    select id from plans
    where household_id = ${householdId} and starts_on <= ${date}::date and ${date}::date <= starts_on + 6
    order by created_at desc, id desc limit 1`);
  if (covering || "date" in lookup) return covering;
  return first(await tx<{ id: string }[]>`
    select id from plans where household_id = ${householdId} order by created_at desc, id desc limit 1`);
}
