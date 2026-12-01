import { type HistoryEntry } from "./eligibility";
import { buildShoppingList, type ShoppingResult } from "./shopping";
import {
  createContext, pickForSlot, round2, shoppingFor, swapTowardBudget, validate, type ChosenSlot,
} from "./plan-context";
import type { Catalog, HouseholdProfile, Occasion, PantryItem, RecipeId, RecipeIngredient } from "./types";

export { rankCandidates } from "./plan-context";

export interface PlanInput {
  catalog: Catalog; profile: HouseholdProfile; pantry: PantryItem[];
  history: HistoryEntry[]; today: string; occasions: { slot: number; occasion: Occasion }[];
  rng: () => number;
}
/** `ingredients` are scaled to household servings. */
export interface PlanSlot { recipeId: RecipeId; occasion?: Occasion; ingredients: RecipeIngredient[] }
export type PlanWarning = "not_enough_recipes" | "repeats_allowed" | "missing_price";
export interface PlanResult {
  slots: PlanSlot[]; shopping: ShoppingResult; overBudgetCzk: number; warnings: PlanWarning[];
}

export function generatePlan(input: PlanInput): PlanResult {
  validate(input);
  const ctx = createContext(input);
  const occasionBySlot = new Map(input.occasions.map((o) => [o.slot, o.occasion]));
  const warnings: PlanWarning[] = [];
  const bySlot = new Map<number, ChosenSlot>();
  const used = new Set<RecipeId>();
  const allSlots = Array.from({ length: input.profile.cooksPerWeek }, (_, i) => i);
  // Occasion slots are filled first so a plain slot cannot take the only matching occasion recipe.
  const fillOrder = [...allSlots.filter((i) => occasionBySlot.has(i)), ...allSlots.filter((i) => !occasionBySlot.has(i))];

  for (const slot of fillOrder) {
    const pick = pickForSlot(ctx, occasionBySlot.get(slot), used);
    if (!pick) {
      warnings.push("not_enough_recipes");
      continue;
    }
    if (pick.allowRecent) warnings.push("repeats_allowed");
    bySlot.set(slot, pick);
    used.add(pick.recipe.id);
  }
  // Output stays dense and in slot order.
  const chosen = allSlots.flatMap((i) => bySlot.get(i) ?? []);

  // The authoritative list also validates the pantry and products before swapping.
  const portions = (slots: ChosenSlot[]) => slots.map((c) => ({ recipe: c.recipe, servings: ctx.servings }));
  shoppingFor(ctx, portions(chosen));
  const final = swapTowardBudget(
    ctx,
    chosen.map((c) => ({ ...c, servings: ctx.servings, locked: c.occasion !== undefined, poolKey: "", pool: () => ctx.eligible({}) })),
    (r, _i, slots) => !slots.some((s) => s.recipe.id === r.id),
  );
  const shopping = shoppingFor(ctx, portions(final));
  warnings.push(...shopping.warnings);

  return {
    slots: final.map((c) => ({
      recipeId: c.recipe.id,
      ...(c.occasion !== undefined ? { occasion: c.occasion } : {}),
      ingredients: ctx.scaled(c.recipe),
    })),
    shopping,
    overBudgetCzk: round2(Math.max(0, shopping.totalCzk - input.profile.weeklyBudgetCzk)),
    warnings: [...new Set(warnings)],
  };
}

/**
 * "Another option" for one slot: the best eligible recipe for that slot's occasion that is neither
 * already in the plan nor in `exclude`, with the same recency fallback and tie-break as
 * `generatePlan`. There is no budget swap afterwards (the user asked for this slot); shopping and
 * overrun are recomputed. When nothing fits, the plan is returned unchanged with `not_enough_recipes`.
 *
 * @param exclude recipe ids the user already rejected for this slot; they are skipped in both the
 *   non-recent and the recent pool, so repeated taps do not alternate between two recipes.
 *
 * Precondition: `plan` was generated from the same profile and catalog as `input`. The plan's other
 * slots are not re-checked; after a profile or catalog change the app must call `generatePlan` again.
 */
export function replaceSlot(
  input: PlanInput, plan: PlanResult, slot: number, exclude: RecipeId[] = [],
): PlanResult {
  if (!Number.isInteger(slot) || slot < 0 || slot >= plan.slots.length) {
    throw new Error(`Invalid slot ${slot} (plan has ${plan.slots.length})`);
  }
  const ctx = createContext(input);
  const current = plan.slots[slot] as PlanSlot;
  const pick = pickForSlot(ctx, current.occasion, new Set([...plan.slots.map((s) => s.recipeId), ...exclude]));

  const added: PlanWarning[] = [];
  let slots = plan.slots;
  let shopping = plan.shopping;
  let overBudgetCzk = plan.overBudgetCzk;
  if (!pick) {
    added.push("not_enough_recipes");
  } else {
    if (pick.allowRecent) added.push("repeats_allowed");
    slots = plan.slots.map((s, i) => (i === slot
      ? { recipeId: pick.recipe.id, ...(current.occasion !== undefined ? { occasion: current.occasion } : {}),
          ingredients: ctx.scaled(pick.recipe) }
      : s));
    shopping = buildShoppingList(slots.flatMap((s) => s.ingredients), input.pantry, ctx.products);
    overBudgetCzk = round2(Math.max(0, shopping.totalCzk - input.profile.weeklyBudgetCzk));
  }

  const warnings = [...plan.warnings.filter((w) => w !== "missing_price"), ...added, ...shopping.warnings];
  return { slots, shopping, overBudgetCzk, warnings: [...new Set(warnings)] };
}
