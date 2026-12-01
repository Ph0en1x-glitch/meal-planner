import { useSyncExternalStore } from "react";

import { subscribeResume } from "../../lib/appState";
import { pragueToday } from "./prague";

/**
 * Today's Prague date, recomputed when the app returns to the foreground: a phone left on the menu
 * overnight shows the new "today" (highlight, default slot, stale week) as soon as it is opened.
 */
let today = pragueToday();
const listeners = new Set<() => void>();
let stopResume: (() => void) | null = null;

/** Recompute today; notifies subscribers when the date changed. */
export function refreshToday(now = new Date()): void {
  const next = pragueToday(now);
  if (next === today) return;
  today = next;
  listeners.forEach((l) => l());
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  stopResume ??= subscribeResume(() => refreshToday());
  return () => {
    listeners.delete(l);
    if (listeners.size === 0) {
      stopResume?.();
      stopResume = null;
    }
  };
}

const get = () => today;

export function usePragueToday(): string {
  return useSyncExternalStore(subscribe, get, get);
}
