import AsyncStorage from "@react-native-async-storage/async-storage";
import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client";
import { type ReactNode, useEffect, useMemo, useRef } from "react";

import { clearQueue, flush, startNetworkWatch } from "../data/offlineQueue";
import { CACHE_BUSTER, CACHE_MAX_AGE, cacheKey, createPersister, queryClientFor, wireFocusManager, wireOnlineManager } from "../data/queryClient";
import { initAuth, useAuth } from "./auth";

/**
 * Starts auth, connectivity and the offline queue, and provides a persisted React Query cache keyed
 * by the user id. A different user (sign-out, sign-in to another account) gets a fresh client and
 * cache: the subtree remounts, the previous user's queued writes and persisted cache are dropped.
 * Upgrading an anonymous user to email keeps the user id, so nothing is lost.
 * Renders nothing until the stored session is read (a few ms; the splash covers app start).
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const auth = useAuth();
  const userId = auth.status === "signedIn" ? auth.userId : null;

  useEffect(() => {
    wireOnlineManager();
    wireFocusManager();
    const stopNet = startNetworkWatch();
    const stopAuth = initAuth();
    return () => {
      stopNet();
      stopAuth();
    };
  }, []);

  const previous = useRef<string | null>(null);
  useEffect(() => {
    if (auth.status === "loading") return;
    const prev = previous.current;
    previous.current = userId;
    if (prev && prev !== userId) {
      void clearQueue();
      void AsyncStorage.removeItem(cacheKey(prev)).catch(() => {});
    }
    if (userId) void flush();
  }, [auth.status, userId]);

  const client = useMemo(() => queryClientFor(userId), [userId]);
  const persistOptions = useMemo(
    () => ({ persister: createPersister(userId), maxAge: CACHE_MAX_AGE, buster: CACHE_BUSTER }),
    [userId],
  );

  if (auth.status === "loading") return null;
  return (
    <PersistQueryClientProvider key={userId ?? "signed-out"} client={client} persistOptions={persistOptions}>
      {children}
    </PersistQueryClientProvider>
  );
}
