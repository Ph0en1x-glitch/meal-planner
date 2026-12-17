import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";

import { replaceSlot } from "../../data/api/plan";
import { ApiError } from "../../data/errors";
import { useOnline } from "../../data/offlineQueue";
import { queryKeys } from "../../data/queryClient";
import type { MealType, PlanDto } from "../../data/types";
import { useTranslation } from "../../i18n";
import { type SwipeDownAction, swipeDownAction } from "./swipe";
import type { FlatSlot } from "./week";

/** How long «Вернуть» stays up after a swipe replace, and a hint or error stays up. */
export const UNDO_MS = 6000;
export const MESSAGE_MS = 3500;

export type SwipeToast = { kind: "undo" | "message"; text: string };

type UndoTarget = { planId: string; day: number; meal: MealType; recipeId: string };

export type SwipeReplace = {
  /** What a swipe down on `slot` would do right now. */
  action: (slot: FlatSlot | null | undefined) => SwipeDownAction;
  /**
   * Swipe-down on `slot`: replaces a cook (true once the new plan is in the cache), or shows why
   * not (the hint for a leftover/empty slot, offline, the server's error) and resolves false.
   */
  replace: (slot: FlatSlot) => Promise<boolean>;
  /** «Вернуть»: puts the previous recipe back through `replace` with its `recipeId`. */
  undo: () => Promise<void>;
  dismiss: () => void;
  toast: SwipeToast | null;
  busy: boolean;
};

const isOffline = (err: unknown) => err instanceof ApiError && (err.code === "offline" || err.code === "network");

/**
 * The week's swipe-down replace with a 6 s undo. The new plan goes straight into the plan cache
 * (as the recipe screen's «Другой вариант» does), so every screen shows it; the shopping list is
 * refetched.
 */
export function useSwipeReplace(): SwipeReplace {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const online = useOnline();
  const [toast, setToast] = useState<SwipeToast | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const undoTarget = useRef<UndoTarget | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimer = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => clearTimer, []);

  const show = useCallback((next: SwipeToast | null, ms = MESSAGE_MS) => {
    clearTimer();
    setToast(next);
    if (next) {
      timer.current = setTimeout(() => {
        timer.current = null;
        undoTarget.current = null;
        setToast(null);
      }, ms);
    }
  }, []);

  const showPlan = async (next: PlanDto) => {
    // A plan refetch in flight would overwrite the new plan with the old one.
    await queryClient.cancelQueries({ queryKey: queryKeys.plan() });
    queryClient.setQueryData<PlanDto | null>(queryKeys.plan(), next);
    void queryClient.invalidateQueries({ queryKey: ["shopping"] });
  };

  const run = async (work: () => Promise<void>) => {
    busyRef.current = true;
    setBusy(true);
    try {
      await work();
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const errorText = (err: unknown) => {
    if (isOffline(err)) return t("menu.swipe.offline");
    if (err instanceof ApiError && err.code === "plan_outdated") return t("menu.swipe.outdated");
    if (err instanceof ApiError && err.code === "not_replaceable") return t("menu.swipe.notCook");
    return t("menu.swipe.error");
  };

  const action = (slot: FlatSlot | null | undefined) => swipeDownAction(slot, online);

  const replace = async (slot: FlatSlot): Promise<boolean> => {
    const what = action(slot);
    if (what === "notCook" || what === "offline") {
      show({ kind: "message", text: t(`menu.swipe.${what}`) });
      return false;
    }
    const plan = queryClient.getQueryData<PlanDto | null>(queryKeys.plan());
    if (what !== "replace" || !plan || !slot.recipeId || busyRef.current) return false;
    const previous = slot.recipeId;
    let ok = false;
    await run(async () => {
      try {
        const next = await replaceSlot(plan.id, slot.day, slot.meal);
        await showPlan(next);
        undoTarget.current = { planId: next.id, day: slot.day, meal: slot.meal, recipeId: previous };
        show({ kind: "undo", text: t("menu.swipe.replaced") }, UNDO_MS);
        ok = true;
      } catch (err) {
        undoTarget.current = null;
        show({ kind: "message", text: errorText(err) });
      }
    });
    return ok;
  };

  const undo = async () => {
    const target = undoTarget.current;
    if (!target || busyRef.current) return;
    undoTarget.current = null;
    clearTimer();
    await run(async () => {
      try {
        const next = await replaceSlot(target.planId, target.day, target.meal, target.recipeId);
        await showPlan(next);
        show(null);
      } catch (err) {
        show({
          kind: "message",
          text: err instanceof ApiError && err.code === "not_eligible" ? t("menu.swipe.undoFailed") : errorText(err),
        });
      }
    });
  };

  return {
    action,
    replace,
    undo,
    dismiss: () => {
      undoTarget.current = null;
      show(null);
    },
    toast,
    busy,
  };
}
