import AsyncStorage from "@react-native-async-storage/async-storage";
import { createAsyncStoragePersister } from "@tanstack/query-async-storage-persister";
import { onlineManager, QueryClient } from "@tanstack/react-query";

import { ApiError } from "./errors";
import { isOnline, subscribeOnline } from "./offlineQueue";

export const DAY_MS = 24 * 60 * 60 * 1000;
/** Persisted cache lifetime (also the gcTime, so restored queries are not collected at once). */
export const CACHE_MAX_AGE = 7 * DAY_MS;
/** Catalog rows change only on an import: cache for a day. */
export const CATALOG_STALE_TIME = DAY_MS;
/** Bump to discard every persisted cache after an incompatible change of cached shapes. */
export const CACHE_BUSTER = "1";

export const cacheKey = (userId: string) => `mp.queryCache.${userId}`;

export const queryKeys = {
  plan: (args: { date?: string; planId?: string } = {}) => ["plan", args] as const,
  profile: () => ["profile"] as const,
  recipes: (ids: readonly string[], lang: string) => ["catalog", "recipes", lang, [...ids].sort()] as const,
  products: (q: string, lang: string) => ["catalog", "products", lang, q] as const,
  allergyGroups: (lang: string) => ["catalog", "allergyGroups", lang] as const,
  stores: () => ["catalog", "stores"] as const,
  shopping: (planId: string) => ["shopping", planId] as const,
  pantry: () => ["pantry"] as const,
  members: () => ["family", "members"] as const,
};

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        gcTime: CACHE_MAX_AGE,
        staleTime: 30_000,
        retry: (count, err) =>
          count < 2 && !(err instanceof ApiError && (err.code === "offline" || ((err.status ?? 0) >= 400 && (err.status ?? 0) < 500))),
      },
      mutations: { retry: false },
    },
  });
}

/** One persister per user, so a different account on the same device never sees another's cache. */
export function createPersister(userId: string) {
  return createAsyncStoragePersister({ storage: AsyncStorage, key: cacheKey(userId), throttleTime: 1000 });
}

/** Let React Query pause/resume with NetInfo connectivity. */
export function wireOnlineManager(): void {
  onlineManager.setEventListener((setOnline) => {
    setOnline(isOnline());
    return subscribeOnline(() => setOnline(isOnline()));
  });
}
