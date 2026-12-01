import type { TFunction } from "i18next";
import { StyleSheet, Text, View } from "react-native";

import type { PlanDto } from "../../data/types";
import { useTranslation } from "../../i18n";
import { font, tokens } from "../../theme";
import { type FlatSlot, weekdayIndex } from "./week";

/**
 * Under the hero plate: the dish name and the slot's label ("Cook", "Leftovers from Mon dinner",
 * "Quick"), or, for an empty slot, "Empty plate" and a hint.
 */
export function SlotCaption({ plan, slot }: { plan: PlanDto; slot: FlatSlot }) {
  const { t } = useTranslation();
  if (slot.kind === "empty" || !slot.recipeId) {
    return (
      <View style={styles.wrap}>
        <Text style={styles.name} testID="hero-title">{t("menu.emptySlot.title")}</Text>
        <Text style={styles.sub}>{t("menu.emptySlot.hint")}</Text>
      </View>
    );
  }
  const name = slot.recipe?.name ?? t("menu.recipeLoading");
  return (
    <View style={styles.wrap}>
      <Text style={styles.name} testID="hero-title" numberOfLines={2}>{name}</Text>
      <Text style={styles.sub}>
        <Text testID="hero-label" style={slot.occasion ? styles.occasion : undefined}>{slotLabel(t, plan, slot)}</Text>
        {` · ${t("menu.hero.swipe")}`}
      </Text>
    </View>
  );
}


export function slotLabel(t: TFunction, plan: PlanDto, slot: FlatSlot): string {
  const occasion = slot.occasion ? ` · ${t(`menu.occasion.${slot.occasion}`)}` : "";
  switch (slot.kind) {
    case "leftover": {
      const cook = slot.cookOf;
      const date = cook ? plan.days.find((d) => d.day === cook.day)?.date : undefined;
      if (!cook || !date) return t("menu.label.leftoverPlain");
      return t("menu.label.leftover", {
        weekday: t(`menu.weekdayShort.${weekdayIndex(date)}`),
        meal: t(`menu.mealGen.${cook.meal}`),
      });
    }
    case "quick":
      return t("menu.label.quick") + occasion;
    default:
      return t("menu.label.cook") + occasion;
  }
}

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: 20, gap: 4, alignItems: "center" },
  name: { fontFamily: font.bodyExtraBold, fontSize: 20, lineHeight: 26, color: tokens.ink, textAlign: "center" },
  sub: { fontFamily: font.body, fontSize: 13, lineHeight: 18, color: tokens.muted, textAlign: "center" },
  occasion: { fontFamily: font.bodyExtraBold, color: tokens.tomatoInk },
});
