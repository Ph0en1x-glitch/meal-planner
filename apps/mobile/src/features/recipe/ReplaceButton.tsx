import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Modal, Pressable, type StyleProp, StyleSheet, Text, View, type ViewStyle } from "react-native";

import { Notice } from "../../components/Notice";
import { PrimaryButton } from "../../components/PrimaryButton";
import { generatePlan, replaceSlot } from "../../data/api/plan";
import { ApiError } from "../../data/errors";
import { queryKeys } from "../../data/queryClient";
import type { PlanDto } from "../../data/types";
import { useTranslation } from "../../i18n";
import { font, radius, tokens } from "../../theme";
import { type FlatSlot, resetWeekSelection } from "../menu/useWeek";

const isOffline = (err: unknown) => err instanceof ApiError && (err.code === "offline" || err.code === "network");

export type Replace = {
  /** The slot can be swapped at all (a cook or a quick meal). */
  replaceable: boolean;
  disabled: boolean;
  busy: boolean;
  replace: () => void;
  /** Why the button is off, or what went wrong (null when there is nothing to say). */
  message: string | null;
  /** The plan_outdated dialog; render it once in the screen. */
  dialog: React.ReactNode;
};

/**
 * "Another option": swaps a cook or quick slot through `plan` → `replace` and puts the new plan in
 * the cache (its leftovers change with it). Leftovers cannot be swapped on their own; offline the
 * button is off. A `plan_outdated` refusal opens a dialog offering a new week's menu.
 */
export function useReplace({ plan, slot, online }: { plan: PlanDto | null; slot: FlatSlot | null; online: boolean }): Replace {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [outdated, setOutdated] = useState(false);

  const showPlan = async (next: PlanDto) => {
    // A plan refetch in flight would overwrite the new plan with the old one.
    await queryClient.cancelQueries({ queryKey: queryKeys.plan() });
    queryClient.setQueryData<PlanDto | null>(queryKeys.plan(), next);
    void queryClient.invalidateQueries({ queryKey: ["shopping"] });
  };

  const swap = useMutation({
    mutationFn: ({ planId, day, meal }: { planId: string; day: number; meal: FlatSlot["meal"] }) => replaceSlot(planId, day, meal),
    onSuccess: showPlan,
    onError: (err) => {
      if (err instanceof ApiError && err.code === "plan_outdated") setOutdated(true);
    },
  });
  const regenerate = useMutation({
    mutationFn: () => generatePlan(),
    onSuccess: async (next) => {
      resetWeekSelection();
      await showPlan(next);
      setOutdated(false);
      swap.reset();
    },
  });

  const replaceable = slot?.kind === "cook" || slot?.kind === "quick";
  const disabled = !plan || !replaceable || !online;

  let message: string | null = null;
  if (slot?.kind === "leftover") message = t("recipe.leftoverHint");
  else if (replaceable && !online) message = t("recipe.offlineReplace");
  else if (swap.error && !(swap.error instanceof ApiError && swap.error.code === "plan_outdated")) {
    message = isOffline(swap.error)
      ? t("recipe.offlineReplace")
      : t(swap.error instanceof ApiError && swap.error.code === "not_replaceable" ? "recipe.notReplaceable" : "recipe.replaceError");
  }

  const dialog = (
    <OutdatedDialog
      visible={outdated}
      busy={regenerate.isPending}
      error={regenerate.error ? t(isOffline(regenerate.error) ? "recipe.offlineReplace" : "recipe.outdated.error") : null}
      onConfirm={() => regenerate.mutate()}
      onClose={() => {
        setOutdated(false);
        regenerate.reset();
      }}
    />
  );

  return {
    replaceable,
    disabled,
    busy: swap.isPending,
    replace: () => {
      if (disabled || !plan || !slot || swap.isPending) return;
      swap.mutate({ planId: plan.id, day: slot.day, meal: slot.meal });
    },
    message,
    dialog,
  };
}

/** The outline "Another option" button of the recipe footer. */
export function ReplaceButton({ replace, style }: { replace: Replace; style?: StyleProp<ViewStyle> }) {
  const { t } = useTranslation();
  return (
    <PrimaryButton
      testID="recipe-replace"
      variant="secondary"
      label={t("recipe.replace")}
      onPress={replace.replace}
      disabled={replace.disabled}
      busy={replace.busy}
      style={style}
    />
  );
}

function OutdatedDialog({ visible, busy, error, onConfirm, onClose }: {
  visible: boolean; busy: boolean; error: string | null; onConfirm: () => void; onClose: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel={t("common.cancel")}>
        {visible ? (
          <Pressable testID="outdated-dialog" style={styles.card} accessibilityRole="alert" onPress={() => {}}>
            <Text style={styles.title}>{t("recipe.outdated.title")}</Text>
            <Text style={styles.body}>{t("recipe.outdated.text")}</Text>
            {error ? <Notice tone="warning" text={error} /> : null}
            <View style={styles.actions}>
              <PrimaryButton testID="outdated-regenerate" label={t("recipe.outdated.confirm")} onPress={onConfirm} busy={busy} />
              <PrimaryButton testID="outdated-cancel" variant="ghost" label={t("common.cancel")} onPress={onClose} />
            </View>
          </Pressable>
        ) : null}
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(29, 38, 24, 0.45)", justifyContent: "center", padding: 20 },
  card: { backgroundColor: tokens.bg, borderRadius: radius.lg, padding: 22, gap: 10 },
  title: { fontFamily: font.headingBold, fontSize: 19, lineHeight: 24, color: tokens.ink },
  body: { fontFamily: font.body, fontSize: 15, lineHeight: 21, color: tokens.muted },
  actions: { gap: 4, marginTop: 8 },
});
