import { supabase } from "../lib/supabase";
import { fromPostgrest } from "./errors";

/** Writes that are queued while offline and replayed in order (last write wins). */
export type QueuedOp =
  | { kind: "setChecked"; itemId: number; checked: boolean }
  | { kind: "setPantryQuantity"; productId: string; quantity: number }
  | { kind: "removePantry"; productId: string };

type Res = { error: { code?: string; message?: string } | null; status?: number };

function check({ error, status }: Res): void {
  if (error) throw fromPostgrest(error, status);
}

/** Perform one write against Supabase; throws ApiError on failure. */
export async function executeOp(op: QueuedOp): Promise<void> {
  switch (op.kind) {
    case "setChecked":
      // checked_by is set by a trigger; clients may only write `checked`.
      check(await supabase.from("shopping_list_items").update({ checked: op.checked }).eq("id", op.itemId));
      return;
    case "setPantryQuantity": {
      // No upsert: product_id has no UPDATE grant. Insert, and on a unique violation update the quantity.
      const ins: Res = await supabase.from("pantry_items").insert({ product_id: op.productId, quantity: op.quantity });
      if (ins.error?.code === "23505") {
        check(await supabase.from("pantry_items").update({ quantity: op.quantity }).eq("product_id", op.productId));
        return;
      }
      check(ins);
      return;
    }
    case "removePantry":
      check(await supabase.from("pantry_items").delete().eq("product_id", op.productId));
      return;
  }
}
