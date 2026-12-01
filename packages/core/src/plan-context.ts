import { eligibleRecipes, isRecent, type EligibilityOptions } from "./eligibility";
import { householdServings, scaleIngredients } from "./portions";
import { scoreRecipe } from "./scoring";
import { buildShoppingList, costForProduct, type ShoppingResult } from "./shopping";
import type { PlanInput } from "./planner";
import type {
  AgeGroup, HouseholdProfile, Occasion, Product, ProductId, Recipe, RecipeId, RecipeIngredient,
} from "./types";

/** Shared planner internals: memoized context, candidate ranking and picking, shopping and budget swaps. */

export const TIE_WINDOW = 0.25;
export const round2 = (n: number) => Math.round(n * 100) / 100;
export const toCents = (czk: number) => Math.round(czk * 100);
export const byId = (a: Recipe, b: Recipe) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** Everything the context reads; occasions are interpreted by each planner. */
export type ContextInput = Omit<PlanInput, "occasions">;

/** A chosen slot plus what the swap phase needs to respect the same pool rules. */
export interface ChosenSlot { recipe: Recipe; occasion?: Occasion; allowRecent: boolean }

/**
 * Per-plan memoized lookups. Everything here is a pure function of the input, so caching
 * changes no result; it only avoids recomputing scaling, eligibility, recency, scores and pack costs.
 * `servings` arguments default to household servings.
 */
export interface PlanContext {
  input: ContextInput;
  products: Map<ProductId, Product>;
  /** Household servings. */
  servings: number;
  pantryQty: Map<ProductId, number>;
  scaled(recipe: Recipe, servings?: number): RecipeIngredient[];
  /** Scaled quantities per product, kept line by line so sums match `buildShoppingList` exactly. */
  lines(recipe: Recipe, servings?: number): Map<ProductId, number[]>;
  eligible(opts: EligibilityOptions): Recipe[];
  recent(id: RecipeId): boolean;
  score(recipe: Recipe): number;
  /** Cents `buildShoppingList` would charge for `total` of a product (pantry applied). */
  productCents(id: ProductId, total: number): number;
  /** Cents of `buildShoppingList` for this recipe alone. */
  standaloneCents(recipe: Recipe, servings?: number): number;
}

export function memo<K, V>(fn: (key: K) => V): (key: K) => V {
  const cache = new Map<K, V>();
  return (key) => {
    if (!cache.has(key)) cache.set(key, fn(key));
    return cache.get(key) as V;
  };
}

const optsKey = (o: EligibilityOptions) => `${o.occasion ?? ""}|${o.meal ?? ""}|${o.quick ? 1 : 0}`;

export function createContext(input: ContextInput): PlanContext {
  const products = input.catalog.products;
  const servings = householdServings(input.profile);
  const pantryQty = new Map<ProductId, number>();
  for (const { productId, quantity } of input.pantry) {
    pantryQty.set(productId, (pantryQty.get(productId) ?? 0) + quantity);
  }
  const scaledAt = memo((s: number) => memo((r: Recipe) => scaleIngredients(r, s, products)));
  const scaled = (r: Recipe, s = servings) => scaledAt(s)(r);
  const linesAt = memo((s: number) => memo((r: Recipe) => {
    const byProduct = new Map<ProductId, number[]>();
    for (const { productId, quantity } of scaled(r, s)) {
      if (!Number.isFinite(quantity) || quantity < 0) {
        throw new Error(`Invalid quantity for ${productId}: ${quantity}`);
      }
      const list = byProduct.get(productId);
      if (list) list.push(quantity); else byProduct.set(productId, [quantity]);
    }
    return byProduct;
  }));
  const lines = (r: Recipe, s = servings) => linesAt(s)(r);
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
  const standaloneAt = memo((s: number) => memo((r: Recipe) => {
    let cents = 0;
    for (const [id, qs] of lines(r, s)) cents += productCents(id, qs.reduce((sum, q) => sum + q, 0));
    return cents;
  }));
  const eligibleCache = new Map<string, Recipe[]>();
  const scoreCtx = { profile: input.profile, pantry: input.pantry, products };
  return {
    input, products, servings, pantryQty, scaled, lines, productCents,
    eligible: (opts) => {
      const key = optsKey(opts);
      let pool = eligibleCache.get(key);
      if (!pool) {
        pool = eligibleRecipes(input.catalog, input.profile, opts);
        eligibleCache.set(key, pool);
      }
      return pool;
    },
    recent: memo((id: RecipeId) => isRecent(id, input.history, input.today)),
    score: memo((r: Recipe) => scoreRecipe(r, scoreCtx)),
    standaloneCents: (r, s = servings) => standaloneAt(s)(r),
  };
}

