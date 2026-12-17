import {
  buildShoppingList, eligibleRecipes, generateWeek, householdServings, MEAL_ORDER, OCCASIONS, replaceWeekSlot,
  scaleIngredients, type MealType, type Occasion, type Recipe, type TodayMeal, type WeekInput, type WeekOccasion,
  type WeekPlan, type WeekSlot,
} from "@meal-planner/core";
import type { Sql } from "postgres";
import { loadCatalog, type Tx } from "./catalog";
import { plusDays, pragueToday } from "./dates";
import { loadPlanningContext } from "./household";
import { findPlanId, loadPlan, readPlanDto, saveReplacement, savePlan, type PlanDto } from "./plans";
import { TodayError, todayGet, todayPick, todayReroll, type TodayQuestions } from "./today";

export interface HandlerDeps { sql: Sql; now: () => Date; rng: () => number }

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const OCCASION_SET = new Set<string>(OCCASIONS);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

class HttpError extends Error {
  constructor(readonly status: number, readonly code: string, message?: string) {
    super(message ?? code);
  }
}
const badRequest = (message: string) => new HttpError(400, "bad_request", message);

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
}

interface Claims { sub: string; is_anonymous: boolean }

/**
 * Reads the JWT payload WITHOUT verifying the signature: the Supabase gateway already rejects
 * unsigned or invalid tokens (`verify_jwt = true`), so here we only need the caller's claims.
 */
function readClaims(req: Request): Claims | null {
  const m = /^Bearer (\S+)$/.exec(req.headers.get("authorization") ?? "");
  const payload = m?.[1]!.split(".")[1];
  if (!payload) return null;
  try {
    const b64 = payload.replace(/-/g, "+").replace(/_/g, "/");
    const bin = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
    const claims: unknown = JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))));
    if (typeof claims !== "object" || claims === null) return null;
    const { sub, is_anonymous } = claims as Record<string, unknown>;
    if (typeof sub !== "string" || !UUID.test(sub)) return null;
    return { sub, is_anonymous: is_anonymous === true };
  } catch {
    return null;
  }
}

const MEALS: readonly MealType[] = MEAL_ORDER;
const MEAL_MESSAGE = "must be breakfast, lunch, snack or dinner";
const isDay = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 6;
const isMeal = (v: unknown): v is MealType => typeof v === "string" && (MEALS as readonly string[]).includes(v);

const TODAY_MEALS: readonly TodayMeal[] = ["breakfast", "lunch", "dinner"];
const TODAY_MINUTES = [20, 40];
/** Recipe ids are short slugs; this only bounds what is passed on to the database. */
const isRecipeId = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 200;

type Body =
  | { action: "generate"; occasions: WeekOccasion[] }
  | { action: "replace"; planId: string; day: number; meal: MealType; recipeId?: string }
  | { action: "get"; planId?: string; date?: string }
  | { action: "today_pick"; questions: TodayQuestions }
  | { action: "today_reroll"; recipeId?: string }
  | { action: "today_get" };

