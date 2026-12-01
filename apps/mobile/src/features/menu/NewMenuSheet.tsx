import { OCCASIONS } from "@meal-planner/core";
import { useEffect, useMemo, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Chip, ChipGroup } from "../../components/Chip";
import { Icon } from "../../components/Icon";
import { Notice } from "../../components/Notice";
import { PrimaryButton } from "../../components/PrimaryButton";
import { MEAL_TYPES, type MealType, type Occasion, type PlanOccasion } from "../../data/types";
import { useTranslation } from "../../i18n";
import { font, tokens } from "../../theme";
import { addDays, pragueToday } from "./prague";
import { weekdayIndex } from "./week";

/** Occasions a meal can take: breakfast only breakfast_in_bed, lunch/dinner everything else, snacks none. */
export function occasionsFor(meal: MealType): Occasion[] {
  if (meal === "snack") return [];
  return (OCCASIONS as readonly Occasion[]).filter((o) => (o === "breakfast_in_bed") === (meal === "breakfast"));
}

/** Weekday (Monday-first) of day `day` of a plan generated now: day 0 is tomorrow in Prague. */
export function weekdayOfNewDay(day: number, now = new Date()): number {
  return weekdayIndex(addDays(pragueToday(now), 1 + day));
}

/**
 * "New menu for the week": optional occasions (day + meal + occasion, one per slot), then confirm.
 * `onConfirm` gets the list (possibly empty) for `generatePlan(occasions)`. `mealTypes` are the
 * household profile's (the server validates occasions against them); null while the profile loads,
 * which keeps the pickers disabled.
 */
