import { StyleSheet, Text, View } from "react-native";

import { PrimaryButton } from "../../components/PrimaryButton";
import { useTranslation } from "../../i18n";
import { font, radius, tokens } from "../../theme";

/** «Блюдо заменено · Вернуть», shown for a few seconds after a reroll. */
export function UndoBar({ onUndo, busy }: { onUndo: () => void; busy?: boolean }) {
  const { t } = useTranslation();
  return (
    <View style={styles.bar} accessibilityLiveRegion="polite" testID="today-undo-bar">
      <Text style={styles.text}>{t("today.undo.text")}</Text>
      <PrimaryButton testID="today-undo" variant="ghost" label={t("today.undo.action")} onPress={onUndo} busy={busy} style={styles.button} />
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    backgroundColor: tokens.oliveSoft,
    borderRadius: radius.sm,
    paddingLeft: 16,
    paddingRight: 4,
    minHeight: 52,
  },
  text: { fontFamily: font.bodySemiBold, fontSize: 14, color: tokens.ink, flexShrink: 1 },
  button: { minWidth: 96 },
});
