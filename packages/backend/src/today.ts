import {
  buildShoppingList, eligibleRecipes, householdServings, isRecent, scaleIngredients, suggestDish,
  type ChosenPack, type Occasion, type ShoppingResult, type TodayMeal, type TodayRelaxation,
} from "@meal-planner/core";
import { loadCatalog, type Tx } from "./catalog";
import { pragueToday } from "./dates";
import { loadPlanningContext } from "./household";

/** The dish of the day as the app sees it. */
export interface DayPickDto {
  /** Prague date of the pick (today_pick or the last reroll). */
  pickedOn: string;
  createdAt: string;
  meal: TodayMeal;
  maxMinutes: number | null;
  occasion: Occasion | null;
  recipeId: string;
  /** Household servings. */
  servings: number;
  /** Recipes shown in this pick, oldest first; the current one is among them. */
  seen: string[];
  shopping: {
    items: {
      productId: string; department: string; needed: number; packs: ChosenPack[]; costCzk: number;
      checked: boolean; checkedBy: string | null;
    }[];
    totalCzk: number;
  };
  warnings: string[];
  relaxed: TodayRelaxation[];
}

export interface TodayQuestions { meal: TodayMeal; maxMinutes?: number; occasion?: Occasion }

export type TodayErrorCode = "no_household" | "not_found" | "not_eligible" | "no_recipes";
/** An expected outcome the handler maps to its status: 409, 404, 400, 409. */
export class TodayError extends Error {
  constructor(readonly code: TodayErrorCode) { super(code); }
}

interface Deps { now: () => Date; rng: () => number }

interface PickRow {
  household_id: string; created_at: Date; picked_on: string; meal: TodayMeal; max_minutes: number | null;
  occasion: Occasion | null; recipe_id: string; servings: string; seen_recipe_ids: string[]; total_czk: string;
  warnings: string[]; relaxed: TodayRelaxation[];
}

/** What a pick stores; the shopping list goes to day_pick_items. */
interface Chosen {
  questions: TodayQuestions; recipeId: string; servings: number; seen: string[]; shopping: ShoppingResult;
  warnings: string[]; relaxed: TodayRelaxation[];
}

const jsonb = (tx: Tx, value: unknown) => tx.json(value as Parameters<Tx["json"]>[0]);

/**
 * Runs `fn` as the session user (the tables' owner): clients have no write grant on day_picks or
 * day_pick_items (nor the row lock that needs one), so the function writes them itself. Every statement
 * inside filters by an explicit household id. Back to `authenticated` afterwards.
 * No try/finally on purpose: any error inside `fn` rolls the whole transaction back (the handler never catches
 * and continues), and after a failed statement a `set local role` would itself fail and hide the real error.
 */
async function asOwner<T>(tx: Tx, fn: () => Promise<T>): Promise<T> {
  await tx`set local role none`;
  const result = await fn();
  await tx`set local role authenticated`;
  return result;
}

async function householdId(tx: Tx): Promise<string> {
  const [h] = await tx<{ id: string | null }[]>`select public.my_household_id() as id`;
  if (!h?.id) throw new TodayError("no_household");
  return h.id;
}

/** Locks the household's pick row (if any) until the transaction ends; returns it. */
function lockPick(tx: Tx, household: string): Promise<PickRow | undefined> {
  return asOwner(tx, async () => (await tx<PickRow[]>`
    select household_id, created_at, picked_on::text as picked_on, meal, max_minutes, occasion, recipe_id, servings,
      seen_recipe_ids, total_czk, warnings, relaxed
    from day_picks where household_id = ${household} for update`)[0]);
}

/** Profile, pantry, history and catalog for a pick on `today`, for the household that was locked. */
async function context(tx: Tx, household: string, today: string) {
  const [catalog, ctx] = await Promise.all([
    loadCatalog(tx),
    loadPlanningContext(tx, today).catch((e: unknown) => {
      throw e instanceof Error && e.message === "no_household" ? new TodayError("no_household") : e;
    }),
  ]);
  // The caller switched household between the lock and the read: nothing consistent to write.
  if (ctx.householdId !== household) throw new Error("household changed during the request");
  return { catalog, ...ctx };
}

/**
 * Writes the pick, today's history row and the list. The pick row is upserted first, so a concurrent first pick of the same household
 * waits here for this one to commit. Items are upserted on (household, product): a product the new dish still
 * needs keeps its row, `checked` and `checked_by`; the others are deleted; new ones start unchecked.
 * The insert only happens while the caller is still a member of `household`.
 */
