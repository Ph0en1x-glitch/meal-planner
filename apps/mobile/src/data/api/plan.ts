import { supabase } from "../../lib/supabase";
import { ApiError, fromFunctionsError } from "../errors";
import { assertOnline } from "../offlineQueue";
import type { MealType, PlanDto, PlanOccasion } from "../types";

type PlanBody =
  | { action: "generate"; occasions?: PlanOccasion[] }
  | { action: "replace"; planId: string; day: number; meal: MealType; recipeId?: string }
  | { action: "get"; date?: string; planId?: string };

/** POST /functions/v1/plan. Throws ApiError("offline") without a request when offline. */
async function callPlan(body: PlanBody): Promise<PlanDto> {
  assertOnline();
  const { data, error } = await supabase.functions.invoke<{ plan: PlanDto }>("plan", { body });
  if (error) throw await fromFunctionsError(error as Parameters<typeof fromFunctionsError>[0]);
  if (!data?.plan) throw new ApiError("internal", 200, "plan: response without a plan");
  return data.plan;
}

export function generatePlan(occasions?: PlanOccasion[]): Promise<PlanDto> {
  return callPlan(occasions && occasions.length > 0 ? { action: "generate", occasions } : { action: "generate" });
}

/** The plan to show (today, a date, or by id); null when there is none (404 not_found). */
export async function getPlan(args: { date?: string; planId?: string } = {}): Promise<PlanDto | null> {
  try {
    return await callPlan({ action: "get", ...args });
  } catch (err) {
    if (err instanceof ApiError && err.code === "not_found") return null;
    throw err;
  }
}

/**
 * Replace one cook/quick slot (its leftovers follow). With `recipeId` the slot gets exactly that
 * recipe (the undo of a swipe), or 400 `not_eligible` when it no longer fits the slot.
 * Errors: not_replaceable, not_eligible, plan_outdated (offer to regenerate), plan_not_found.
 */
export function replaceSlot(planId: string, day: number, meal: MealType, recipeId?: string): Promise<PlanDto> {
  return callPlan(recipeId ? { action: "replace", planId, day, meal, recipeId } : { action: "replace", planId, day, meal });
}
