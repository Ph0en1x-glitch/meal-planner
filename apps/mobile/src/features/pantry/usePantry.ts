import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";

import type { ProductHit } from "../../data/api/catalog";
import { getPantry, removePantry, setPantryQuantity, type PantryItem } from "../../data/api/pantry";
import { flush, isOnline, pendingOps, subscribeOnline } from "../../data/offlineQueue";
import { queryKeys } from "../../data/queryClient";
import type { Unit } from "../../data/types";

/** Stepper step per base unit. */
export const STEP: Record<Unit, number> = { g: 100, ml: 100, pcs: 1 };
/** What "add" puts in (or adds to an existing row). */
export const ADD_AMOUNT: Record<Unit, number> = { g: 500, ml: 1000, pcs: 1 };

/** Queued (not yet sent) pantry edits laid over the server's rows, in queue order. */
function withPendingEdits(items: PantryItem[]): PantryItem[] {
  let out = items;
  for (const op of pendingOps()) {
    if (op.kind === "removePantry") out = out.filter((i) => i.productId !== op.productId);
    else if (op.kind === "setPantryQuantity") {
      out = out.some((i) => i.productId === op.productId)
        ? out.map((i) => (i.productId === op.productId ? { ...i, quantity: op.quantity } : i))
        : out; // a new product's name is unknown here; it shows after the flush
    }
  }
  return out;
}

/**
 * The household's pantry with optimistic edits (queued while offline). A refused edit, and every
 * reconnect after its flush, refetches so the server's state wins; a refused edit also sets
 * `writeError` (cleared by `dismissWriteError` or the next edit).
 */
export function usePantry() {
  const client = useQueryClient();
  const key = queryKeys.pantry();
  const [writeError, setWriteError] = useState(false);
  const query = useQuery({ queryKey: key, queryFn: async () => withPendingEdits(await getPantry()) });

  useEffect(
    () =>
      subscribeOnline(() => {
        if (isOnline()) void flush().then(() => client.invalidateQueries({ queryKey: queryKeys.pantry() }));
      }),
    [client],
  );

  const write = useCallback(
    async (update: (items: PantryItem[]) => PantryItem[], send: () => Promise<unknown>) => {
      const k = queryKeys.pantry();
      setWriteError(false);
      await client.cancelQueries({ queryKey: k });
      client.setQueryData<PantryItem[]>(k, (items) => update(items ?? []));
      try {
        await send();
      } catch {
        setWriteError(true);
        void client.invalidateQueries({ queryKey: k });
      }
    },
    [client],
  );
  const dismissWriteError = useCallback(() => setWriteError(false), []);

  const setQuantity = useCallback(
    (productId: string, quantity: number) =>
      write(
        (items) => items.map((i) => (i.productId === productId ? { ...i, quantity } : i)),
        () => setPantryQuantity(productId, quantity),
      ),
    [write],
  );

  const remove = useCallback(
    (productId: string) =>
      write(
        (items) => items.filter((i) => i.productId !== productId),
        () => removePantry(productId),
      ),
    [write],
  );

  /** Add a product; one already in the pantry gets ADD_AMOUNT more (the server path is insert → 23505 → update). */
  const add = useCallback(
    (p: ProductHit) => {
      const current = client.getQueryData<PantryItem[]>(queryKeys.pantry())?.find((i) => i.productId === p.id);
      const quantity = (current?.quantity ?? 0) + ADD_AMOUNT[p.unit];
      return write(
        (items) =>
          current
            ? items.map((i) => (i.productId === p.id ? { ...i, quantity } : i))
            : [
                ...items,
                {
                  productId: p.id,
                  quantity,
                  // Only the current language's name is known until the refetch below.
                  product: { name: { ru: p.name, cs: p.name, en: p.name }, unit: p.unit, department: p.department },
                },
              ],
        async () => {
          const r = await setPantryQuantity(p.id, quantity);
          if (!r.queued) void client.invalidateQueries({ queryKey: queryKeys.pantry() });
        },
      );
    },
    [client, write],
  );

  return { ...query, setQuantity, remove, add, writeError, dismissWriteError };
}
