import { eligibleRecipes, isRecent, type HistoryEntry } from "./eligibility";
import { householdServings, scaleIngredients } from "./portions";
import { scoreRecipe } from "./scoring";
import { buildShoppingList, type ShoppingResult } from "./shopping";
import type {
  Catalog, HouseholdProfile, Occasion, PantryItem, Recipe, RecipeId, RecipeIngredient,
} from "./types";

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

const TIE_WINDOW = 0.25;
const round2 = (n: number) => Math.round(n * 100) / 100;
const byId = (a: Recipe, b: Recipe) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** A chosen slot plus what the swap phase needs to respect the same pool rules. */
interface ChosenSlot { recipe: Recipe; occasion?: Occasion; allowRecent: boolean }

function validate(input: PlanInput): void {
  const n = input.profile.cooksPerWeek;
  if (!Number.isInteger(n) || n < 0) throw new Error(`Invalid cooksPerWeek: ${n}`);
  const seen = new Set<number>();
  for (const { slot } of input.occasions) {
    if (!Number.isInteger(slot) || slot < 0 || slot >= n) {
      throw new Error(`Invalid occasion slot ${slot} (cooksPerWeek ${n})`);
    }
    if (seen.has(slot)) throw new Error(`Duplicate occasion slot: ${slot}`);
    seen.add(slot);
  }
}

/** Eligible recipes for a slot, excluding `used` ids and (unless allowed) recent ones. */
function slotPool(
  input: PlanInput, occasion: Occasion | undefined, used: Set<RecipeId>, allowRecent: boolean,
): Recipe[] {
  return eligibleRecipes(input.catalog, input.profile, { occasion }).filter((r) =>
    !used.has(r.id) && (allowRecent || !isRecent(r.id, input.history, input.today)));
}

/** Highest score; ties within TIE_WINDOW broken by `rng` over candidates sorted by id. */
function pickBest(input: PlanInput, pool: Recipe[]): Recipe {
  const ctx = { profile: input.profile, pantry: input.pantry, products: input.catalog.products };
  const scored = pool.map((recipe) => ({ recipe, score: scoreRecipe(recipe, ctx) }));
  const top = Math.max(...scored.map((s) => s.score));
  const near = scored.filter((s) => s.score >= top - TIE_WINDOW).map((s) => s.recipe).sort(byId);
  const index = Math.min(Math.floor(input.rng() * near.length), near.length - 1);
  return near[index] as Recipe;
}

/** Picks a recipe for one slot; falls back to allowing recent recipes; null when nothing fits. */
function pickForSlot(
  input: PlanInput, occasion: Occasion | undefined, used: Set<RecipeId>,
): ChosenSlot | null {
  for (const allowRecent of [false, true]) {
    const pool = slotPool(input, occasion, used, allowRecent);
    if (pool.length > 0) return { recipe: pickBest(input, pool), occasion, allowRecent };
  }
  return null;
}

function scaled(input: PlanInput, recipe: Recipe): RecipeIngredient[] {
  return scaleIngredients(recipe, householdServings(input.profile), input.catalog.products);
}

function shoppingFor(input: PlanInput, recipes: Recipe[]): ShoppingResult {
  return buildShoppingList(recipes.flatMap((r) => scaled(input, r)), input.pantry, input.catalog.products);
}

/**
 * While over budget: for non-occasion slots in descending order of cost contribution,
 * try unused pool recipes in ascending standalone cost; accept the first strict improvement.
 */
function swapTowardBudget(input: PlanInput, chosen: ChosenSlot[]): ChosenSlot[] {
  const slots = [...chosen];
  const standalone = new Map<RecipeId, number>();
  const costAlone = (r: Recipe) => {
    if (!standalone.has(r.id)) standalone.set(r.id, shoppingFor(input, [r]).totalCzk);
    return standalone.get(r.id) as number;
  };
  let total = shoppingFor(input, slots.map((s) => s.recipe)).totalCzk;

  while (total > input.profile.weeklyBudgetCzk) {
    const recipesWithout = (i: number) => slots.filter((_, j) => j !== i).map((s) => s.recipe);
    const order = slots
      .map((s, i) => ({ i, s }))
      .filter(({ s }) => s.occasion === undefined)
      .map(({ i }) => ({ i, contribution: total - shoppingFor(input, recipesWithout(i)).totalCzk }))
      .sort((a, b) => b.contribution - a.contribution || a.i - b.i);

    let improved = false;
    for (const { i } of order) {
      const current = slots[i] as ChosenSlot;
      const used = new Set(slots.map((s) => s.recipe.id));
      const candidates = slotPool(input, undefined, used, current.allowRecent)
        .sort((a, b) => costAlone(a) - costAlone(b) || byId(a, b));
      for (const candidate of candidates) {
        const next = slots.map((s, j) => (j === i ? candidate : s.recipe));
        const nextTotal = shoppingFor(input, next).totalCzk;
        if (nextTotal < total) {
          slots[i] = { ...current, recipe: candidate };
          total = nextTotal;
          improved = true;
          break;
        }
      }
      if (improved) break;
    }
    if (!improved) break;
  }
  return slots;
}

export function generatePlan(input: PlanInput): PlanResult {
  validate(input);
  const occasionBySlot = new Map(input.occasions.map((o) => [o.slot, o.occasion]));
  const warnings: PlanWarning[] = [];
  const chosen: ChosenSlot[] = [];

  for (let slot = 0; slot < input.profile.cooksPerWeek; slot++) {
    const used = new Set(chosen.map((c) => c.recipe.id));
    const pick = pickForSlot(input, occasionBySlot.get(slot), used);
    if (!pick) {
      warnings.push("not_enough_recipes");
      continue;
    }
    if (pick.allowRecent) warnings.push("repeats_allowed");
    chosen.push(pick);
  }

  const final = swapTowardBudget(input, chosen);
  const shopping = shoppingFor(input, final.map((c) => c.recipe));
  warnings.push(...shopping.warnings);

  return {
    slots: final.map((c) => ({
      recipeId: c.recipe.id,
      ...(c.occasion !== undefined ? { occasion: c.occasion } : {}),
      ingredients: scaled(input, c.recipe),
    })),
    shopping,
    overBudgetCzk: round2(Math.max(0, shopping.totalCzk - input.profile.weeklyBudgetCzk)),
    warnings: [...new Set(warnings)],
  };
}
