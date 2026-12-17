import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useSyncExternalStore } from "react";

/**
 * The Меню tab's mode, "Week | Today", remembered on the phone (AsyncStorage `mp.menuMode`).
 * null until the stored value has been read, so a today-only household never sees the week flash.
 */
export type MenuMode = "week" | "today";
export const MENU_MODE_KEY = "mp.menuMode";

let mode: MenuMode | null = null;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

function load(): Promise<void> {
  loading ??= AsyncStorage.getItem(MENU_MODE_KEY)
    .then((v) => (v === "today" ? "today" : "week"), () => "week" as const)
    .then((v) => {
      if (mode === null) {
        mode = v;
        notify();
      }
    });
  return loading;
}

export async function setMenuMode(next: MenuMode): Promise<void> {
  mode = next;
  notify();
  await AsyncStorage.setItem(MENU_MODE_KEY, next).catch(() => {});
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}
const get = () => mode;

export function useMenuMode(): [MenuMode | null, (m: MenuMode) => void] {
  const value = useSyncExternalStore(subscribe, get, get);
  useEffect(() => {
    void load();
  }, []);
  return [value, (m) => void setMenuMode(m)];
}

// --- "open the questions" request (onboarding → today) -------------------------------------------

let questionsRequested = false;

/** Ask the today screen to open its questions sheet when it next mounts (onboarding's "today" finish). */
export function requestTodayQuestions(): void {
  questionsRequested = true;
}

/** Read and clear the request. */
export function takeTodayQuestionsRequest(): boolean {
  const r = questionsRequested;
  questionsRequested = false;
  return r;
}

/** Tests: forget the cached mode and any request. */
export function resetMenuModeForTests(): void {
  mode = null;
  loading = null;
  questionsRequested = false;
}