const AGE_GROUPS = new Set<string>(["under3", "3-7", "8-12", "13+"] satisfies AgeGroup[]);

/** Validates the profile fields every planner relies on. */
export function validateProfile(profile: HouseholdProfile): void {
  const { adults, children, weeklyBudgetCzk, cooksPerWeek: n } = profile;
  if (!Number.isInteger(adults) || adults < 0) throw new Error(`Invalid adults: ${adults}`);
  for (const age of children) {
    if (!AGE_GROUPS.has(age)) throw new Error(`Unknown child age group: ${JSON.stringify(age)}`);
  }
  if (!Number.isFinite(weeklyBudgetCzk) || weeklyBudgetCzk < 0) {
    throw new Error(`Invalid weeklyBudgetCzk: ${weeklyBudgetCzk}`);
  }
  if (!Number.isInteger(n) || n < 0) throw new Error(`Invalid cooksPerWeek: ${n}`);
}

/** Profile fields plus `generatePlan`'s slot-indexed occasions. */
export function validate(input: PlanInput): void {
  validateProfile(input.profile);
  const n = input.profile.cooksPerWeek;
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
export function slotPool(
  ctx: PlanContext, occasion: Occasion | undefined, used: Set<RecipeId>, allowRecent: boolean,
): Recipe[] {
  return ctx.eligible({ occasion }).filter((r) => !used.has(r.id) && (allowRecent || !ctx.recent(r.id)));
}

/** rng index into n items, clamped to [0, n-1]; NaN counts as 0. */
export function rngIndex(rng: () => number, n: number): number {
  const i = Math.floor(rng() * n);
  return Number.isNaN(i) ? 0 : Math.min(Math.max(i, 0), n - 1);
}

/**
 * Highest score, preferring non-recent recipes when the pool has both; ties within
 * TIE_WINDOW of the top are broken by `rng` over candidates sorted by id.
 * Throws naming the recipe if a score is not finite (it would otherwise empty the tie set).
 */
export function pickBest(ctx: PlanContext, pool: Recipe[]): Recipe {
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

/**
 * Picks from `candidates` (already filtered by the caller's slot rules): non-recent first, then
 * allowing recent recipes; null when nothing fits.
 */
export function pickFrom(ctx: PlanContext, candidates: Recipe[]): { recipe: Recipe; allowRecent: boolean } | null {
  const fresh = candidates.filter((r) => !ctx.recent(r.id));
  if (fresh.length > 0) return { recipe: pickBest(ctx, fresh), allowRecent: false };
  if (candidates.length > 0) return { recipe: pickBest(ctx, candidates), allowRecent: true };
  return null;
}

/** Picks a recipe for one slot; falls back to allowing recent recipes; null when nothing fits. */
export function pickForSlot(ctx: PlanContext, occasion: Occasion | undefined, used: Set<RecipeId>): ChosenSlot | null {
  for (const allowRecent of [false, true]) {
    const pool = slotPool(ctx, occasion, used, allowRecent);
    if (pool.length > 0) return { recipe: pickBest(ctx, pool), occasion, allowRecent };
  }
  return null;
}

/** A recipe at a number of servings; one shopping-list contribution. */
export interface Portion { recipe: Recipe; servings: number }

export function shoppingFor(ctx: PlanContext, portions: Portion[]): ShoppingResult {
  return buildShoppingList(portions.flatMap((p) => ctx.scaled(p.recipe, p.servings)), ctx.input.pantry, ctx.products);
}

/**
 * Incremental cost model of a week. Per-product pack costs are independent, so a swap only
 * re-prices the products of the outgoing and incoming recipes. Needs are re-summed in slot
 * and line order, matching `buildShoppingList`, and totals are kept in integer cents.
 * Each slot keeps its own servings; a replacement is priced at that slot's servings.
 */
export class WeekCost {
  private cents = new Map<ProductId, number>();
  private recipes: Recipe[];
  private servings: number[];
  total = 0;

  constructor(private ctx: PlanContext, portions: Portion[]) {
    this.recipes = portions.map((p) => p.recipe);
    this.servings = portions.map((p) => p.servings);
    this.recipes.forEach((r, i) => {
      for (const id of ctx.lines(r, this.servings[i]).keys()) this.cents.set(id, 0);
    });
    for (const id of this.cents.keys()) this.reprice(id);
  }

  private linesAt(i: number, r: Recipe): Map<ProductId, number[]> {
    return this.ctx.lines(r, this.servings[i]);
  }

  private need(id: ProductId, recipes: (Recipe | null)[]): number {
    let sum = 0;
    recipes.forEach((r, i) => {
      for (const q of (r && this.linesAt(i, r).get(id)) ?? []) sum += q;
    });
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
    const affected = new Set(this.linesAt(i, outgoing).keys());
    if (incoming) for (const id of this.linesAt(i, incoming).keys()) affected.add(id);
    let d = 0;
    for (const id of affected) d += this.ctx.productCents(id, this.need(id, next)) - (this.cents.get(id) ?? 0);
    return d;
  }

  replace(i: number, incoming: Recipe): void {
    const outgoing = this.recipes[i] as Recipe;
    this.recipes[i] = incoming;
    for (const id of new Set([...this.linesAt(i, outgoing).keys(), ...this.linesAt(i, incoming).keys()])) {
      this.reprice(id);
    }
  }
}

/** A filled slot as the budget swap sees it. */
export interface SwapSlot {
  recipe: Recipe;
  servings: number;
  /** The slot was filled from the recent pool, so swaps may use recent recipes too. */
  allowRecent: boolean;
  /** Occasion slots are never swapped. */
  locked: boolean;
  /** Identifies `pool` for caching its ranking; slots with the same key must have the same pool. */
  poolKey: string;
  /** Eligible recipes for this slot, before the caller's week rules and recency. */
  pool(): Recipe[];
}

/**
 * While over budget: for unlocked slots in descending order of cost contribution, try pool
 * recipes (non-recent first; within each, recipes without disliked products first; then by
 * ascending standalone cost at the slot's servings); accept the first strict improvement that
 * `allowed` accepts and re-rank. Stops when no slot improves.
 *
 * @param allowed the caller's week rules (uniqueness, repeat limits) for putting `candidate`
 *   into slot `i` of the current `slots`.
 */
export function swapTowardBudget<S extends SwapSlot>(
  ctx: PlanContext, chosen: S[], allowed: (candidate: Recipe, i: number, slots: readonly S[]) => boolean,
): S[] {
  const slots = [...chosen];
  const week = new WeekCost(ctx, slots);
  const budgetCents = toCents(ctx.input.profile.weeklyBudgetCzk);
  const disliked = new Set(ctx.input.profile.dislikedProductIds);
  const hasDisliked = memo((r: Recipe) => (r.ingredients.some((i) => disliked.has(i.productId)) ? 1 : 0));
  // Rankings are built only once the week is over budget, one per pool and servings.
  const rankings = new Map<string, Recipe[]>();
  const rankingFor = (s: S) => {
    const key = `${s.poolKey}#${s.servings}`;
    let ranked = rankings.get(key);
    if (!ranked) {
      const byPreference = (a: Recipe, b: Recipe) => hasDisliked(a) - hasDisliked(b)
        || ctx.standaloneCents(a, s.servings) - ctx.standaloneCents(b, s.servings) || byId(a, b);
      ranked = rankCandidates(s.pool(), ctx.recent, byPreference);
      rankings.set(key, ranked);
    }
    return ranked;
  };

  while (week.total > budgetCents) {
    const order = slots
      .map((s, i) => ({ s, i }))
      .filter(({ s }) => !s.locked)
      .map(({ i }) => ({ i, contribution: -week.delta(i, null) }))
      .sort((a, b) => b.contribution - a.contribution || a.i - b.i);

    let improved = false;
    for (const { i } of order) {
      const current = slots[i] as S;
      const candidate = rankingFor(current).find((r) =>
        allowed(r, i, slots) && (current.allowRecent || !ctx.recent(r.id)) && week.delta(i, r) < 0);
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