/** A real calendar date as YYYY-MM-DD. */
function isIsoDate(v: unknown): v is string {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

/** Shape checks that need no data; profile/plan-dependent checks happen in the transaction. Messages never echo input. */
function parseBody(text: string): Body {
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw badRequest("Body must be JSON");
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) throw badRequest("Body must be a JSON object");
  const b = body as Record<string, unknown>;
  if (b.action === "generate") {
    const raw = b.occasions ?? [];
    if (!Array.isArray(raw)) throw badRequest("occasions must be an array");
    const seen = new Set<string>();
    const occasions = raw.map((o: unknown, i): WeekOccasion => {
      if (typeof o !== "object" || o === null || Array.isArray(o)) throw badRequest(`occasions[${i}] must be an object`);
      const { day, meal, occasion } = o as Record<string, unknown>;
      if (!isDay(day)) throw badRequest(`occasions[${i}].day must be an integer 0..6`);
      if (!isMeal(meal)) throw badRequest(`occasions[${i}].meal ${MEAL_MESSAGE}`);
      if (typeof occasion !== "string" || !OCCASION_SET.has(occasion)) {
        throw badRequest(`occasions[${i}].occasion is not a known occasion`);
      }
      const key = `${day}|${meal}`;
      if (seen.has(key)) throw badRequest(`occasions[${i}] is a duplicate slot`);
      seen.add(key);
      return { day, meal, occasion: occasion as Occasion };
    });
    return { action: "generate", occasions };
  }
  if (b.action === "replace") {
    if (typeof b.planId !== "string" || !UUID.test(b.planId)) throw badRequest("planId must be a UUID");
    if (!isDay(b.day)) throw badRequest("day must be an integer 0..6");
    if (!isMeal(b.meal)) throw badRequest(`meal ${MEAL_MESSAGE}`);
    if (b.recipeId !== undefined && !isRecipeId(b.recipeId)) throw badRequest("recipeId must be a recipe id");
    return {
      action: "replace", planId: b.planId, day: b.day, meal: b.meal,
      ...(b.recipeId !== undefined ? { recipeId: b.recipeId } : {}),
    };
  }
  if (b.action === "get") {
    if (b.planId !== undefined && b.date !== undefined) throw badRequest("give planId or date, not both");
    if (b.planId !== undefined) {
      if (typeof b.planId !== "string" || !UUID.test(b.planId)) throw badRequest("planId must be a UUID");
      return { action: "get", planId: b.planId };
    }
    if (b.date !== undefined) {
      if (!isIsoDate(b.date)) throw badRequest("date must be YYYY-MM-DD");
      return { action: "get", date: b.date };
    }
    return { action: "get" };
  }
  if (b.action === "today_pick") {
    const { meal, maxMinutes, occasion } = b;
    if (typeof meal !== "string" || !(TODAY_MEALS as readonly string[]).includes(meal)) {
      throw badRequest("meal must be breakfast, lunch or dinner");
    }
    // null means "not set", like an absent field.
    if (maxMinutes != null && !TODAY_MINUTES.includes(maxMinutes as number)) throw badRequest("maxMinutes must be 20 or 40");
    if (occasion != null) {
      if (typeof occasion !== "string" || !OCCASION_SET.has(occasion)) throw badRequest("occasion is not a known occasion");
      // As in a week: breakfast takes only breakfast_in_bed, and breakfast_in_bed only breakfast.
      if ((occasion === "breakfast_in_bed") !== (meal === "breakfast")) throw badRequest("occasion is not allowed on this meal");
    }
    return {
      action: "today_pick",
      questions: {
        meal: meal as TodayMeal,
        ...(maxMinutes != null ? { maxMinutes: maxMinutes as number } : {}),
        ...(occasion != null ? { occasion: occasion as Occasion } : {}),
      },
    };
  }
  if (b.action === "today_reroll") {
    if (b.recipeId === undefined) return { action: "today_reroll" };
    if (!isRecipeId(b.recipeId)) throw badRequest("recipeId must be a recipe id");
    return { action: "today_reroll", recipeId: b.recipeId };
  }
  if (b.action === "today_get") return { action: "today_get" };
  throw badRequest('action must be "generate", "replace", "get", "today_pick", "today_reroll" or "today_get"');
}

/** The Global Constraints occasion rules that depend on the household's meals (core would only throw). */
function checkOccasions(occasions: WeekOccasion[], mealTypes: MealType[]): void {
  occasions.forEach(({ meal, occasion }, i) => {
    if (!mealTypes.includes(meal)) throw badRequest(`occasions[${i}].meal is not a selected meal`);
    if (meal === "snack") throw badRequest(`occasions[${i}] is not allowed on a snack`);
    if ((occasion === "breakfast_in_bed") !== (meal === "breakfast")) {
      throw badRequest(`occasions[${i}].occasion is not allowed on this meal`);
    }
  });
}

