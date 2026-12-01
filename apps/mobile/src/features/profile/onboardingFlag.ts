import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useSyncExternalStore } from "react";

import { getAuthState, onSignedOut, useAuth } from "../../auth/auth";

/**
 * AsyncStorage flag set once onboarding finished (profile written and a first plan generated), one per
 * user: `mp.onboardingDone.<userId>`. It is cleared only on an explicit sign-out or when leaving a
 * household, never because of a transient auth state (an offline start reports no session for a while).
 */
export const onboardingDoneKey = (userId: string) => `mp.onboardingDone.${userId}`;
/** The pre-per-user key; adopted by the first user that reads its flag, then removed. */
export const LEGACY_ONBOARDING_DONE_KEY = "mp.onboardingDone";

/** Per user: the flag once read. */
const values = new Map<string, boolean>();
const loading = new Map<string, Promise<void>>();
const listeners = new Set<() => void>();

function set(userId: string, value: boolean) {
  if (values.get(userId) === value) return;
  values.set(userId, value);
  listeners.forEach((l) => l());
}

async function read(userId: string): Promise<boolean> {
  const v = await AsyncStorage.getItem(onboardingDoneKey(userId));
  if (v !== null) return v === "1";
  if ((await AsyncStorage.getItem(LEGACY_ONBOARDING_DONE_KEY)) === "1") {
    await AsyncStorage.setItem(onboardingDoneKey(userId), "1");
    await AsyncStorage.removeItem(LEGACY_ONBOARDING_DONE_KEY);
    return true;
  }
  return false;
}

/** Read the user's flag from storage once (later calls reuse the first read). */
export function loadOnboardingDone(userId: string): Promise<void> {
  let p = loading.get(userId);
  if (!p) {
    p = read(userId)
      .then((v) => set(userId, v))
      .catch(() => set(userId, false));
    loading.set(userId, p);
  }
  return p;
}

/** The flag of `userId` (default: the signed-in user); null while it is being read; false when signed out. */
export function getOnboardingDone(userId: string | null = currentUserId()): boolean | null {
  if (!userId) return false;
  return values.get(userId) ?? null;
}

function currentUserId(): string | null {
  const auth = getAuthState();
  return auth.status === "signedIn" ? auth.userId : null;
}

/** Mark onboarding done for `userId` (default: the signed-in user). */
export async function markOnboardingDone(userId: string | null = currentUserId()): Promise<void> {
  if (!userId) return;
  await AsyncStorage.setItem(onboardingDoneKey(userId), "1");
  set(userId, true);
}

/** For an explicit sign-out or leaving a household: the next start shows onboarding again. */
export async function clearOnboardingDone(userId: string | null = currentUserId()): Promise<void> {
  if (!userId) return;
  await loading.get(userId); // a pending first read must not restore the flag after this clear
  await AsyncStorage.removeItem(onboardingDoneKey(userId)).catch(() => {});
  set(userId, false);
}

/** Clear the previous user's flag after an explicit sign-out. Returns the unsubscribe. */
export function followSignOut(): () => void {
  return onSignedOut((userId) => void clearOnboardingDone(userId).catch(() => {}));
}

/** Tests only: forget the in-memory flags. */
export function resetOnboardingFlagForTests(): void {
  values.clear();
  loading.clear();
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** The signed-in user's flag; null while it is being read (or auth is loading); false when signed out. */
export function useOnboardingDone(): boolean | null {
  const auth = useAuth();
  const userId = auth.status === "signedIn" ? auth.userId : null;
  useEffect(() => {
    if (userId) void loadOnboardingDone(userId);
  }, [userId]);
  const get = () => (auth.status === "loading" ? null : getOnboardingDone(userId));
  return useSyncExternalStore(subscribe, get, get);
}