async function savePick(tx: Tx, household: string, now: Date, today: string, c: Chosen): Promise<void> {
  await asOwner(tx, async () => {
    const saved = await tx`
      insert into day_picks (household_id, created_at, picked_on, meal, max_minutes, occasion, recipe_id, servings,
        seen_recipe_ids, total_czk, warnings, relaxed)
      select ${household}, ${now}, ${today}, ${c.questions.meal}, ${c.questions.maxMinutes ?? null},
        ${c.questions.occasion ?? null}, ${c.recipeId}, ${c.servings}, ${c.seen}, ${c.shopping.totalCzk}, ${c.warnings},
        ${c.relaxed}
      where public.my_household_id() = ${household}
      on conflict (household_id) do update set created_at = excluded.created_at, picked_on = excluded.picked_on,
        meal = excluded.meal, max_minutes = excluded.max_minutes, occasion = excluded.occasion,
        recipe_id = excluded.recipe_id, servings = excluded.servings, seen_recipe_ids = excluded.seen_recipe_ids,
        total_czk = excluded.total_czk, warnings = excluded.warnings, relaxed = excluded.relaxed
      returning 1`;
    if (saved.length === 0) throw new Error("household changed during the request");
    // The last dish shown today stays history after a later day's pick replaces the row above.
    await tx`insert into day_pick_history (household_id, picked_on, recipe_id)
      values (${household}, ${today}, ${c.recipeId})
      on conflict (household_id, picked_on) do update set recipe_id = excluded.recipe_id`;
    const rows = c.shopping.items.map((i) => ({
      product_id: i.productId, department: i.department, needed: i.needed, packs: i.packs, cost_czk: i.costCzk,
    }));
    if (rows.length > 0) {
      await tx`insert into day_pick_items (pick_household_id, product_id, department, needed, packs, cost_czk)
        select ${household}, x.product_id, x.department, x.needed, x.packs, x.cost_czk
        from jsonb_to_recordset(${jsonb(tx, rows)}) as x(product_id text, department text, needed numeric, packs jsonb,
          cost_czk numeric)
        on conflict (pick_household_id, product_id) do update set department = excluded.department,
          needed = excluded.needed, packs = excluded.packs, cost_czk = excluded.cost_czk`;
    }
    await tx`delete from day_pick_items
      where pick_household_id = ${household} and product_id <> all(${rows.map((r) => r.product_id)}::text[])`;
  });
}

/** The household's pick read back under RLS, or null. */
export async function readPick(tx: Tx, household: string): Promise<DayPickDto | null> {
  const [p] = await tx<PickRow[]>`
    select household_id, created_at, picked_on::text as picked_on, meal, max_minutes, occasion, recipe_id, servings,
      seen_recipe_ids, total_czk, warnings, relaxed
    from day_picks where household_id = ${household}`;
  if (!p) return null;
  const items = await tx<{
    product_id: string; department: string; needed: string; packs: ChosenPack[]; cost_czk: string; checked: boolean;
    checked_by: string | null;
  }[]>`select product_id, department, needed, packs, cost_czk, checked, checked_by from day_pick_items
    where pick_household_id = ${household} order by department collate "C", product_id collate "C"`;
  return {
    pickedOn: p.picked_on,
    createdAt: p.created_at.toISOString(),
    meal: p.meal,
    maxMinutes: p.max_minutes,
    occasion: p.occasion,
    recipeId: p.recipe_id,
    servings: Number(p.servings),
    seen: p.seen_recipe_ids,
    shopping: {
      items: items.map((i) => ({
        productId: i.product_id, department: i.department, needed: Number(i.needed), packs: i.packs,
        costCzk: Number(i.cost_czk), checked: i.checked, checkedBy: i.checked_by,
      })),
      totalCzk: Number(p.total_czk),
    },
    warnings: p.warnings,
    relaxed: p.relaxed,
  };
}

async function finish(tx: Tx, household: string): Promise<DayPickDto> {
  const pick = await readPick(tx, household);
  if (!pick) throw new Error("day pick vanished");
  return pick;
}

