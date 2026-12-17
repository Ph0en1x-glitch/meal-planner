import { supabase } from "../lib/supabase";
import { ApiError, fromPostgrest } from "./errors";

/**
 * Writes that are queued while offline and replayed in order (last write wins).
 * Shopping items are keyed by (planId, productId), not by id: `replace` re-inserts a plan's items
 * with new ids, and a queued tick must still land (docs/backend.md, "Realtime caveats").
 */
export type QueuedOp =
  | { kind: "setChecked"; planId: string; productId: string; checked: boolean }
  /** A tick on the household's dish-of-the-day list (day_pick_items, one pick per household). */
  | { kind: "setTodayChecked"; householdId: string; productId: string; checked: boolean }
  | { kind: "setPantryQuantity"; productId: string; quantity: number }
  | { kind: "removePantry"; productId: string };

export function isQueuedOp(v: unknown): v is QueuedOp {
  if (typeof v !== "object" || v === null) return false;
  const o = v as Record<string, unknown>;
  switch (o.kind) {
    case "setChecked":
      return typeof o.planId === "string" && typeof o.productId === "string" && typeof o.checked === "boolean";
    case "setTodayChecked":
      return typeof o.householdId === "string" && typeof o.productId === "string" && typeof o.checked === "boolean";
    case "setPantryQuantity":
      return typeof o.productId === "string" && typeof o.quantity === "number";
    case "removePantry":
      return typeof o.productId === "string";
    default:
      return false;
  }
}

type Res = { data?: unknown; error: { code?: string; message?: string } | null; status?: number };

function check({ error, status }: Res): void {
  if (error) throw fromPostgrest(error, status);
}

/** An UPDATE that RLS denies (or whose row is gone) succeeds with 0 rows: report it as not_found. */
function checkUpdated(res: Res): void {
  check(res);
  if (!Array.isArray(res.data) || res.data.length === 0) throw new ApiError("not_found", 404, "update matched no row");
}

/** Perform one write against Supabase; throws ApiError on failure. */
export async function executeOp(op: QueuedOp): Promise<void> {
  switch (op.kind) {
    case "setChecked":
      // checked_by is set by a trigger; clients may only write `checked`.
      checkUpdated(
        await supabase
          .from("shopping_list_items")
          .update({ checked: op.checked })
          .eq("plan_id", op.planId)
          .eq("product_id", op.productId)
          .select("id"),
      );
      return;
    case "setTodayChecked":
      // Keyed by (pick_household_id, product_id): a product kept across a reroll keeps its row.
      checkUpdated(
        await supabase
          .from("day_pick_items")
          .update({ checked: op.checked })
          .eq("pick_household_id", op.householdId)
          .eq("product_id", op.productId)
          .select("product_id"),
      );
      return;
    case "setPantryQuantity": {
      // No upsert: product_id has no UPDATE grant. Insert, and on a unique violation update the quantity.
      const ins: Res = await supabase.from("pantry_items").insert({ product_id: op.productId, quantity: op.quantity });
      if (ins.error?.code === "23505") {
        checkUpdated(
          await supabase.from("pantry_items").update({ quantity: op.quantity }).eq("product_id", op.productId).select("product_id"),
        );
        return;
      }
      check(ins);
      return;
    }
    case "removePantry":
      // Deleting a row that is already gone is fine (idempotent).
      check(await supabase.from("pantry_items").delete().eq("product_id", op.productId));
      return;
  }
}
