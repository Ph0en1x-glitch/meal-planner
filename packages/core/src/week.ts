import type { EligibilityOptions } from "./eligibility";
import {
  createContext, optsKey, pickFrom, round2, shoppingFor, swapTowardBudget, validateProfile, type PlanContext, type SwapSlot,
} from "./plan-context";
import type { PlanInput, PlanWarning } from "./planner";
import type { ShoppingResult } from "./shopping";
import type { MealType, Recipe, RecipeId, RecipeIngredient } from "./types";
import { layoutWeek, type LayoutSlot, type WeekOccasion } from "./week-layout";

export interface WeekInput extends Omit<PlanInput, "occasions"> { occasions: WeekOccasion[] }
/**
 * cook → `recipeId`, `servings` = household × (1 + leftovers), `ingredients` scaled to them.
 * quick → `recipeId`, household `servings` and `ingredients`. leftover → the cook's `recipeId` only.
 * empty → only day, meal, position and kind; a cook or quick slot nothing fits becomes empty,
 * as do that cook's leftovers (with `not_enough_recipes`).
 */
export interface WeekSlot extends LayoutSlot { recipeId?: RecipeId; servings?: number; ingredients?: RecipeIngredient[] }
export type WeekWarning = PlanWarning | "not_enough_cooks";
export interface WeekPlan {
  slots: WeekSlot[]; shopping: ShoppingResult; overBudgetCzk: number; warnings: WeekWarning[]; minCooks: number;
}

const DEFAULT_MEALS: MealType[] = ["dinner"];
const MAX_QUICK_USES = 2;
/**
 * Quick repeat rules, strictest first. Repeats are judged by recipe and day, whatever the meal: a gap of
 * 0 days (breakfast and snack on one day) needs `sameDay`, a gap of 1 day needs `adjacent`. Adjacent days
 * are relaxed before a third use; with a third use allowed, non-adjacent candidates are still tried first.
 * Below the last resort a recipe never lands on three days in a row. The last resort allows anything, so a
 * non-empty pool always fills the slot.
 */
const QUICK_LEVELS = [
  { maxUses: MAX_QUICK_USES, adjacent: false, sameDay: false },
  { maxUses: MAX_QUICK_USES, adjacent: true, sameDay: false },
  { maxUses: Infinity, adjacent: false, sameDay: false },
  { maxUses: Infinity, adjacent: true, sameDay: false },
  { maxUses: Infinity, adjacent: true, sameDay: true },
] as const;
type QuickLevel = (typeof QUICK_LEVELS)[number];

/** A cook or quick slot with its recipe, as filled and as the budget swap sees it. */
interface Fill extends SwapSlot { slot: LayoutSlot }

/** Whether `r` may go into quick slot `slot` under `level`, given the other filled slots. */
function quickAllowed(r: Recipe, slot: LayoutSlot, level: QuickLevel, others: readonly Fill[]): boolean {
  let uses = 0;
  const days = new Set<number>([slot.day]);
  for (const f of others) {
    if (f.slot.position === slot.position || f.recipe.id !== r.id) continue;
    if (f.slot.kind === "cook") return false; // a cook recipe is never also a quick one
    uses++;
    const gap = Math.abs(f.slot.day - slot.day);
    if (gap === 0 && !level.sameDay) return false;
    if (gap === 1 && !level.adjacent) return false;
    days.add(f.slot.day);
  }
  if (!level.sameDay) {
    for (let d = slot.day - 2; d <= slot.day; d++) if (days.has(d) && days.has(d + 1) && days.has(d + 2)) return false;
  }
  return uses < level.maxUses;
}

/** No cook recipe appears in any other slot (cook or quick). */
function cookAllowed(r: Recipe, slot: LayoutSlot, others: readonly Fill[]): boolean {
  return !others.some((f) => f.slot.position !== slot.position && f.recipe.id === r.id);
}

/** Occasion slots first, so a plain slot cannot take the only matching occasion recipe; then position order. */
const fillOrder = (slots: LayoutSlot[]) =>
  [...slots.filter((s) => s.occasion !== undefined), ...slots.filter((s) => s.occasion === undefined)];

