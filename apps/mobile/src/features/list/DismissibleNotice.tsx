import { Pressable, StyleSheet, View } from "react-native";

import { Icon } from "../../components/Icon";
import { Notice } from "../../components/Notice";
import { tokens } from "../../theme";

/** The shared Notice with a close button beside it (`${testID}-dismiss`). */
export function DismissibleNotice({ text, tone = "warning", dismissLabel, onDismiss, testID }: {
  text: string; tone?: "info" | "warning"; dismissLabel: string; onDismiss: () => void; testID: string;
}) {
  return (
    <View style={styles.row} accessibilityLiveRegion="polite" accessibilityRole="alert">
      <View style={styles.notice}>
        <Notice tone={tone} text={text} testID={testID} />
      </View>
      <Pressable
        testID={`${testID}-dismiss`}
        accessibilityRole="button"
        accessibilityLabel={dismissLabel}
        hitSlop={8}
        onPress={onDismiss}
        style={styles.close}
      >
        <Icon name="close" color={tone === "warning" ? tokens.tomatoInk : tokens.muted} size={16} strokeWidth={2.6} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 6 },
  notice: { flex: 1 },
  close: { width: 44, height: 44, borderRadius: 22, backgroundColor: tokens.chip, alignItems: "center", justifyContent: "center" },
});
