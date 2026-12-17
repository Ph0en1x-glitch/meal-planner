import type { RealtimePostgresChangesPayload } from "@supabase/supabase-js";

import { supabase } from "../../lib/supabase";
import { ApiError, fromFunctionsError, fromPostgrest } from "../errors";
import { assertOnline, enqueue, type WriteResult } from "../offlineQueue";
import type { ChosenPack, Occasion } from "../types";
import type { ChannelStatus, ShoppingItem } from "./shopping";

/**
 * "What to cook today": one dish of the day per household, picked and kept on the server (the
 * `plan` function's today_* actions, tables day_picks and day_pick_items). It never touches the
 * week's plan or list.
 */
export type TodayMeal = "breakfast" | "lunch" | "dinner";
export const TODAY_MEALS: readonly TodayMeal[] = ["breakfast", "lunch", "dinner"];
/** "Up to 20 min", "up to 40 min"; null = no limit. */
export type TodayMinutes = 20 | 40;
export const TODAY_MINUTES: readonly TodayMinutes[] = [20, 40];
/** What the server had to relax to find a dish, in this order. */
export type TodayRelaxed = "time" | "occasion" | "recent";

export interface DayPickItem {
  productId: string;
  department: string;
  needed: number;
  packs: ChosenPack[];
  costCzk: number;
  checked: boolean;
  checkedBy: string | null;
}

export interface DayPickDto {
  /** Prague date the dish was picked on (YYYY-MM-DD). */
  pickedOn: string;
  createdAt: string;
  meal: TodayMeal;
  maxMinutes: number | null;
  occasion: Occasion | null;
  recipeId: string;
  servings: number;
  /** Recipes already shown in this pick, the current one included. */
  seen: string[];
  shopping: { items: DayPickItem[]; totalCzk: number };
  warnings: string[];
  relaxed: TodayRelaxed[];
}

export type TodayAnswers = { meal: TodayMeal; maxMinutes?: TodayMinutes | null; occasion?: Occasion | null };

type TodayBody =
  | { action: "today_pick"; meal: TodayMeal; maxMinutes?: number; occasion?: Occasion }
  | { action: "today_reroll"; recipeId?: string }
  | { action: "today_get" };

/** POST /functions/v1/plan with a today_* action. Throws ApiError("offline") without a request when offline. */
async function callToday(body: TodayBody): Promise<DayPickDto> {
  assertOnline();
  const { data, error } = await supabase.functions.invoke<{ pick: DayPickDto }>("plan", { body });
  if (error) throw await fromFunctionsError(error as Parameters<typeof fromFunctionsError>[0]);
  if (!data?.pick) throw new ApiError("internal", 200, `${body.action}: response without a pick`);
  return data.pick;
}

/** Pick the dish of the day (replaces the household's current one; ticks on kept products survive). */
export function todayPick({ meal, maxMinutes, occasion }: TodayAnswers): Promise<DayPickDto> {
  return callToday({
    action: "today_pick",
    meal,
    ...(maxMinutes ? { maxMinutes } : {}),
    ...(occasion ? { occasion } : {}),
  });
}

/**
 * Another dish for the same answers, not one already shown while others fit (then they repeat with
 * the warning `repeats_allowed`). With `recipeId` (an undo) that dish comes back; it must be in `seen`
 * and still fit, else ApiError("not_eligible"). No pick: ApiError("not_found").
 */
export function todayReroll(recipeId?: string): Promise<DayPickDto> {
  return callToday(recipeId ? { action: "today_reroll", recipeId } : { action: "today_reroll" });
}

/** The household's dish of the day; null when there is none (404 not_found). */
export async function todayGet(): Promise<DayPickDto | null> {
  try {
    return await callToday({ action: "today_get" });
  } catch (err) {
    if (err instanceof ApiError && err.code === "not_found") return null;
    throw err;
  }
}

// --- the list ----------------------------------------------------------------------------------

/** day_pick_items as the client sees it (keyed by pick_household_id + product_id). */
export interface DayPickItemRow {
  pick_household_id?: string;
  product_id: string;
  department: string;
  needed: number;
  packs: ChosenPack[];
  cost_czk: number;
  checked: boolean;
  checked_by: string | null;
}

/** The today list is drawn with the week list's rows and helpers; its items carry this stand-in plan id. */
export const TODAY_LIST_ID = "today";

/** The dish of the day's shopping list (what is not at home), with product names, as list rows. */
export async function getTodayItems(): Promise<ShoppingItem[]> {
  const { data, error, status } = await supabase
    .from("day_pick_items")
    .select("product_id, department, needed, packs, cost_czk, checked, checked_by, products(name, unit)")
    .order("department")
    .order("product_id");
  if (error) throw fromPostgrest(error, status);
  return ((data ?? []) as unknown as (DayPickItemRow & { products: ShoppingItem["product"] })[]).map(
    ({ products, pick_household_id: _h, ...r }) => ({
      id: 0, plan_id: TODAY_LIST_ID, ...r, needed: Number(r.needed), cost_czk: Number(r.cost_czk), product: products,
    }),
  );
}

/**
 * Tick or untick a product of the today list. Queued offline like the week list (last write wins);
 * the server sets checked_by. Online it settles with the server's answer (not_found if the product
 * left the list meanwhile).
 */
export function setTodayChecked(productId: string, checked: boolean): Promise<WriteResult> {
  return enqueue({ kind: "setTodayChecked", productId, checked });
}

/**
 * A Realtime change of the household's pick:
 * - UPDATE: one item changed (a tick); merge it by product_id.
 * - RESYNC: the pick changed (a partner picked or rerolled) or items were (re)inserted; refetch both.
 */
export type TodayChange = { type: "UPDATE"; row: DayPickItemRow } | { type: "RESYNC" };

const RESYNC_DEBOUNCE_MS = 300;
let seq = 0;

/**
 * Subscribe to the household's dish of the day. No row filter: RLS (my_household_id) already limits
 * what Realtime delivers to this household's pick and items, and the app does not know its household
 * id offline. Deletes are not listened to: every rewrite also inserts or changes the pick row.
 * Every call gets its own channel; returns the unsubscribe.
 */
export function subscribeToday(
  onChange: (change: TodayChange) => void,
  onStatus?: (status: ChannelStatus, error?: Error) => void,
): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const resync = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      onChange({ type: "RESYNC" });
    }, RESYNC_DEBOUNCE_MS);
  };
  const channel = supabase
    .channel(`today:${++seq}`)
    .on(
      "postgres_changes",
      { event: "UPDATE", schema: "public", table: "day_pick_items" },
      (p: RealtimePostgresChangesPayload<DayPickItemRow>) => {
        if (p.eventType === "UPDATE") onChange({ type: "UPDATE", row: p.new });
      },
    )
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "day_pick_items" }, resync)
    .on("postgres_changes", { event: "*", schema: "public", table: "day_picks" }, resync)
    .subscribe((status: string, err?: Error) => onStatus?.(status as ChannelStatus, err));
  return () => {
    if (timer) clearTimeout(timer);
    void supabase.removeChannel(channel);
  };
}
