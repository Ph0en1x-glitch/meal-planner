import AsyncStorage from "@react-native-async-storage/async-storage";
import { useIsFocused } from "expo-router";
import { useEffect, useSyncExternalStore } from "react";

import { useAuth } from "../../auth/auth";
import type { MenuMode } from "../today/menuMode";

/**
 * «Как пользоваться» was seen (finished or skipped), one AsyncStorage flag per user and per Меню mode:
 * `mp.howtoSeen.<mode>.<userId>`. Same pattern as the onboarding flag (src/features/profile/onboardingFlag.ts):
 * read once per user and mode, kept in memory, listeners re-render the hook.
 */
export type HowtoMode = MenuMode;
export const HOWTO_MODES: readonly HowtoMode[] = ["week", "today"];
export const howtoSeenKey = (mode: HowtoMode, userId: string) => `mp.howtoSeen.${mode}.${userId}`;

const id = (mode: HowtoMode, userId: string) => `${mode}:${userId}`;
/** Per mode and user: the flag once read. */
const values = new Map<string, boolean>();
const loading = new Map<string, Promise<void>>();
const listeners = new Set<() => void>();

function set(mode: HowtoMode, userId: string, value: boolean) {
  const k = id(mode, userId);
  if (values.get(k) === value) return;
  values.set(k, value);
  listeners.forEach((l) => l());
}

/** Read the flag from storage once (later calls reuse the first read). A failed read counts as seen: never nag on a broken store. */
export function loadHowtoSeen(mode: HowtoMode, userId: string): Promise<void> {
  const k = id(mode, userId);
  let p = loading.get(k);
  if (!p) {
    p = AsyncStorage.getItem(howtoSeenKey(mode, userId))
      .then((v) => set(mode, userId, v === "1"))
      .catch(() => set(mode, userId, true));
    loading.set(k, p);
  }
  return p;
}

/** The flag; null while it is being read. */
export function getHowtoSeen(mode: HowtoMode, userId: string): boolean | null {
  return values.get(id(mode, userId)) ?? null;
}

/** Remember that the user has seen the tutorial of `mode` (in memory at once; storage best effort). */
export async function markHowtoSeen(mode: HowtoMode, userId: string): Promise<void> {
  set(mode, userId, true);
  await AsyncStorage.setItem(howtoSeenKey(mode, userId), "1").catch(() => {});
}

/** Tests only: forget the in-memory flags. */
export function resetHowtoFlagForTests(): void {
  values.clear();
  loading.clear();
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

/**
 * Whether the tutorial of `mode` should open by itself now: a signed-in user who has not seen it,
 * once `enabled` (the screen it explains is on show) and while the screen is focused.
 * `ready`: whether it is known yet (no user, or the flag has been read); another modal of the screen
 * waits for it, so it never opens first and gets covered. `dismiss` marks it seen.
 */
export function useHowtoAuto(mode: HowtoMode, enabled: boolean): { visible: boolean; ready: boolean; dismiss: () => void } {
  const focused = useIsFocused();
  const auth = useAuth();
  const userId = auth.status === "signedIn" ? auth.userId : null;
  useEffect(() => {
    if (userId) void loadHowtoSeen(mode, userId);
  }, [mode, userId]);
  const get = () => (userId ? getHowtoSeen(mode, userId) : null);
  const seen = useSyncExternalStore(subscribe, get, get);
  return {
    visible: enabled && focused && userId !== null && seen === false,
    ready: userId === null || seen !== null,
    dismiss: () => {
      if (userId) void markHowtoSeen(mode, userId);
    },
  };
}
