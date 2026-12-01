import { supabase } from "../../lib/supabase";
import { fromPostgrest } from "../errors";
import { enqueue, flush } from "../offlineQueue";
import type { Localized, Unit } from "../types";

export interface PantryItem {
  productId: string;
  quantity: number;
  product: { name: Localized; unit: Unit; department: string } | null;
}

type PantryRow = {
  product_id: string;
  quantity: number;
  products: { name: Localized; unit: Unit; department: string } | null;
};

export async function getPantry(): Promise<PantryItem[]> {
  const { data, error, status } = await supabase
    .from("pantry_items")
    .select("product_id, quantity, products(name, unit, department)");
  if (error) throw fromPostgrest(error, status);
  return ((data ?? []) as unknown as PantryRow[]).map((r) => ({
    productId: r.product_id,
    quantity: Number(r.quantity),
    product: r.products,
  }));
}

/** Set a pantry quantity (base unit). Queued offline; online it is sent now (insert, then update on 23505). */
export async function setPantryQuantity(productId: string, quantity: number): Promise<void> {
  await enqueue({ kind: "setPantryQuantity", productId, quantity });
  await flush();
}

/** Remove a product from the pantry. Queued offline like the other pantry edits. */
export async function removePantry(productId: string): Promise<void> {
  await enqueue({ kind: "removePantry", productId });
  await flush();
}
