import { useQuery } from "@tanstack/react-query";
import { useCallback, useMemo, useSyncExternalStore } from "react";

import { catalogQueries, type Recipe } from "../../data/api/catalog";
import { getPlan } from "../../data/api/plan";
import { queryKeys } from "../../data/queryClient";
import type { PlanDto } from "../../data/types";
import { useLanguage } from "../../i18n";
import { pragueToday } from "./prague";
import { usePragueToday } from "./useToday";
import { defaultSelection, type FlatSlot, flattenSlots, type SlotRef, slotIndex, stepIndex, todayDay } from "./week";

export type { FlatSlot, SlotRef } from "./week";

/**
 * The chosen slot, shared by every screen that uses the week (home, recipe) and kept across tab
 * switches. Keyed by plan id: a new plan starts again from today's default.
 */
let selection: { planId: string; ref: SlotRef } | null = null;
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
const getSelection = () => selection;
function setSelection(next: typeof selection) {
  selection = next;
  for (const l of listeners) l();
}
/** Forget the chosen slot (tests; sign-out). */
export function resetWeekSelection() {
  setSelection(null);
}

export const planQuery = () => ({ queryKey: queryKeys.plan(), queryFn: () => getPlan() });

export type Week = {
  plan: PlanDto | null;
  /** The plan request has no answer yet (nothing cached). */
  isLoading: boolean;
  error: unknown;
  refetch: () => void;
  slots: FlatSlot[];
  selected: SlotRef;
  /** Position of `selected` in `slots` (-1 without slots). */
  index: number;
  current: FlatSlot | null;
  /** The plan day that is today, or null. */
  today: number | null;
  /** The plan's whole week lies before today (Prague calendar). */
  stale: boolean;
  /** Recipes of the week: still loading, failed, or loaded (a slot's recipe may still be missing). */
  recipesStatus: "loading" | "error" | "ready";
  select: (ref: SlotRef) => void;
  next: () => void;
  prev: () => void;
};

/** Every day of the plan is before today in Prague: the week is over. */
export function isStale(plan: PlanDto | null, now = new Date()): boolean {
  if (!plan || plan.days.length === 0) return false;
  const today = pragueToday(now);
  return plan.days.every((d) => d.date < today);
}

const NONE: SlotRef = { day: 0, meal: "dinner" };

/** The week to show: the plan, its slots in grid order with recipes, and the selected slot. */
export function useWeek(): Week {
  const lang = useLanguage();
  // Re-render (today, default slot, stale) when the date changes while the app was in the background.
  const todayDate = usePragueToday();
  const planQ = useQuery(planQuery());
  const plan = planQ.data ?? null;

  const recipeIds = useMemo(() => {
    const ids = new Set<string>();
    for (const d of plan?.days ?? []) for (const s of d.slots) if (s.recipeId) ids.add(s.recipeId);
    return [...ids].sort();
  }, [plan]);
  const recipesQ = useQuery({ ...catalogQueries.recipes(recipeIds, lang), enabled: recipeIds.length > 0 });

  const slots = useMemo(() => {
    const byId = new Map<string, Recipe>((recipesQ.data ?? []).map((r) => [r.id, r]));
    return flattenSlots(plan, byId);
  }, [plan, recipesQ.data]);

  const stored = useSyncExternalStore(subscribe, getSelection, getSelection);
  const storedRef = stored && plan && stored.planId === plan.id ? stored.ref : null;
  const selected = useMemo(() => {
    if (storedRef && slotIndex(slots, storedRef) >= 0) return storedRef;
    return defaultSelection(plan, slots) ?? NONE;
    // todayDate: defaultSelection reads the clock, so recompute when the date changes.
  }, [storedRef, plan, slots, todayDate]);
  const index = slotIndex(slots, selected);

  const planId = plan?.id;
  const select = useCallback(
    (ref: SlotRef) => {
      if (planId) setSelection({ planId, ref: { day: ref.day, meal: ref.meal } });
    },
    [planId],
  );
  const move = useCallback(
    (dir: 1 | -1) => {
      const to = slots[stepIndex(slots, index, dir)];
      if (to) select(to);
    },
    [slots, index, select],
  );
  const next = useCallback(() => move(1), [move]);
  const prev = useCallback(() => move(-1), [move]);
  const refetch = useCallback(() => void planQ.refetch(), [planQ]);

  return {
    plan,
    isLoading: planQ.isPending,
    error: planQ.error,
    refetch,
    slots,
    selected,
    index,
    current: index >= 0 ? (slots[index] ?? null) : null,
    today: todayDay(plan),
    stale: isStale(plan),
    recipesStatus: recipeIds.length === 0 || recipesQ.isSuccess ? "ready" : recipesQ.isError ? "error" : "loading",
    select,
    next,
    prev,
  };
}