/**
 * Loads what core needs for a week starting on `startsOn`. Core's `today` is that start, so the 21-day
 * recency window is measured from the plan's first day.
 */
async function weekInput(tx: Tx, deps: HandlerDeps, startsOn: string, occasions: WeekOccasion[]) {
  const [catalog, ctx] = await Promise.all([
    loadCatalog(tx),
    loadPlanningContext(tx, startsOn).catch((e: unknown) => {
      throw e instanceof Error && e.message === "no_household" ? new HttpError(409, "no_household") : e;
    }),
  ]);
  const input: WeekInput = {
    catalog, profile: ctx.profile, pantry: ctx.pantry, history: ctx.history, today: startsOn, occasions, rng: deps.rng,
  };
  return { input, householdId: ctx.householdId };
}

async function generate(tx: Tx, deps: HandlerDeps, occasions: WeekOccasion[]): Promise<PlanDto> {
  // The week starts the day after today (Prague).
  const createdOn = pragueToday(deps.now());
  const startsOn = plusDays(createdOn, 1);
  const { input, householdId } = await weekInput(tx, deps, startsOn, occasions);
  const mealTypes = input.profile.mealTypes ?? ["dinner"];
  checkOccasions(occasions, mealTypes);
  const week = generateWeek(input);
  const meta = { createdOn, startsOn, mealTypes, weeklyBudgetCzk: input.profile.weeklyBudgetCzk };
  return readPlanDto(tx, await savePlan(tx, householdId, meta, week));
}

/**
 * The plan with `recipe` in the cook or quick slot `target`: the slot's servings stay, its leftovers follow, and the
 * shopping list is rebuilt from every cook and quick slot the way core's replace does.
 */
function withRecipe(input: WeekInput, plan: WeekPlan, target: WeekSlot, recipe: Recipe): WeekPlan {
  const { products } = input.catalog;
  const byId = new Map(input.catalog.recipes.map((r) => [r.id, r]));
  const slots = plan.slots.map((s): WeekSlot => {
    if (s.position === target.position) {
      return { ...s, recipeId: recipe.id, ingredients: scaleIngredients(recipe, s.servings as number, products) };
    }
    if (s.kind === "leftover" && s.cookPosition === target.position) return { ...s, recipeId: recipe.id };
    return s;
  });
  const ingredients = slots.flatMap((s) => {
    if (s.kind !== "cook" && s.kind !== "quick") return [];
    const r = s.recipeId === undefined ? undefined : byId.get(s.recipeId);
    if (!r) throw new HttpError(409, "plan_outdated");
    return scaleIngredients(r, s.servings as number, products);
  });
  const shopping = buildShoppingList(ingredients, input.pantry, products);
  const overBudgetCzk = Math.round(Math.max(0, shopping.totalCzk - input.profile.weeklyBudgetCzk) * 100) / 100;
  const warnings = [...new Set([...plan.warnings.filter((w) => w !== "missing_price"), ...shopping.warnings])];
  return { ...plan, slots, shopping, overBudgetCzk, warnings };
}

