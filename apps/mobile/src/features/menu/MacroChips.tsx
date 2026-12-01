import { StyleSheet, Text, View } from "react-native";

import { useTranslation } from "../../i18n";
import { font, tokens } from "../../theme";

export type MacroValues = { protein: number; fat: number; carbs: number; kcal: number };

/**
 * The two chips floating around the hero plate (`D-Home`): protein top-left on white, kcal
 * bottom-right on olive. Without macros (the catalog API does not return them yet) the same spots
 * show the cooking time and the servings. Positioned absolutely inside the hero.
 */
export function MacroChips({ macros, minutes, servings }: {
  macros: MacroValues | null; minutes: number | null; servings: number | null;
}) {
  const { t } = useTranslation();
  const first = macros ? t("menu.macros.protein", { value: Math.round(macros.protein) })
    : minutes != null ? t("menu.info.minutes", { count: minutes }) : null;
  const second = macros ? t("menu.macros.kcal", { value: Math.round(macros.kcal) })
    : servings != null ? t("menu.info.servings", { count: servings }) : null;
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