function fillCooks(ctx: PlanContext, layout: LayoutSlot[], fills: Fill[], warnings: WeekWarning[]): void {
  for (const slot of fillOrder(layout.filter((s) => s.kind === "cook"))) {
    let opts: EligibilityOptions = { occasion: slot.occasion, meal: slot.meal };
    let pick = pickFrom(ctx, ctx.eligible(opts).filter((r) => cookAllowed(r, slot, fills)));
    if (!pick && slot.occasion !== undefined) {
      // No occasion recipe left: a plain recipe of the meal, with a warning; the slot keeps its occasion.
      warnings.push("not_enough_recipes");
      opts = { meal: slot.meal };
      pick = pickFrom(ctx, ctx.eligible(opts).filter((r) => cookAllowed(r, slot, fills)));
    }
    if (!pick) {
      warnings.push("not_enough_recipes");
      continue;
    }
    if (pick.allowRecent) warnings.push("repeats_allowed");
    fills.push({
      slot, recipe: pick.recipe, servings: ctx.servings * (1 + (slot.leftovers ?? 0)), allowRecent: pick.allowRecent,
      locked: slot.occasion !== undefined, poolKey: `cook|${optsKey(opts)}`, pool: () => ctx.eligible(opts),
    });
  }
}

function fillQuick(ctx: PlanContext, layout: LayoutSlot[], fills: Fill[], warnings: WeekWarning[]): void {
  for (const slot of fillOrder(layout.filter((s) => s.kind === "quick"))) {
    let opts: EligibilityOptions = { occasion: slot.occasion, meal: slot.meal, quick: true };
    if (slot.occasion !== undefined && ctx.eligible(opts).length === 0) {
      // No quick recipe carries the tag: a plain quick recipe of the meal, with a warning.
      warnings.push("not_enough_recipes");
      opts = { meal: slot.meal, quick: true };
    }
    const pool = ctx.eligible(opts);
    let picked: { pick: { recipe: Recipe; allowRecent: boolean }; relaxed: boolean } | undefined;
    for (const [i, level] of QUICK_LEVELS.entries()) {
      const pick = pickFrom(ctx, pool.filter((r) => quickAllowed(r, slot, level, fills)));
      if (pick) {
        picked = { pick, relaxed: i > 0 };
        break;
      }
    }
    if (!picked) {
      warnings.push("not_enough_recipes");
      continue;
    }
    if (picked.relaxed || picked.pick.allowRecent) warnings.push("repeats_allowed");
    fills.push({
      slot, recipe: picked.pick.recipe, servings: ctx.servings, allowRecent: picked.pick.allowRecent,
      locked: slot.occasion !== undefined, poolKey: `quick|${optsKey(opts)}`, pool: () => ctx.eligible(opts),
    });
  }
}

/**
 * Plans a week: lays out cooks, leftovers and quick slots (`layoutWeek`), then picks recipes.
 * - Cooks are capped to the number of distinct lunch/dinner recipes the household can eat (never below
 *   minCooks), with `not_enough_recipes`, so a small pool gets fewer cooks with leftovers instead of empties.
 * - Cooks: a recipe of the slot's meal (and occasion; else a plain one with `not_enough_recipes`),
 *   never repeated in the week, scaled to
 *   household × (1 + leftovers). Leftovers copy the cook's recipe and add no ingredients.
 * - Quick slots: a quick recipe of the meal, ≤ 2 uses a week, never twice on one day or on adjacent days
 *   (whatever the meal), never a cook's recipe; relaxed with `repeats_allowed` (adjacent days first, then a
 *   third use, then the same day as a last resort).
 * - All picks prefer recipes outside the 21-day history (`repeats_allowed` otherwise) and use the
 *   score, tie window and `rng` of `generatePlan`.
 * - Shopping covers every cook and quick slot; budget swaps run over unlocked (non-occasion) cook
 *   and quick slots and keep all of the rules above.
 */
