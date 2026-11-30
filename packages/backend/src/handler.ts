import { generatePlan, replaceSlot, type Occasion, type PlanInput } from "@meal-planner/core";
import type { Sql } from "postgres";
import { loadCatalog, type Tx } from "./catalog";
import { pragueToday } from "./dates";
import { loadPlanningContext } from "./household";
import { loadPlan, readPlanDto, saveReplacement, savePlan, type PlanDto } from "./plans";

export interface HandlerDeps { sql: Sql; now: () => Date; rng: () => number }

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const OCCASION_LIST = [
  "birthday", "guests", "holiday", "kids_party", "romantic_dinner", "movie_night", "picnic", "breakfast_in_bed",
] as const satisfies readonly Occasion[];
// Compile-time check that the list covers every core Occasion.
const _allOccasions: Exclude<Occasion, (typeof OCCASION_LIST)[number]> extends never ? true : never = true;
void _allOccasions;
const OCCASIONS = new Set<string>(OCCASION_LIST);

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

type Body =
  | { action: "generate"; occasions: { slot: number; occasion: Occasion }[] }
  | { action: "replace"; planId: string; slot: number };

/** Shape checks that need no data; profile/plan-dependent checks happen in the transaction. */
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
    const occasions = b.occasions ?? [];
    if (!Array.isArray(occasions)) throw badRequest("occasions must be an array");
    occasions.forEach((o, i) => {
      if (typeof o !== "object" || o === null || !Number.isInteger(o.slot) || !OCCASIONS.has(o.occasion)) {
        throw badRequest(`occasions[${i}] is invalid`);
      }
    });
    return { action: "generate", occasions: occasions.map((o) => ({ slot: o.slot, occasion: o.occasion })) };
  }
  if (b.action === "replace") {
    if (typeof b.planId !== "string" || !UUID.test(b.planId)) throw badRequest("planId must be a UUID");
    if (!Number.isInteger(b.slot)) throw badRequest("slot must be an integer");
    return { action: "replace", planId: b.planId, slot: b.slot as number };
  }
  throw badRequest('action must be "generate" or "replace"');
}

async function planInput(tx: Tx, deps: HandlerDeps, occasions: PlanInput["occasions"]) {
  const today = pragueToday(deps.now());
  const [catalog, ctx] = await Promise.all([
    loadCatalog(tx),
    loadPlanningContext(tx, today).catch((e: unknown) => {
      throw e instanceof Error && e.message === "no_household" ? new HttpError(409, "no_household") : e;
    }),
  ]);
  const input: PlanInput = {
    catalog, profile: ctx.profile, pantry: ctx.pantry, history: ctx.history, today, occasions, rng: deps.rng,
  };
  return { input, householdId: ctx.householdId };
}

async function generate(tx: Tx, deps: HandlerDeps, occasions: PlanInput["occasions"]): Promise<PlanDto> {
  const { input, householdId } = await planInput(tx, deps, occasions);
  const n = input.profile.cooksPerWeek;
  const seen = new Set<number>();
  occasions.forEach(({ slot }, i) => {
    if (slot < 0 || slot >= n) throw badRequest(`occasions[${i}].slot is out of range (cooks per week: ${n})`);
    if (seen.has(slot)) throw badRequest(`occasions[${i}].slot is a duplicate`);
    seen.add(slot);
  });
  const result = generatePlan(input);
  return readPlanDto(tx, await savePlan(tx, householdId, input.today, input.profile.weeklyBudgetCzk, result));
}

async function replace(tx: Tx, deps: HandlerDeps, planId: string, slot: number): Promise<PlanDto> {
  const stored = await loadPlan(tx, planId);
  if (!stored) throw new HttpError(404, "plan_not_found");
  const slots = stored.plan.slots;
  if (slot < 0 || slot >= slots.length) throw badRequest(`slot is out of range (plan has ${slots.length})`);
  const occasions = slots.flatMap((s, i) => (s.occasion ? [{ slot: i, occasion: s.occasion }] : []));
  const { input } = await planInput(tx, deps, occasions);
  const next = replaceSlot(input, stored.plan, slot, stored.rejected[slot]);
  await saveReplacement(tx, stored, slot, next);
  return readPlanDto(tx, planId);
}

export async function handleRequest(req: Request, deps: HandlerDeps): Promise<Response> {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" });
  const claims = readClaims(req);
  if (!claims) return json(401, { error: "unauthorized" });

  try {
    const body = parseBody(await req.text());
    const jwtClaims = JSON.stringify({ sub: claims.sub, role: "authenticated", is_anonymous: claims.is_anonymous });
    const plan = await deps.sql.begin(async (tx) => {
      await tx`select set_config('request.jwt.claims', ${jwtClaims}, true)`;
      await tx`set local role authenticated`;
      return body.action === "generate"
        ? generate(tx, deps, body.occasions)
        : replace(tx, deps, body.planId, body.slot);
    });
    return json(200, { plan });
  } catch (e) {
    if (e instanceof HttpError) return json(e.status, e.code === "bad_request" ? { error: e.code, message: e.message } : { error: e.code });
    console.error("plan request failed", e);
    return json(500, { error: "internal" });
  }
}
