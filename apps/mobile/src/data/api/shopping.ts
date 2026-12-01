import type { RealtimePostgresChangesPayload } from "@supabase/supabase-js";

import { supabase } from "../../lib/supabase";
import { fromPostgrest } from "../errors";
import { enqueue, type WriteResult } from "../offlineQueue";
import type { ChosenPack, Localized, Unit } from "../types";

export interface ShoppingItemRow {
  id: number;
  plan_id: string;
  product_id: string;
  department: string;
  needed: number;
  packs: ChosenPack[];
  cost_czk: number;
  checked: boolean;
  checked_by: string | null;
}
export interface ShoppingItem extends ShoppingItemRow {
  product: { name: Localized; unit: Unit } | null;
}

export async function getShoppingList(planId: string): Promise<ShoppingItem[]> {
  const { data, error, status } = await supabase
    .from("shopping_list_items")
    .select("id, plan_id, product_id, department, needed, packs, cost_czk, checked, checked_by, products(name, unit)")
    .eq("plan_id", planId)
    .order("department")
    .order("product_id");
  if (error) throw fromPostgrest(error, status);
  return ((data ?? []) as unknown as (ShoppingItemRow & { products: ShoppingItem["product"] })[]).map(
    ({ products, ...r }) => ({ ...r, needed: Number(r.needed), cost_czk: Number(r.cost_czk), product: products }),
  );
}

/**
 * Tick or untick an item, keyed by (plan_id, product_id) so a queued tick survives a replace's
 * re-insert. The server sets checked_by. Offline: `{ queued: true }`; online it settles with the
 * server's answer (ApiError("not_found") if the item no longer exists).
 */
export function setChecked(planId: string, productId: string, checked: boolean): Promise<WriteResult> {
  return enqueue({ kind: "setChecked", planId, productId, checked });
}

/**
 * A Realtime change of the plan's items:
 * - UPDATE: one item changed (a tick); merge it by (plan_id, product_id).
 * - RESYNC: items were (re)inserted, e.g. by `replace`; refetch the plan and its list. A burst of
 *   inserts gives one RESYNC. Deletes are not listened to: Realtime cannot filter them by plan_id
 *   and every delete burst comes with an insert burst.
 */
export type ShoppingChange = { type: "UPDATE"; row: ShoppingItemRow } | { type: "RESYNC" };
/** Realtime channel status: SUBSCRIBED, CHANNEL_ERROR, TIMED_OUT or CLOSED. Resync after a re-SUBSCRIBED. */
export type ChannelStatus = "SUBSCRIBED" | "CHANNEL_ERROR" | "TIMED_OUT" | "CLOSED";

const RESYNC_DEBOUNCE_MS = 300;
let seq = 0;

/** Subscribe to the plan's shopping items. Every call gets its own channel. Returns the unsubscribe. */
export function subscribeShopping(
  planId: string,
  onChange: (change: ShoppingChange) => void,
  onStatus?: (status: ChannelStatus, error?: Error) => void,
): () => void {
  const filter = `plan_id=eq.${planId}`;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const channel = supabase
    .channel(`shopping:${planId}:${++seq}`)
    .on(
      "postgres_changes",
      { event: "UPDATE", schema: "public", table: "shopping_list_items", filter },
      (p: RealtimePostgresChangesPayload<ShoppingItemRow>) => {
        if (p.eventType === "UPDATE") onChange({ type: "UPDATE", row: p.new });
      },
    )
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "shopping_list_items", filter }, () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = undefined;
        onChange({ type: "RESYNC" });
      }, RESYNC_DEBOUNCE_MS);
    })
    .subscribe((status: string, err?: Error) => onStatus?.(status as ChannelStatus, err));
  return () => {
    if (timer) clearTimeout(timer);
    void supabase.removeChannel(channel);
  };
}