export function NewMenuSheet({ visible, mealTypes, onConfirm, onClose, busy = false, offline = false, error }: {
  visible: boolean; mealTypes: readonly MealType[] | null; onConfirm: (occasions: PlanOccasion[]) => void; onClose: () => void;
  busy?: boolean; offline?: boolean; error?: string | null;
}) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const meals = useMemo(
    () => MEAL_TYPES.filter((m) => m !== "snack" && (mealTypes ?? []).includes(m)),
    [mealTypes],
  );
  const [day, setDay] = useState(0);
  const [meal, setMeal] = useState<MealType | null>(null);
  const [occasion, setOccasion] = useState<Occasion | null>(null);
  const [chosen, setChosen] = useState<PlanOccasion[]>([]);
  const activeMeal = meal && meals.includes(meal) ? meal : meals.includes("dinner") ? "dinner" : (meals[0] ?? null);

  useEffect(() => {
    if (!visible) {
      setDay(0);
      setMeal(null);
      setChosen([]);
      setOccasion(null);
    }
  }, [visible]);

  const pickMeal = (m: MealType) => {
    setMeal(m);
    if (occasion && !occasionsFor(m).includes(occasion)) setOccasion(null);
  };
  const add = () => {
    if (!activeMeal || !occasion) return;
    setChosen((list) => [
      ...list.filter((o) => !(o.day === day && o.meal === activeMeal)),
      { day, meal: activeMeal, occasion },
    ]);
  };
  const remove = (o: PlanOccasion) => setChosen((list) => list.filter((x) => x !== o));
  const weekday = (d: number) => t(`menu.weekdayShort.${weekdayOfNewDay(d)}`);

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityRole="button" accessibilityLabel={t("common.cancel")} />
        <View style={[styles.sheet, { paddingBottom: Math.max(24, insets.bottom + 12) }]} testID="new-menu-sheet">
          <View style={styles.handle} />
          <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
            <Text style={styles.title} accessibilityRole="header">{t("menu.newMenu.title")}</Text>
            <Text style={styles.text}>{t("menu.newMenu.text")}</Text>

            {mealTypes === null ? (
              <>
                <Text style={styles.label}>{t("menu.newMenu.day")}</Text>
                <ChipGroup>
                  {Array.from({ length: 7 }, (_, d) => (
                    <Chip key={d} testID={`occasion-day-${d}`} mode="radio" label={weekday(d)} selected={d === 0} disabled />
                  ))}
                </ChipGroup>
                <Text style={styles.note}>{t("common.loading")}</Text>
              </>
            ) : null}
            {meals.length > 0 ? (
              <>
                <Text style={styles.label}>{t("menu.newMenu.day")}</Text>
                <ChipGroup>
                  {Array.from({ length: 7 }, (_, d) => (
                    <Chip key={d} testID={`occasion-day-${d}`} mode="radio" label={weekday(d)} selected={day === d} onPress={() => setDay(d)} />
                  ))}
                </ChipGroup>
                <Text style={styles.label}>{t("menu.newMenu.meal")}</Text>
                <ChipGroup>
                  {meals.map((m) => (
                    <Chip key={m} testID={`occasion-meal-${m}`} mode="radio" label={t(`menu.mealTitle.${m}`)} selected={activeMeal === m} onPress={() => pickMeal(m)} />
                  ))}
                </ChipGroup>
                <Text style={styles.label}>{t("menu.newMenu.occasion")}</Text>
                <ChipGroup>
                  {(activeMeal ? occasionsFor(activeMeal) : []).map((o) => (
                    <Chip key={o} testID={`occasion-${o}`} mode="radio" tone="tomato" label={t(`menu.occasion.${o}`)} selected={occasion === o} onPress={() => setOccasion(o)} />
                  ))}
                </ChipGroup>
                <PrimaryButton testID="occasion-add" variant="secondary" label={t("menu.newMenu.add")} onPress={add} disabled={!occasion} />
              </>
            ) : null}

            {chosen.length > 0 ? (
              <>
                <Text style={styles.label}>{t("menu.newMenu.chosen")}</Text>
                <ChipGroup>
                  {chosen.map((o) => {
                    const label = t("menu.newMenu.item", {
                      weekday: weekday(o.day), meal: t(`menu.meal.${o.meal}`), occasion: t(`menu.occasion.${o.occasion}`),
                    });
                    return (
                      <Chip
                        key={`${o.day}-${o.meal}`}
                        mode="button"
                        selected
                        label={label}
                        accessibilityLabel={t("common.remove", { label })}
                        trailing={<Icon name="close" color={tokens.oliveDark} size={16} />}
                        onPress={() => remove(o)}
                      />
                    );
                  })}
                </ChipGroup>
              </>
            ) : null}

            <Text style={styles.note}>{t("menu.newMenu.replaceNote")}</Text>
            {offline ? <Notice text={t("menu.offlineGenerate")} /> : null}
            {error ? <Notice tone="warning" text={error} /> : null}
          </ScrollView>
          <View style={styles.footer}>
            <PrimaryButton
              testID="new-menu-confirm"
              label={t("menu.newMenu.confirm")}
              onPress={() => onConfirm(chosen)}
              busy={busy}
              disabled={offline}
            />
            <PrimaryButton variant="ghost" label={t("common.cancel")} onPress={onClose} />
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(29, 38, 24, 0.35)" },
  sheet: { backgroundColor: tokens.bg, borderTopLeftRadius: 27, borderTopRightRadius: 27, maxHeight: "88%", paddingTop: 10 },
  handle: { alignSelf: "center", width: 40, height: 5, borderRadius: 3, backgroundColor: tokens.line, marginBottom: 6 },
  content: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 12, gap: 12 },
  title: { fontFamily: font.headingBold, fontSize: 22, lineHeight: 26, color: tokens.ink },
  text: { fontFamily: font.body, fontSize: 15, lineHeight: 21, color: tokens.muted },
  label: { fontFamily: font.bodyExtraBold, fontSize: 13, letterSpacing: 0.8, textTransform: "uppercase", color: tokens.muted, marginTop: 4 },
  note: { fontFamily: font.body, fontSize: 13, color: tokens.muted },
  footer: { paddingHorizontal: 20, paddingTop: 8, gap: 4 },
});
