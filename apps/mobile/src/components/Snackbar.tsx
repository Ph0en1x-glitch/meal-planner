import { Pressable, type StyleProp, StyleSheet, Text, View, type ViewStyle } from "react-native";

import { font, tokens } from "../theme";

/**
 * A dark toast pinned by its screen to the bottom, above the tab bar: a short message and an
 * optional action («Вернуть»). Used by the week's swipe-down replace and the dish of the day's reroll.
 */
export function Snackbar({ text, actionLabel, onAction, actionDisabled, testID, actionTestID, style }: {
  text: string; actionLabel?: string; onAction?: () => void; actionDisabled?: boolean; testID?: string; actionTestID?: string;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[styles.bar, style]} testID={testID} accessibilityLiveRegion="polite" accessibilityRole="alert">
      <Text style={styles.text}>{text}</Text>
      {actionLabel && onAction ? (
        <Pressable testID={actionTestID} onPress={onAction} accessibilityRole="button" hitSlop={10} disabled={actionDisabled}>
          <Text style={[styles.action, actionDisabled && { opacity: 0.5 }]}>{actionLabel}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 16,
    backgroundColor: tokens.ink,
    boxShadow: "0px 8px 20px rgba(0, 0, 0, 0.18)",
  },
  text: { flexShrink: 1, fontFamily: font.bodySemiBold, fontSize: 14, lineHeight: 19, color: tokens.bg },
  action: { fontFamily: font.bodyExtraBold, fontSize: 14, lineHeight: 19, color: tokens.plateFood },
});

/** Where a screen pins its snackbar: over the content, just above the bottom edge (the tab bar). */
export const snackbarDock = { position: "absolute", left: 20, right: 20, bottom: 12, zIndex: 200 } as const;