export function generateWeek(input: WeekInput): WeekPlan {
  validateProfile(input.profile);
  const mealTypes = input.profile.mealTypes ?? DEFAULT_MEALS;
  const ctx = createContext(input);
  let layout = layoutWeek(mealTypes, input.profile.cooksPerWeek, input.occasions);
  const warnings: WeekWarning[] = layout.notEnoughCooks ? ["not_enough_cooks"] : [];
  // More cooks than distinct cook recipes would leave cooks unfilled (empty slots) although fewer cooks with
  // leftovers cover the week: cap the cooks to the pool, never below minCooks.
  const pool = new Set(mealTypes.filter((m) => m === "lunch" || m === "dinner")
    .flatMap((meal) => ctx.eligible({ meal }).map((r) => r.id)));
  const cap = Math.max(pool.size, layout.minCooks);
  if (input.profile.cooksPerWeek > cap && layout.slots.filter((s) => s.kind === "cook").length > cap) {
    warnings.push("not_enough_recipes");
    layout = layoutWeek(mealTypes, cap, input.occasions);
  }

  const fills: Fill[] = [];
  fillCooks(ctx, layout.slots, fills, warnings);
  fillQuick(ctx, layout.slots, fills, warnings);
  // Slot order fixes the summation order, so the swap's costs match the final shopping list.
  fills.sort((a, b) => a.slot.position - b.slot.position);

  // The authoritative list also validates the pantry and products before swapping.
  shoppingFor(ctx, fills);
  const final = swapTowardBudget(ctx, fills, (r, i, slots) => {
    const { slot } = slots[i] as Fill;
    return slot.kind === "cook" ? cookAllowed(r, slot, slots) : quickAllowed(r, slot, QUICK_LEVELS[0], slots);
  });
  const shopping = shoppingFor(ctx, final);
  warnings.push(...shopping.warnings);

  // A cook or quick slot nothing fits becomes empty, and so do the leftovers of such a cook.
  const byPosition = new Map(final.map((f) => [f.slot.position, f]));
  const empty = ({ day, meal, position }: LayoutSlot): WeekSlot => ({ day, meal, position, kind: "empty" });
  const slots = layout.slots.map((slot): WeekSlot => {
    if (slot.kind === "empty") return empty(slot);
    if (slot.kind === "leftover") {
      const cook = byPosition.get(slot.cookPosition as number);
      return cook ? { ...slot, recipeId: cook.recipe.id } : empty(slot);
    }
    const f = byPosition.get(slot.position);
    return f ? { ...slot, recipeId: f.recipe.id, servings: f.servings, ingredients: ctx.scaled(f.recipe, f.servings) } : empty(slot);
  });

  return {
    slots,
    shopping,
    overBudgetCzk: round2(Math.max(0, shopping.totalCzk - input.profile.weeklyBudgetCzk)),
    warnings: [...new Set(warnings)],
    minCooks: layout.minCooks,
  };
}

/** `replaceWeekSlot` with an explicit recipe that does not fit the slot or the household. */
export class NotEligibleError extends Error {
  constructor() {
    super("not_eligible");
    this.name = "NotEligibleError";
  }
}

/**
 * Replaces the recipe of one cook or quick slot of `plan`, found by `{day, meal}`.
 * - Cook: the same meal/occasion pool and fallback as `generateWeek`; never a recipe used by another
 *   cook or quick slot, the current one, or in `exclude`. Servings are kept, ingredients rescaled,
 *   and its leftovers follow the new recipe.
 * - Quick: the same quick pool under the repeat rules against the rest of the week (relaxed with
 *   `repeats_allowed` as in `generateWeek`), never the current recipe or one in `exclude`.
 * - Leftover, empty or missing slot: throws `Error("not_replaceable")`.
 * - No alternative: the plan is returned unchanged plus `not_enough_recipes`.
 * - `opts.recipeId` (an explicit pick, e.g. undoing a replace): that recipe instead of the best one. It must fit
 *   the slot's meal, the allergens and kid mode, and for a quick slot take at most 20 minutes, else
 *   `NotEligibleError`; the week's uniqueness, repeat, recency and occasion rules and `exclude` do not apply.
 *   The slot's current recipe (still eligible) returns `plan` itself.
 * Shopping and `overBudgetCzk` are rebuilt; no budget swap runs. Warnings follow `replaceSlot`.
 */
