import AsyncStorage from "@react-native-async-storage/async-storage";

import { bumpHouseholdEpoch } from "./householdEpoch";
import { clearQueue } from "./offlineQueue";
import { activeQueryClient, cacheKey } from "./queryClient";

/**
 * After the user switches household (accept an invite, leave): drop queued writes (they target the
 * old household), drop cached data (inactive queries are removed; queries with mounted observers are
 * reset, so they lose the old household's data and refetch), delete the persisted cache of the current
 * user, and bump the household epoch so screens drop household-specific local state.
 */
export async function resetHouseholdData(): Promise<void> {
  await clearQueue();
  const active = activeQueryClient();
  if (active) {
    active.client.removeQueries({ type: "inactive" });
    // Not awaited: the refetches may be slow or fail offline; observers show their own state.
    void active.client.resetQueries().catch(() => {});
    try {
      await AsyncStorage.removeItem(cacheKey(active.userId));
    } catch {
      // Best effort: the in-memory cache is already reset and the next persist overwrites it.
    }
  }
  bumpHouseholdEpoch();
}
