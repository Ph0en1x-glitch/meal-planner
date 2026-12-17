import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { replaceSlot } from "../../data/api/plan";
import { ApiError } from "../../data/errors";
import { getHouseholdEpoch, useHouseholdEpoch } from "../../data/householdEpoch";
import { useOnline } from "../../data/offlineQueue";
import { queryKeys } from "../../data/queryClient";
import type { MealType, PlanDto } from "../../data/types";
import { useTranslation } from "../../i18n";
import { MESSAGE_MS, type SwipeDownAction, swipeDownAction, UNDO_MS } from "./swipe";
import { usePlanCacheWriter } from "./usePlanCacheWriter";
import type { FlatSlot } from "./week";

export { MESSAGE_MS, UNDO_MS } from "./swipe";

export type SwipeToast = { kind: "undo" | "message"; text: string };

/** What «Вернуть» puts back, and the household epoch it belongs to (a household switch drops it). */
type UndoTarget = { planId: string; day: number; meal: MealType; recipeId: string; epoch: number };

export type SwipeReplace = {
  /** What a swipe down on `slot` would do right now. */
  action: (slot: FlatSlot | null | undefined) => SwipeDownAction;
  /**
   * Swipe-down on `slot`: replaces a cook or quick meal and resolves with the slot's new recipeId
   * once the new plan is in the cache; or shows why not (the hint for a leftover/empty slot,
   * offline, the server's error) and resolves null.
   */
  replace: (slot: FlatSlot) => Promise<string | null>;
  /** «Вернуть»: puts the previous recipe back through `replace` with its `recipeId`. */
  undo: () => Promise<void>;
  dismiss: () => void;
  toast: SwipeToast | null;
  busy: boolean;
};

const isOffline = (err: unknown) => err instanceof ApiError && (err.code === "offline" || err.code === "network");

function slotRecipe(plan: PlanDto, day: number, meal: MealType): string | null {
  return plan.days.find((d) => d.day === day)?.slots.find((s) => s.meal === meal)?.recipeId ?? null;
}

/**
 * The week's swipe-down replace with a 6 s undo. The new plan goes straight into the plan cache
 * (as the recipe screen's «Другой вариант» does), so every screen shows it; the shopping list is
 * refetched. The callbacks are stable across renders (only `online` and the language change
 * them), so the gestures built on them are not reconfigured every frame.
 */
export function useSwipeReplace(): SwipeReplace {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const writePlan = usePlanCacheWriter();
  const online = useOnline();
  const [toast, setToast] = useState<SwipeToast | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const mounted = useRef(true);
  const undoTarget = useRef<UndoTarget | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimer = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  }, []);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      clearTimer();
    };
  }, [clearTimer]);

  // No state and no timer once the screen is gone (a request can answer after unmount).
  const show = useCallback((next: SwipeToast | null, ms = MESSAGE_MS) => {
    if (!mounted.current) return;
    clearTimer();
    setToast(next);
    if (next) {
      timer.current = setTimeout(() => {
        timer.current = null;
        undoTarget.current = null;
        setToast(null);
      }, ms);
    }
  }, [clearTimer]);

  const run = useCallback(async (work: () => Promise<void>) => {
    busyRef.current = true;
    setBusy(true);
    try {
      await work();
    } finally {
      busyRef.current = false;
      if (mounted.current) setBusy(false);
    }
  }, []);

  const errorText = useCallback((err: unknown) => {
    if (isOffline(err)) return t("menu.swipe.offline");
    if (err instanceof ApiError && err.code === "plan_outdated") return t("menu.swipe.outdated");
    if (err instanceof ApiError && err.code === "not_replaceable") return t("recipe.notReplaceable");
    return t("menu.swipe.error");
  }, [t]);

  const action = useCallback((slot: FlatSlot | null | undefined) => swipeDownAction(slot, online), [online]);

  const replace = useCallback(async (slot: FlatSlot): Promise<string | null> => {
    const what = swipeDownAction(slot, online);
    if (what === "leftover" || what === "empty" || what === "offline") {
      show({ kind: "message", text: t(`menu.swipe.${what}`) });
      return null;
    }
    const plan = queryClient.getQueryData<PlanDto | null>(queryKeys.plan());
    if (what !== "replace" || !plan || !slot.recipeId || busyRef.current) return null;
    const previous = slot.recipeId;
    let result: string | null = null;
    await run(async () => {
      try {
        const next = await replaceSlot(plan.id, slot.day, slot.meal);
        await writePlan(next);
        undoTarget.current = { planId: next.id, day: slot.day, meal: slot.meal, recipeId: previous, epoch: getHouseholdEpoch() };
        show({ kind: "undo", text: t("menu.swipe.replaced") }, UNDO_MS);
        result = slotRecipe(next, slot.day, slot.meal);
      } catch (err) {
        undoTarget.current = null;
        show({ kind: "message", text: errorText(err) });
      }
    });
    return result;
  }, [errorText, online, queryClient, run, show, t, writePlan]);

  const undo = useCallback(async () => {
    const target = undoTarget.current;
    if (!target || busyRef.current) return;
    if (target.epoch !== getHouseholdEpoch()) {
      undoTarget.current = null;
      show(null);
      return;
    }
    undoTarget.current = null;
    clearTimer();
    await run(async () => {
      try {
        const next = await replaceSlot(target.planId, target.day, target.meal, target.recipeId);
        await writePlan(next);
        show(null);
      } catch (err) {
        if (isOffline(err)) {
          // Nothing reached the server: keep «Вернуть» so it can be tried again.
          undoTarget.current = target;
          show({ kind: "undo", text: t("menu.swipe.replaced") }, UNDO_MS);
          return;
        }
        show({
          kind: "message",
          text: err instanceof ApiError && err.code === "not_eligible" ? t("menu.swipe.undoFailed") : errorText(err),
        });
      }
    });
  }, [clearTimer, errorText, run, show, t, writePlan]);

  const dismiss = useCallback(() => {
    undoTarget.current = null;
    show(null);
  }, [show]);

  // Another household: its week is not the one the undo belongs to.
  const epoch = useHouseholdEpoch();
  const shownEpoch = useRef(epoch);
  useEffect(() => {
    if (shownEpoch.current === epoch) return;
    shownEpoch.current = epoch;
    dismiss();
  }, [epoch, dismiss]);

  return useMemo(() => ({ action, replace, undo, dismiss, toast, busy }), [action, replace, undo, dismiss, toast, busy]);
}
