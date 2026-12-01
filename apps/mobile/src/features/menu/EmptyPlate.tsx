import { type StyleProp, StyleSheet, View, type ViewStyle } from "react-native";

import { tokens } from "../../theme";

/**
 * A drawn plate: a white rim around a food-coloured centre (`food`, a recipe without a photo, as in
 * `D-Home`) or a pale centre with a thin ring (`empty`, nothing planned).
 */
export function EmptyPlate({ size, variant = "empty", testID, style }: {
  size: number; variant?: "food" | "empty"; testID?: string; style?: StyleProp<ViewStyle>;
}) {
  const inner = Math.round(size * 0.865);
  return (
    <View
      testID={testID}
      style={[styles.rim, { width: size, height: size, borderRadius: size / 2 }, style]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <View
        style={[
          { width: inner, height: inner, borderRadius: inner / 2 },
          variant === "food" ? styles.food : [styles.empty, { borderWidth: Math.max(1, size / 120) }],
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  rim: { backgroundColor: tokens.bg, alignItems: "center", justifyContent: "center" },
  food: { backgroundColor: tokens.plateFood },
  empty: { backgroundColor: "#FAFBF7", borderColor: tokens.line, borderStyle: "dashed" },
});
