import { Pressable, StyleSheet, Text, View } from "react-native";

import { Icon } from "../../components/Icon";
import { font, tokens } from "../../theme";

/** A tappable settings row: label, optional hint, chevron. Rows are separated by a `line` rule. */
export function ListRow({ label, hint, onPress, testID, first = false }: {
  label: string; hint?: string; onPress: () => void; testID?: string; first?: boolean;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      onPress={onPress}
      style={({ pressed }) => [styles.row, !first && styles.rule, pressed && { backgroundColor: tokens.chip }]}
    >
      <View style={styles.texts}>
        <Text style={styles.label}>{label}</Text>
        {hint ? <Text style={styles.hint}>{hint}</Text> : null}
      </View>
      <View style={styles.chevron}>
        <Icon name="back" color={tokens.muted} size={18} />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 56, paddingVertical: 10, paddingHorizontal: 16 },
  rule: { borderTopWidth: 1, borderTopColor: tokens.line },
  texts: { flex: 1, gap: 2 },
  label: { fontFamily: font.bodyBold, fontSize: 16, color: tokens.ink },
  hint: { fontFamily: font.body, fontSize: 13, lineHeight: 18, color: tokens.muted },
  chevron: { transform: [{ rotate: "180deg" }] },
});
