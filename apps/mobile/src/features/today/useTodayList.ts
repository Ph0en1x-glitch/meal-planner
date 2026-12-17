import { type QueryClient, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";

import { getAuthState } from "../../auth/auth";
import type { ShoppingItem } from "../../data/api/shopping";
import { type DayPickItemRow, getMyHouseholdId, getTodayItems, setTodayChecked, subscribeToday } from "../../data/api/today";
import { flush, isOnline, pendingOps, subscribeOnline } from "../../data/offlineQueue";
import { todayKeys } from "./useTodayPick";

const myId = () => {
  const me = getAuthState();
  return me.status === "signedIn" ? me.userId : null;
};

/** Queued (not yet sent) ticks laid over the server's rows so they stay visible. */
function withPendingTicks(items: ShoppingItem[]): ShoppingItem[] {
  const pending = new Map<string, boolean>();
  for (const op of pendingOps()) if (op.kind === "setTodayChecked") pending.set(`${op.householdId}/${op.productId}`, op.checked);
  if (pending.size === 0) return items;
  return items.map((i) => {
    const checked = pending.get(`${i.plan_id}/${i.product_id}`);
    return checked === undefined || checked === i.checked ? i : { ...i, checked, checked_by: checked ? myId() : null };
  });
}

function mergeRow(client: QueryClient, row: DayPickItemRow): boolean {
  let found = false;
  client.setQueryData<ShoppingItem[]>(todayKeys.items(), (items) =>
    items?.map((i) => {
      if (i.product_id !== row.product_id || i.plan_id !== row.pick_household_id) return i;
      found = true;
      return { ...i, checked: row.checked, checked_by: row.checked_by, needed: Number(row.needed ?? i.needed), cost_czk: Number(row.cost_czk ?? i.cost_czk) };
    }),
  );
  return found;
}

/**
 * The dish of the day's shopping list, kept live like the week list (useShoppingList). Items are keyed
 * by (household, product): `plan_id` holds pick_household_id (see getTodayItems).
 * - Realtime is filtered by the household id (my_household_id, fetched once and cached);
 * - a Realtime tick is merged into the cache; a RESYNC (a partner's new pick or reroll) or a
 *   re-subscription after a channel error refetches the list and the pick;
 * - `toggle` ticks optimistically and is queued offline; a refused tick refetches and sets `writeError`;
 * - after a reconnect the queued ticks are flushed and the list refetched.
 */
export function useTodayList(enabled: boolean) {
  const client = useQueryClient();
  const [writeError, setWriteError] = useState(false);

  const query = useQuery({
    queryKey: todayKeys.items(),
    queryFn: async () => withPendingTicks(await getTodayItems()),
    enabled,
  });

  const household = useQuery({
    queryKey: todayKeys.household(),
    queryFn: getMyHouseholdId,
    enabled,
    staleTime: Infinity,
  });
  const householdId = household.data;

  useEffect(() => {
    if (!enabled || !householdId) return;
    let lostChannel = false;
    const resync = () => {
      void client.invalidateQueries({ queryKey: todayKeys.pick() });
      void client.invalidateQueries({ queryKey: todayKeys.items() });
    };
    return subscribeToday(
      householdId,
      (change) => {
        if (change.type === "UPDATE" && mergeRow(client, change.row)) return;
        resync();
      },
      (status) => {
        if (status === "SUBSCRIBED") {
          if (lostChannel) resync();
          lostChannel = false;
        } else {
          lostChannel = true;
        }
      },
    );
  }, [client, enabled, householdId]);

  useEffect(() => {
    if (!enabled) return;
    return subscribeOnline(() => {
      if (isOnline()) void flush().then(() => client.invalidateQueries({ queryKey: todayKeys.items() }));
    });
  }, [client, enabled]);

  const toggle = useCallback(
    async (item: ShoppingItem) => {
      const checked = !item.checked;
      setWriteError(false);
      await client.cancelQueries({ queryKey: todayKeys.items() });
      client.setQueryData<ShoppingItem[]>(todayKeys.items(), (items) =>
        items?.map((i) => (i.product_id === item.product_id ? { ...i, checked, checked_by: checked ? myId() : null } : i)),
      );
      try {
        await setTodayChecked(item.plan_id, item.product_id, checked);
      } catch {
        setWriteError(true);
        void client.invalidateQueries({ queryKey: todayKeys.items() });
      }
    },
    [client],
  );

  return { ...query, toggle, writeError, dismissWriteError: useCallback(() => setWriteError(false), []) };
}
