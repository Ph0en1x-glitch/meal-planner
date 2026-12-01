import { useSyncExternalStore } from "react";

/**
 * A counter bumped whenever the user switches household (accept an invite, leave). Screens that keep
 * household-specific local state (an invite code, a draft) key on it so that state starts fresh.
 */
let epoch = 0;
const listeners = new Set<() => void>();

export const getHouseholdEpoch = (): number => epoch;

export function bumpHouseholdEpoch(): void {
  epoch += 1;
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useHouseholdEpoch(): number {
  return useSyncExternalStore(subscribe, getHouseholdEpoch, getHouseholdEpoch);
}
