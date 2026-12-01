import AsyncStorage from "@react-native-async-storage/async-storage";
import { createAsyncStoragePersister } from "@tanstack/query-async-storage-persister";
import { focusManager, onlineManager, QueryClient } from "@tanstack/react-query";
import { AppState, Platform } from "react-native";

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

let active: { key: string; client: QueryClient } | null = null;
const SIGNED_OUT = "signed-out";

/**
 * The app's QueryClient for this user (created on first use, replaced when the user changes).
 * AuthProvider provides it; resetHouseholdData clears it.
 */
export function queryClientFor(userId: string | null): QueryClient {
  const key = userId ?? SIGNED_OUT;
  if (active?.key !== key) active = { key, client: createQueryClient() };
  return active.client;
}

/** The active client and the user id its cache is persisted under, if any client exists yet. */
export function activeQueryClient(): { userId: string; client: QueryClient } | null {
  return active ? { userId: active.key, client: active.client } : null;
}

/** One persister per user, so a different account on the same device never sees another's cache. */
export function createPersister(userId: string | null) {
  return createAsyncStoragePersister({ storage: AsyncStorage, key: cacheKey(userId ?? SIGNED_OUT), throttleTime: 1000 });
}

/** Let React Query pause/resume with NetInfo connectivity. */
export function wireOnlineManager(): void {
  onlineManager.setEventListener((setOnline) => {
    setOnline(isOnline());
    return subscribeOnline(() => setOnline(isOnline()));
  });
}

/**
 * TanStack's React Native recipe: the app being in the foreground is "focus", so stale queries
 * (and the plan, see usePlanSync) refetch when the app is resumed. The web build keeps the default
 * window-focus listener.
 */
export function wireFocusManager(): void {
  if (Platform.OS === "web") return;
  focusManager.setEventListener((setFocused) => {
    const sub = AppState.addEventListener("change", (status) => setFocused(status === "active"));
    return () => sub.remove();
  });
}
