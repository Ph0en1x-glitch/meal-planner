import AsyncStorage from "@react-native-async-storage/async-storage";

import { clearQueue } from "./offlineQueue";
import { activeQueryClient, cacheKey } from "./queryClient";

/**
 * After the user switches household (accept an invite, leave): drop queued writes (they target the
 * old household), clear the in-memory query cache and delete the persisted cache of the current user.
 */
export async function resetHouseholdData(): Promise<void> {
  await clearQueue();
  const active = activeQueryClient();
  if (!active) return;
  active.client.clear();
  try {
    await AsyncStorage.removeItem(cacheKey(active.userId));
  } catch {
    // Best effort: the in-memory cache is already empty and the next persist overwrites it.
  }
}