/** A new pick: replaces the household's dish of the day and starts a new `seen`. */
export async function todayPick(tx: Tx, deps: Deps, q: TodayQuestions): Promise<DayPickDto> {
  const now = deps.now(), today = pragueToday(now);
  const household = await householdId(tx);
  await lockPick(tx, household);
  const ctx = await context(tx, household, today);
  const s = suggestDish({ ...ctx, ...q, today, rng: deps.rng });
  if (!s) throw new TodayError("no_recipes");
  await savePick(tx, household, now, today, {
    questions: q, recipeId: s.recipeId, servings: s.servings, seen: [s.recipeId], shopping: s.shopping,
    warnings: s.warnings, relaxed: s.relaxed,
  });
  return finish(tx, household);
}

const questionsOf = (p: PickRow): TodayQuestions => ({
  meal: p.meal,
  ...(p.max_minutes !== null ? { maxMinutes: p.max_minutes } : {}),
  ...(p.occasion !== null ? { occasion: p.occasion } : {}),
});

/** Order in which core gives constraints up; an undo reports the ones its recipe breaks in this order. */
const RELAX_ORDER: TodayRelaxation[] = ["recent", "time", "occasion"];

/**
 * Another dish for the same questions. Without `recipeId`: the best dish not yet in `seen`, appended to it. Once
 * every dish was shown the cycle restarts (`repeats_allowed`): `seen` becomes the replaced dish and the new one,
 * and the new one is never the dish being replaced while another fits.
 * With `recipeId` (undo): that dish if it is in `seen` and still passes the hard filters (allergens, kid mode,
 * meal), else `not_eligible`; `seen` is unchanged and `relaxed` lists the questions it does not meet.
 */
export async function todayReroll(tx: Tx, deps: Deps, recipeId?: string): Promise<DayPickDto> {
  const now = deps.now(), today = pragueToday(now);
  const household = await householdId(tx);
  const row = await lockPick(tx, household);
  if (!row) throw new TodayError("not_found");
  const q = questionsOf(row);
  const ctx = await context(tx, household, today);

  if (recipeId !== undefined) {
    const recipe = row.seen_recipe_ids.includes(recipeId)
      ? eligibleRecipes(ctx.catalog, ctx.profile, { meal: q.meal }).find((r) => r.id === recipeId) : undefined;
    if (!recipe) throw new TodayError("not_eligible");
    const servings = householdServings(ctx.profile);
    const shopping = buildShoppingList(scaleIngredients(recipe, servings, ctx.catalog.products), ctx.pantry,
      ctx.catalog.products);
    const broken = new Set<TodayRelaxation>();
    if (isRecent(recipe.id, ctx.history, today)) broken.add("recent");
    if (q.maxMinutes !== undefined && recipe.minutes > q.maxMinutes) broken.add("time");
    if (q.occasion !== undefined && !recipe.occasions.includes(q.occasion)) broken.add("occasion");
    await savePick(tx, household, now, today, {
      questions: q, recipeId, servings, seen: row.seen_recipe_ids, shopping, warnings: [...shopping.warnings],
      relaxed: RELAX_ORDER.filter((r) => broken.has(r)),
    });
    return finish(tx, household);
  }

  const input = { ...ctx, ...q, today, rng: deps.rng };
  let s = suggestDish({ ...input, exclude: row.seen_recipe_ids });
  if (!s) throw new TodayError("no_recipes");
  let seen = [...row.seen_recipe_ids, s.recipeId];
  if (s.warnings.includes("repeats_allowed")) {
    // New cycle: only the dish on screen is skipped, unless it is the only one left.
    const fresh = suggestDish({ ...input, exclude: [row.recipe_id] });
    if (fresh && fresh.recipeId !== row.recipe_id) {
      s = { ...fresh, warnings: ["repeats_allowed", ...fresh.warnings.filter((w) => w !== "repeats_allowed")] };
    }
    seen = row.recipe_id === s.recipeId ? [s.recipeId] : [row.recipe_id, s.recipeId];
  }
  await savePick(tx, household, now, today, {
    questions: q, recipeId: s.recipeId, servings: s.servings, seen, shopping: s.shopping, warnings: s.warnings,
    relaxed: s.relaxed,
  });
  return finish(tx, household);
}

/** The household's dish of the day, whatever its date. */
export async function todayGet(tx: Tx): Promise<DayPickDto> {
  const pick = await readPick(tx, await householdId(tx));
  if (!pick) throw new TodayError("not_found");
  return pick;
}
