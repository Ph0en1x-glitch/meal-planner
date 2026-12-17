import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";

import { catalogQueries, type Recipe } from "../../data/api/catalog";
import { type DayPickDto, type TodayAnswers, todayGet, todayPick, todayReroll } from "../../data/api/today";
import { ApiError } from "../../data/errors";
import { UNDO_MS } from "../menu/swipe";
import { getHouseholdEpoch, useHouseholdEpoch } from "../../data/householdEpoch";
import { useOnline } from "../../data/offlineQueue";
import { useLanguage, useTranslation } from "../../i18n";

export const todayKeys = {
  all: ["today"] as const,
  pick: () => ["today", "pick"] as const,
  items: () => ["today", "items"] as const,
  household: () => ["today", "household"] as const,
};


// --- the undo of the last reroll (shared by the today screen and the today recipe) ---------------

type Undo = { recipeId: string } | null;
/** The pending undo and the household epoch it belongs to (a switch of household drops it). */
let undo: (NonNullable<Undo> & { epoch: number }) | null = null;
let undoTimer: ReturnType<typeof setTimeout> | undefined;
const undoListeners = new Set<() => void>();

function setUndo(next: Undo) {
  if (undoTimer) clearTimeout(undoTimer);
  undoTimer = next ? setTimeout(() => setUndo(null), UNDO_MS) : undefined;
  undo = next ? { ...next, epoch: getHouseholdEpoch() } : null;
  undoListeners.forEach((l) => l());
}
const subscribeUndo = (l: () => void) => {
  undoListeners.add(l);
  return () => undoListeners.delete(l);
};
const getUndo = () => undo;

/** The dish the last reroll replaced, offered back for UNDO_MS; null otherwise (or after a household switch). */
export function useTodayUndo(): Undo {
  const current = useSyncExternalStore(subscribeUndo, getUndo, getUndo);
  const epoch = useHouseholdEpoch();
  return current && current.epoch === epoch ? current : null;
}

/** Tests: drop a pending undo. */
export function resetTodayUndo(): void {
  setUndo(null);
}

/** The message key for a failed pick, reroll or undo. */
function errorKey(err: unknown): string {
  const code = err instanceof ApiError ? err.code : null;
  if (code === "offline" || code === "network") return "today.errors.offline";
  if (code === "no_recipes") return "today.errors.noRecipes";
  if (code === "not_eligible") return "today.errors.undoFailed";
  return "today.errors.generic";
}

/**
 * The household's dish of the day and what can be done with it:
 * - `pickDish(answers)`: a new pick from the questions (replaces the current one);
 * - `reroll()`: another dish for the same answers, with «Undo» for UNDO_MS;
 * - `undoReroll()`: the replaced dish back (today_reroll with its id); if it no longer fits, a message.
 * Every result goes straight into the cache, and the list is refetched.
 */
export function useTodayPick() {
  const { t } = useTranslation();
  const lang = useLanguage();
  const client = useQueryClient();
  const online = useOnline();
  const pendingUndo = useTodayUndo();

  const query = useQuery({ queryKey: todayKeys.pick(), queryFn: todayGet });
  const pick = query.data ?? null;
  const recipes = useQuery({ ...catalogQueries.recipes(pick ? [pick.recipeId] : [], lang), enabled: !!pick });
  const recipe: Recipe | null = (pick && recipes.data?.find((r) => r.id === pick.recipeId)) || null;

  const show = async (next: DayPickDto) => {
    // A refetch in flight would put the old pick back.
    await client.cancelQueries({ queryKey: todayKeys.pick() });
    client.setQueryData<DayPickDto | null>(todayKeys.pick(), next);
    void client.invalidateQueries({ queryKey: todayKeys.items() });
  };
  const onError = (err: unknown) => {
    // No pick on the server any more (or never): show what is there.
    if (err instanceof ApiError && err.code === "not_found") void client.invalidateQueries({ queryKey: todayKeys.pick() });
  };

  const pickM = useMutation({
    mutationFn: (answers: TodayAnswers) => todayPick(answers),
    onMutate: () => setUndo(null),
    onSuccess: async (next) => {
      setUndo(null);
      await show(next);
    },
    onError,
  });
  const rerollM = useMutation({
    mutationFn: (_previous: string) => todayReroll(),
    // A pending «Вернуть» (maybe shown by another hook instance, the snackbar) goes at once, so an
    // undo can never race this reroll.
    onMutate: () => setUndo(null),
    onSuccess: async (next, previous) => {
      await show(next);
      setUndo(next.recipeId !== previous ? { recipeId: previous } : null);
    },
    onError,
  });
  const undoM = useMutation({
    mutationFn: (recipeId: string) => todayReroll(recipeId),
    onMutate: () => setUndo(null),
    onSuccess: show,
    onError: (err, recipeId) => {
      // Nothing reached the server: keep «Вернуть» so it can be tried again.
      if (err instanceof ApiError && (err.code === "offline" || err.code === "network")) setUndo({ recipeId });
      onError(err);
    },
  });

  const busy = pickM.isPending || rerollM.isPending || undoM.isPending;
  const canReroll = !!pick && online && !busy;

  const failure = rerollM.error ?? undoM.error;
  const undoError = undoM.error ? t(errorKey(undoM.error)) : null;
  let message: string | null = null;
  if (pick && !online) message = t("today.errors.offline");
  else if (failure) message = t(errorKey(failure));

  return {
    query,
    pick,
    recipe,
    recipesStatus: recipes.isPending ? ("loading" as const) : recipes.isError ? ("error" as const) : ("ready" as const),
    online,
    busy,
    canReroll,
    /** Why the last action failed, or that rerolling needs the network. */
    message,
    pickDish: (answers: TodayAnswers) => pickM.mutateAsync(answers),
    pickError: pickM.error ? t(errorKey(pickM.error)) : null,
    resetPick: () => pickM.reset(),
    picking: pickM.isPending,
    reroll: () => {
      if (!pick || !canReroll) return;
      undoM.reset();
      rerollM.mutate(pick.recipeId);
    },
    rerolling: rerollM.isPending,
    undo: pendingUndo,
    /** Why the last «Вернуть» failed (shown by TodaySnackbar). */
    undoError,
    dismissUndoError: () => undoM.reset(),
    undoReroll: () => {
      if (!pendingUndo || busy || !online) return;
      rerollM.reset();
      undoM.mutate(pendingUndo.recipeId);
    },
  };
}

export type TodayPick = ReturnType<typeof useTodayPick>;
