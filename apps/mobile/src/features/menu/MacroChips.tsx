import { StyleSheet, Text, View } from "react-native";

import type { TFunction } from "i18next";

import { useTranslation } from "../../i18n";
import { font, tokens } from "../../theme";

export type MacroValues = { protein: number; fat: number; carbs: number; kcal: number };

/**
 * The macro chip texts with the names spelled out: «Белки 24 г», «Жиры 14 г», «Углеводы 46 г»,
 * «410 ккал» (`common.macros.*`), values rounded. Shared by the menu, recipe and today screens.
 */
export function macroTexts(t: TFunction, macros: MacroValues): Record<keyof MacroValues, string> {
  const grams = (key: "protein" | "fat" | "carbs") =>
    t("common.macros.grams", { label: t(`common.macros.${key}`), value: Math.round(macros[key]) });
  return {
    protein: grams("protein"),
    fat: grams("fat"),
    carbs: grams("carbs"),
    kcal: t("common.macros.energy", { label: t("common.macros.kcal"), value: Math.round(macros.kcal) }),
  };
}

/**
 * The two chips floating around the hero plate (`D-Home`): protein top-left on white, kcal
 * bottom-right on olive. Without macros (a product lacks nutrition) the same spots
 * show the cooking time and the servings. Positioned absolutely inside the hero.
 */
export function MacroChips({ macros, minutes, servings }: {
  macros: MacroValues | null; minutes: number | null; servings: number | null;
}) {
  const { t } = useTranslation();
  const texts = macros ? macroTexts(t, macros) : null;
  const first = texts ? texts.protein : minutes != null ? t("menu.info.minutes", { count: minutes }) : null;
  const second = texts ? texts.kcal : servings != null ? t("menu.info.servings", { count: servings }) : null;
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none" testID="macro-chips">
      {first ? <Text style={[styles.chip, styles.light]}>{first}</Text> : null}
      {second ? <Text style={[styles.chip, styles.dark]}>{second}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  chip: {
    position: "absolute",
    fontFamily: font.bodyExtraBold,
    fontSize: 12,
    lineHeight: 16,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 12,
    overflow: "hidden",
  },
  light: { top: 34, left: 48, backgroundColor: tokens.bg, color: tokens.ink, boxShadow: "0px 4px 12px rgba(0, 0, 0, 0.08)" },
  dark: { bottom: 40, right: 46, backgroundColor: tokens.olive, color: tokens.bg },
});
