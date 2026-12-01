import { StyleSheet, Text, View } from "react-native";

import { useTranslation } from "../../i18n";
import { font, tokens } from "../../theme";

/** The cooking steps, numbered in olive circles. */
export function StepList({ steps }: { steps: readonly string[] }) {
  const { t } = useTranslation();
  if (steps.length === 0) return <Text style={styles.empty}>{t("recipe.noSteps")}</Text>;
  return (
    <View style={styles.list} testID="step-list">
      {steps.map((step, i) => (
        <View key={i} style={styles.row}>
          <Text style={styles.number}>{i + 1}</Text>
          <Text style={styles.text}>{step}</Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: 14 },
  row: { flexDirection: "row", gap: 12, alignItems: "flex-start" },
  number: {
    width: 28,
    height: 28,
    borderRadius: 14,
    overflow: "hidden",
    backgroundColor: tokens.oliveSoft,
    color: tokens.oliveDark,
    fontFamily: font.bodyExtraBold,
    fontSize: 13,
    lineHeight: 28,
    textAlign: "center",
  },
  text: { flex: 1, fontFamily: font.body, fontSize: 15, lineHeight: 22, color: tokens.ink, paddingTop: 3 },
  empty: { fontFamily: font.body, fontSize: 15, color: tokens.muted },
});
