import { eligibleRecipes, isRecent, type HistoryEntry } from "./eligibility";
import { householdServings, scaleIngredients } from "./portions";
import { scoreRecipe } from "./scoring";
import { buildShoppingList, costForProduct, type ShoppingResult } from "./shopping";
import type {
  AgeGroup, Catalog, HouseholdProfile, Occasion, PantryItem, Product, ProductId, Recipe, RecipeId,
  RecipeIngredient,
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
const toCents = (czk: number) => Math.round(czk * 100);
const byId = (a: Recipe, b: Recipe) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** A chosen slot plus what the swap phase needs to respect the same pool rules. */
interface ChosenSlot { recipe: Recipe; occasion?: Occasion; allowRecent: boolean }

/**
 * Per-plan memoized lookups. Everything here is a pure function of the input, so caching
 * changes no result; it only avoids recomputing scaling, eligibility, recency, scores and pack costs.
 */
interface PlanContext {
  input: PlanInput;
  products: Map<ProductId, Product>;
  servings: number;
  pantryQty: Map<ProductId, number>;
  scaled(recipe: Recipe): RecipeIngredient[];
  /** Scaled quantities per product, kept line by line so sums match `buildShoppingList` exactly. */
  lines(recipe: Recipe): Map<ProductId, number[]>;
  eligible(occasion: Occasion | undefined): Recipe[];
  recent(id: RecipeId): boolean;
  score(recipe: Recipe): number;
  /** Cents `buildShoppingList` would charge for `total` of a product (pantry applied). */
  productCents(id: ProductId, total: number): number;
  /** Cents of `buildShoppingList` for this recipe alone. */
  standaloneCents(recipe: Recipe): number;
}

function memo<K, V>(fn: (key: K) => V): (key: K) => V {
  const cache = new Map<K, V>();
  return (key) => {
    if (!cache.has(key)) cache.set(key, fn(key));
    return cache.get(key) as V;
  };
}

function createContext(input: PlanInput): PlanContext {
  const products = input.catalog.products;
  const servings = householdServings(input.profile);
  const pantryQty = new Map<ProductId, number>();
  for (const { productId, quantity } of input.pantry) {
    pantryQty.set(productId, (pantryQty.get(productId) ?? 0) + quantity);
  }
  const scaled = memo((r: Recipe) => scaleIngredients(r, servings, products));
  const lines = memo((r: Recipe) => {
    const byProduct = new Map<ProductId, number[]>();
    for (const { productId, quantity } of scaled(r)) {
      if (!Number.isFinite(quantity) || quantity < 0) {
        throw new Error(`Invalid quantity for ${productId}: ${quantity}`);
      }
      const list = byProduct.get(productId);
      if (list) list.push(quantity); else byProduct.set(productId, [quantity]);
    }
    return byProduct;
  });
  const productCost = new Map<string, number>();
  const productCents = (id: ProductId, total: number) => {
    const key = `${id}|${total}`;
    let cents = productCost.get(key);
    if (cents === undefined) {
      cents = toCents(costForProduct(products.get(id) as Product, total, pantryQty.get(id) ?? 0));
      productCost.set(key, cents);
    }
    return cents;
  };
  const scoreCtx = { profile: input.profile, pantry: input.pantry, products };
  return {
    input, products, servings, pantryQty, scaled, lines, productCents,
    eligible: memo((occasion: Occasion | undefined) => eligibleRecipes(input.catalog, input.profile, { occasion })),
    recent: memo((id: RecipeId) => isRecent(id, input.history, input.today)),
    score: memo((r: Recipe) => scoreRecipe(r, scoreCtx)),
    standaloneCents: memo((r: Recipe) => {
      let cents = 0;
      for (const [id, qs] of lines(r)) cents += productCents(id, qs.reduce((s, q) => s + q, 0));
      return cents;
    }),
  };
}

const AGE_GROUPS = new Set<string>(["under3", "3-7", "8-12", "13+"] satisfies AgeGroup[]);

function validate(input: PlanInput): void {
  const { adults, children, weeklyBudgetCzk, cooksPerWeek: n } = input.profile;
  if (!Number.isInteger(adults) || adults < 0) throw new Error(`Invalid adults: ${adults}`);
  for (const age of children) {
    if (!AGE_GROUPS.has(age)) throw new Error(`Unknown child age group: ${JSON.stringify(age)}`);
  }
  if (!Number.isFinite(weeklyBudgetCzk) || weeklyBudgetCzk < 0) {
    throw new Error(`Invalid weeklyBudgetCzk: ${weeklyBudgetCzk}`);
  }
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

/** Non-recent recipes first, then recent ones; each group sorted by `compare`. */
export function rankCandidates(
  pool: Recipe[], isRecentId: (id: RecipeId) => boolean, compare: (a: Recipe, b: Recipe) => number,
): Recipe[] {
  const fresh = pool.filter((r) => !isRecentId(r.id)).sort(compare);
  const recent = pool.filter((r) => isRecentId(r.id)).sort(compare);
  return [...fresh, ...recent];
}

/** Eligible recipes for a slot, excluding `used` ids and (unless allowed) recent ones. */
function slotPool(
  ctx: PlanContext, occasion: Occasion | undefined, used: Set<RecipeId>, allowRecent: boolean,
): Recipe[] {
  return ctx.eligible(occasion).filter((r) => !used.has(r.id) && (allowRecent || !ctx.recent(r.id)));
}

/** rng index into n items, clamped to [0, n-1]; NaN counts as 0. */
function rngIndex(rng: () => number, n: number): number {
  const i = Math.floor(rng() * n);
  return Number.isNaN(i) ? 0 : Math.min(Math.max(i, 0), n - 1);
}

/**
 * Highest score, preferring non-recent recipes when the pool has both; ties within
 * TIE_WINDOW of the top are broken by `rng` over candidates sorted by id.
 * Throws naming the recipe if a score is not finite (it would otherwise empty the tie set).
 */
function pickBest(ctx: PlanContext, pool: Recipe[]): Recipe {
  const fresh = pool.filter((r) => !ctx.recent(r.id));
  const group = fresh.length > 0 ? fresh : pool;
  for (const r of group) {
    const score = ctx.score(r);
    if (!Number.isFinite(score)) throw new Error(`Non-finite score for recipe ${r.id}: ${score}`);
  }
  const top = Math.max(...group.map((r) => ctx.score(r)));
  const near = group.filter((r) => ctx.score(r) >= top - TIE_WINDOW).sort(byId);
  return near[rngIndex(ctx.input.rng, near.length)] as Recipe;
}

/** Picks a recipe for one slot; falls back to allowing recent recipes; null when nothing fits. */
function pickForSlot(ctx: PlanContext, occasion: Occasion | undefined, used: Set<RecipeId>): ChosenSlot | null {
  for (const allowRecent of [false, true]) {
    const pool = slotPool(ctx, occasion, used, allowRecent);
    if (pool.length > 0) return { recipe: pickBest(ctx, pool), occasion, allowRecent };
  }
  return null;
}

function shoppingFor(ctx: PlanContext, recipes: Recipe[]): ShoppingResult {
  return buildShoppingList(recipes.flatMap((r) => ctx.scaled(r)), ctx.input.pantry, ctx.products);
}

/**
 * Incremental cost model of a week. Per-product pack costs are independent, so a swap only
 * re-prices the products of the outgoing and incoming recipes. Needs are re-summed in slot
 * and line order, matching `buildShoppingList`, and totals are kept in integer cents.
 */
class WeekCost {
  private cents = new Map<ProductId, number>();
  total = 0;

  constructor(private ctx: PlanContext, private recipes: Recipe[]) {
    for (const r of recipes) for (const id of ctx.lines(r).keys()) this.cents.set(id, 0);
    for (const id of this.cents.keys()) this.reprice(id);
  }

  private need(id: ProductId, recipes: (Recipe | null)[]): number {
    let sum = 0;
    for (const r of recipes) for (const q of (r && this.ctx.lines(r).get(id)) ?? []) sum += q;
    return sum;
  }

  private reprice(id: ProductId): void {
    const next = this.ctx.productCents(id, this.need(id, this.recipes));
    this.total += next - (this.cents.get(id) ?? 0);
    this.cents.set(id, next);
  }

  /** Change in total (cents) if slot `i` held `incoming` (null = removed). */
  delta(i: number, incoming: Recipe | null): number {
    const outgoing = this.recipes[i] as Recipe;
    const next = this.recipes.map((r, j) => (j === i ? incoming : r));
    const affected = new Set(this.ctx.lines(outgoing).keys());
    if (incoming) for (const id of this.ctx.lines(incoming).keys()) affected.add(id);
    let d = 0;
    for (const id of affected) d += this.ctx.productCents(id, this.need(id, next)) - (this.cents.get(id) ?? 0);
    return d;
  }

  replace(i: number, incoming: Recipe): void {
    const outgoing = this.recipes[i] as Recipe;
    this.recipes[i] = incoming;
    for (const id of new Set([...this.ctx.lines(outgoing).keys(), ...this.ctx.lines(incoming).keys()])) {
      this.reprice(id);
    }
  }
}

/**
 * While over budget: for non-occasion slots in descending order of cost contribution, try
 * pool recipes (non-recent first; within each, recipes without disliked products first; then by
 * ascending standalone cost); accept the first strict improvement and re-rank. Stops when no
 * slot improves.
 */
function swapTowardBudget(ctx: PlanContext, chosen: ChosenSlot[]): ChosenSlot[] {
  const slots = [...chosen];
  const week = new WeekCost(ctx, slots.map((s) => s.recipe));
  const budgetCents = toCents(ctx.input.profile.weeklyBudgetCzk);
  const disliked = new Set(ctx.input.profile.dislikedProductIds);
  const hasDisliked = memo((r: Recipe) => (r.ingredients.some((i) => disliked.has(i.productId)) ? 1 : 0));
  const byPreference = (a: Recipe, b: Recipe) =>
    hasDisliked(a) - hasDisliked(b) || ctx.standaloneCents(a) - ctx.standaloneCents(b) || byId(a, b);
  let ranked: Recipe[] | undefined; // built only once the week is over budget

  while (week.total > budgetCents) {
    ranked ??= rankCandidates(ctx.eligible(undefined), ctx.recent, byPreference);
    const order = slots
      .map((s, i) => ({ s, i }))
      .filter(({ s }) => s.occasion === undefined)
      .map(({ i }) => ({ i, contribution: -week.delta(i, null) }))
      .sort((a, b) => b.contribution - a.contribution || a.i - b.i);

    let improved = false;
    for (const { i } of order) {
      const current = slots[i] as ChosenSlot;
      const used = new Set(slots.map((s) => s.recipe.id));
      const candidate = (ranked as Recipe[]).find((r) =>
        !used.has(r.id) && (current.allowRecent || !ctx.recent(r.id)) && week.delta(i, r) < 0);
      if (candidate) {
        week.replace(i, candidate);
        slots[i] = { ...current, recipe: candidate };
        improved = true;
        break;
      }
    }
    if (!improved) break;
  }
  return slots;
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
  shoppingFor(ctx, chosen.map((c) => c.recipe));
  const final = swapTowardBudget(ctx, chosen);
  const shopping = shoppingFor(ctx, final.map((c) => c.recipe));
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
