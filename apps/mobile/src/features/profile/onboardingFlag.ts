import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useSyncExternalStore } from "react";

import type { AuthState } from "../../auth/auth";

/** AsyncStorage flag set once onboarding finished (profile written and a first plan generated). */
export const ONBOARDING_DONE_KEY = "mp.onboardingDone";

/** null until read from storage. */
let done: boolean | null = null;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

function set(value: boolean) {
  if (done === value) return;
  done = value;
  listeners.forEach((l) => l());
}

/** Read the flag from storage once (later calls reuse the first read). */
export function loadOnboardingDone(): Promise<void> {
  loading ??= AsyncStorage.getItem(ONBOARDING_DONE_KEY)
    .then((v) => set(v === "1"))
    .catch(() => set(false));
  return loading;
}

export const getOnboardingDone = (): boolean | null => done;

export async function markOnboardingDone(): Promise<void> {
  await AsyncStorage.setItem(ONBOARDING_DONE_KEY, "1");
  set(true);
}

/** For sign-out / leaving a household: the next start shows onboarding again. */
export async function clearOnboardingDone(): Promise<void> {
  await loading; // a pending first read must not restore the flag after this clear
  await AsyncStorage.removeItem(ONBOARDING_DONE_KEY).catch(() => {});
  set(false);
}

/**
 * Keep the flag tied to a session: once signed out it is forgotten, so signing in again (to this or
 * another account) goes through onboarding unless that path marks it done (e.g. joining a family).
 */
export async function syncOnboardingWithAuth(auth: AuthState): Promise<void> {
  if (auth.status === "signedOut") await clearOnboardingDone();
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** The flag; null while it is being read. */
export function useOnboardingDone(): boolean | null {
  useEffect(() => {
    void loadOnboardingDone();
  }, []);
  return useSyncExternalStore(subscribe, getOnboardingDone, getOnboardingDone);
}