export function replaceWeekSlot(
  input: WeekInput, plan: WeekPlan, at: { day: number; meal: MealType }, exclude: RecipeId[] = [],
  opts: { recipeId?: RecipeId } = {},
): WeekPlan {
  const target = plan.slots.find((s) => s.day === at.day && s.meal === at.meal);
  if (!target || (target.kind !== "cook" && target.kind !== "quick")) throw new Error("not_replaceable");
  validateProfile(input.profile);
  const ctx = createContext(input);
  const byRecipeId = new Map(input.catalog.recipes.map((r) => [r.id, r]));
  const recipes = {
    get(id: RecipeId | undefined): Recipe {
      const r = id === undefined ? undefined : byRecipeId.get(id);
      if (!r) throw new Error("recipe_not_in_catalog");
      return r;
    },
  };
  const skip = new Set<RecipeId>([target.recipeId as RecipeId, ...exclude]);

  // The rest of the week as fills (the target itself is skipped by position inside the rule checks).
  const others: Fill[] = [];
  for (const s of plan.slots) {
    if ((s.kind !== "cook" && s.kind !== "quick") || s.position === target.position) continue;
    others.push({
      slot: s, recipe: recipes.get(s.recipeId), servings: s.servings as number,
      allowRecent: false, locked: false, poolKey: "", pool: () => [],
    });
  }

  const added: WeekWarning[] = [];
  let picked: { recipe: Recipe; allowRecent: boolean; relaxed: boolean } | null = null;
  if (opts.recipeId !== undefined) {
    const recipe = ctx.eligible({ meal: target.meal, quick: target.kind === "quick" }).find((r) => r.id === opts.recipeId);
    if (!recipe) throw new NotEligibleError();
    if (recipe.id === target.recipeId) return plan;
    picked = { recipe, allowRecent: false, relaxed: false };
  } else if (target.kind === "cook") {
    const tryOpts = (opts: EligibilityOptions) =>
      pickFrom(ctx, ctx.eligible(opts).filter((r) => !skip.has(r.id) && cookAllowed(r, target, others)));
    let pick = tryOpts({ occasion: target.occasion, meal: target.meal });
    if (!pick && target.occasion !== undefined) {
      added.push("not_enough_recipes");
      pick = tryOpts({ meal: target.meal });
    }
    if (pick) picked = { ...pick, relaxed: false };
  } else {
    let opts: EligibilityOptions = { occasion: target.occasion, meal: target.meal, quick: true };
    if (target.occasion !== undefined && ctx.eligible(opts).length === 0) {
      added.push("not_enough_recipes");
      opts = { meal: target.meal, quick: true };
    }
    const pool = ctx.eligible(opts).filter((r) => !skip.has(r.id));
    for (const [i, level] of QUICK_LEVELS.entries()) {
      const pick = pickFrom(ctx, pool.filter((r) => quickAllowed(r, target, level, others)));
      if (pick) {
        picked = { ...pick, relaxed: i > 0 };
        break;
      }
    }
  }

  let slots = plan.slots;
  let shopping = plan.shopping;
  let overBudgetCzk = plan.overBudgetCzk;
  if (!picked) {
    added.push("not_enough_recipes");
  } else {
    const { recipe } = picked;
    if (picked.relaxed || picked.allowRecent) added.push("repeats_allowed");
    const servings = target.servings as number;
    slots = plan.slots.map((s): WeekSlot => {
      if (s.position === target.position) return { ...s, recipeId: recipe.id, servings, ingredients: ctx.scaled(recipe, servings) };
      if (s.kind === "leftover" && s.cookPosition === target.position) return { ...s, recipeId: recipe.id };
      return s;
    });
    const portions = slots.flatMap((s) =>
      (s.kind === "cook" || s.kind === "quick")
        ? [{ recipe: recipes.get(s.recipeId), servings: s.servings as number }] : []);
    shopping = shoppingFor(ctx, portions);
    overBudgetCzk = round2(Math.max(0, shopping.totalCzk - input.profile.weeklyBudgetCzk));
  }

  const warnings = [...plan.warnings.filter((w) => w !== "missing_price"), ...added, ...shopping.warnings];
  return { ...plan, slots, shopping, overBudgetCzk, warnings: [...new Set(warnings)] };
}