async function replace(
  tx: Tx, deps: HandlerDeps, planId: string, at: { day: number; meal: MealType }, recipeId?: string,
): Promise<PlanDto> {
  const stored = await loadPlan(tx, planId);
  if (!stored) throw new HttpError(404, "plan_not_found");
  if (!stored.meals.includes(at.meal)) throw badRequest("meal is not in the plan");
  const target = stored.plan.slots.find((s) => s.day === at.day && s.meal === at.meal);
  if (!target || (target.kind !== "cook" && target.kind !== "quick")) throw new HttpError(400, "not_replaceable");
  const occasions = stored.plan.slots.flatMap((s) => (s.occasion ? [{ day: s.day, meal: s.meal, occasion: s.occasion }] : []));
  const { input } = await weekInput(tx, deps, stored.startsOn, occasions);
  // Cooks stored before 0007 have no servings; they were planned for the household.
  const servings = householdServings(input.profile);
  const plan = {
    ...stored.plan,
    slots: stored.plan.slots.map((s) =>
      (s.kind === "cook" || s.kind === "quick") && s.servings === undefined ? { ...s, servings } : s),
  };
  if (recipeId !== undefined) {
    // An explicit recipe (undo of a swipe): it must fit the slot's meal and the household's allergies and kid mode.
    const recipe = eligibleRecipes(input.catalog, input.profile, { meal: at.meal, quick: target.kind === "quick" })
      .find((r) => r.id === recipeId);
    if (!recipe) throw new HttpError(400, "not_eligible");
    if (recipe.id === target.recipeId) return readPlanDto(tx, planId);
    const current = plan.slots.find((s) => s.position === target.position)!;
    await saveReplacement(tx, { ...stored, plan }, at, withRecipe(input, plan, current, recipe));
    return readPlanDto(tx, planId);
  }
  let next;
  try {
    next = replaceWeekSlot(input, plan, at, stored.rejected.get(target.position) ?? []);
  } catch (e) {
    if (e instanceof Error && e.message === "not_replaceable") throw new HttpError(400, "not_replaceable");
    // The plan uses a recipe the planning catalog no longer has (retired): the app should offer to regenerate.
    if (e instanceof Error && e.message === "recipe_not_in_catalog") throw new HttpError(409, "plan_outdated");
    throw e;
  }
  await saveReplacement(tx, { ...stored, plan }, at, next);
  return readPlanDto(tx, planId);
}

/**
 * Reads one of the caller's household's plans: by `planId`, the plan covering `date`, or (neither) the plan
 * covering today in Prague, else the latest. 404 not_found when there is none.
 */
async function get(tx: Tx, deps: HandlerDeps, q: { planId?: string; date?: string }): Promise<PlanDto> {
  const [h] = await tx<{ id: string | null }[]>`select public.my_household_id() as id`;
  if (!h?.id) throw new HttpError(409, "no_household");
  const id = await findPlanId(tx, h.id,
    q.planId !== undefined ? { planId: q.planId } : q.date !== undefined ? { date: q.date } : { today: pragueToday(deps.now()) });
  if (!id) throw new HttpError(404, "not_found");
  return readPlanDto(tx, id);
}

export async function handleRequest(req: Request, deps: HandlerDeps): Promise<Response> {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" });
  const claims = readClaims(req);
  if (!claims) return json(401, { error: "unauthorized" });

  try {
    const body = parseBody(await req.text());
    const jwtClaims = JSON.stringify({ sub: claims.sub, role: "authenticated", is_anonymous: claims.is_anonymous });
    const result = await deps.sql.begin(async (tx) => {
      await tx`select set_config('request.jwt.claims', ${jwtClaims}, true)`;
      await tx`set local role authenticated`;
      switch (body.action) {
        case "generate": return { plan: await generate(tx, deps, body.occasions) };
        case "replace":
          return { plan: await replace(tx, deps, body.planId, { day: body.day, meal: body.meal }, body.recipeId) };
        case "get": return { plan: await get(tx, deps, body) };
        case "today_pick": return { pick: await todayPick(tx, deps, body.questions) };
        case "today_reroll": return { pick: await todayReroll(tx, deps, body.recipeId) };
        case "today_get": return { pick: await todayGet(tx) };
      }
    });
    return json(200, result);
  } catch (e) {
    if (e instanceof TodayError) {
      const status = { no_household: 409, not_found: 404, not_eligible: 400, no_recipes: 409 }[e.code];
      return json(status, { error: e.code });
    }
    if (e instanceof HttpError) return json(e.status, e.code === "bad_request" ? { error: e.code, message: e.message } : { error: e.code });
    console.error("plan request failed", e);
    return json(500, { error: "internal" });
  }
}
