import { type QueryClient, type QueryKey, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";

import { getAuthState } from "../../auth/auth";
import {
  getShoppingList,
  setChecked,
  subscribeShopping,
  type ShoppingItem,
  type ShoppingItemRow,
} from "../../data/api/shopping";
import { flush, isOnline, pendingOps, subscribeOnline } from "../../data/offlineQueue";
import { queryKeys } from "../../data/queryClient";

/** Queued (not yet sent) ticks of this plan, laid over the server's rows so they stay visible. */
function withPendingTicks(planId: string, items: ShoppingItem[]): ShoppingItem[] {
  const pending = new Map<string, boolean>();
  for (const op of pendingOps()) if (op.kind === "setChecked" && op.planId === planId) pending.set(op.productId, op.checked);
  if (pending.size === 0) return items;
  const me = getAuthState();
  const myId = me.status === "signedIn" ? me.userId : null;
  return items.map((i) => {
    const checked = pending.get(i.product_id);
    return checked === undefined || checked === i.checked ? i : { ...i, checked, checked_by: checked ? myId : null };
  });
}

function mergeRow(client: QueryClient, key: QueryKey, row: ShoppingItemRow): boolean {
  let found = false;
  client.setQueryData<ShoppingItem[]>(key, (items) =>
    items?.map((i) => {
      if (i.product_id !== row.product_id) return i;
      found = true;
      return { ...i, ...row, needed: Number(row.needed), cost_czk: Number(row.cost_czk), product: i.product };
    }),
  );
  return found;
}

/**
 * The plan's shopping list, kept live:
 * - a Realtime UPDATE is merged into the cache (no refetch); a RESYNC, or a re-subscription after a
 *   channel error, refetches;
 * - `toggle` ticks optimistically; a refused tick refetches the server state and sets `writeError`
 *   (cleared by `dismissWriteError` or the next tick);
 * - after a reconnect the queued ticks are flushed and the list is refetched, so the server's state
 *   after the flush wins.
 */
export function useShoppingList(planId: string | undefined) {
  const client = useQueryClient();
  const key = queryKeys.shopping(planId ?? "");
  const [writeError, setWriteError] = useState(false);

  const query = useQuery({
    queryKey: key,
    queryFn: async () => withPendingTicks(planId!, await getShoppingList(planId!)),
    enabled: !!planId,
  });

  useEffect(() => {
    if (!planId) return;
    const k = queryKeys.shopping(planId);
    let lostChannel = false;
    return subscribeShopping(
      planId,
      (change) => {
        if (change.type === "UPDATE" && mergeRow(client, k, change.row)) return;
        void client.invalidateQueries({ queryKey: k });
        if (change.type === "RESYNC") void client.invalidateQueries({ queryKey: queryKeys.plan() });
      },
      (status) => {
        if (status === "SUBSCRIBED") {
          if (lostChannel) void client.invalidateQueries({ queryKey: k });
          lostChannel = false;
        } else {
          lostChannel = true;
        }
      },
    );
  }, [client, planId]);

  useEffect(() => {
    if (!planId) return;
    const k = queryKeys.shopping(planId);
    return subscribeOnline(() => {
      if (isOnline()) void flush().then(() => client.invalidateQueries({ queryKey: k }));
    });
  }, [client, planId]);

  const toggle = useCallback(
    async (item: ShoppingItem) => {
      if (!planId) return;
      const k = queryKeys.shopping(planId);
      const checked = !item.checked;
      const me = getAuthState();
      setWriteError(false);
      await client.cancelQueries({ queryKey: k });
      client.setQueryData<ShoppingItem[]>(k, (items) =>
        items?.map((i) =>
          i.product_id === item.product_id
            ? { ...i, checked, checked_by: checked && me.status === "signedIn" ? me.userId : null }
            : i,
        ),
      );
      try {
        await setChecked(planId, item.product_id, checked);
      } catch {
        setWriteError(true);
        void client.invalidateQueries({ queryKey: k });
      }
    },
    [client, planId],
  );
  const dismissWriteError = useCallback(() => setWriteError(false), []);

  return { ...query, toggle, writeError, dismissWriteError };
}
