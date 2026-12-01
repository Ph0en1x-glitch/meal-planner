import type { RealtimePostgresChangesPayload } from "@supabase/supabase-js";

import { supabase } from "../../lib/supabase";
import { fromPostgrest } from "../errors";
import { enqueue, flush } from "../offlineQueue";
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

/** Tick or untick an item. Queued offline, replayed in order; the server sets checked_by. */
export async function setChecked(itemId: number, checked: boolean): Promise<void> {
  await enqueue({ kind: "setChecked", itemId, checked });
  await flush();
}

/**
 * A Realtime change of the plan's items. DELETE events carry only `id` (and cannot be filtered by
 * plan_id), so map ids to (plan_id, product_id) locally; `replace` deletes and re-inserts every item
 * (new ids), so on a burst refetch the plan. See docs/backend.md "Realtime caveats".
 */
export type ShoppingChange =
  | { type: "INSERT" | "UPDATE"; row: ShoppingItemRow }
  | { type: "DELETE"; id: number };

/** Subscribe to the plan's shopping items. Returns the unsubscribe. */
export function subscribeShopping(planId: string, onChange: (change: ShoppingChange) => void): () => void {
  const channel = supabase
    .channel(`shopping:${planId}`)
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "shopping_list_items", filter: `plan_id=eq.${planId}` },
      (p: RealtimePostgresChangesPayload<ShoppingItemRow>) => {
        if (p.eventType === "INSERT" || p.eventType === "UPDATE") onChange({ type: p.eventType, row: p.new });
      },
    )
    .on(
      "postgres_changes",
      { event: "DELETE", schema: "public", table: "shopping_list_items" },
      (p: RealtimePostgresChangesPayload<ShoppingItemRow>) => {
        const id = (p.old as Partial<ShoppingItemRow>).id;
        if (typeof id === "number") onChange({ type: "DELETE", id });
      },
    )
    .subscribe();
  return () => {
    void supabase.removeChannel(channel);
  };
}
