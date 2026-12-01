import type { ReactNode } from "react";
import { type StyleProp, StyleSheet, View, type ViewStyle } from "react-native";

import { radius, tokens } from "../theme";

export type CardTone = "outline" | "soft" | "olive" | "tomato";

/**
 * Surfaces from the mockups: outline (white, 1px `line` border, radius 22, `D-List` summary),
 * soft (grey `chip`, radius 18, `D-List` pantry strip), olive and tomato (soft fills, radius 20).
 */
export function Card({ children, tone = "outline", style, testID }: {
  children: ReactNode; tone?: CardTone; style?: StyleProp<ViewStyle>; testID?: string;
}) {
  return (
    <View testID={testID} style={[styles.base, styles[tone], style]}>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  base: { gap: 10 },
  outline: { borderWidth: 1, borderColor: tokens.line, borderRadius: radius.md, padding: 16, backgroundColor: tokens.bg },
  soft: { backgroundColor: tokens.chip, borderRadius: radius.sm, paddingVertical: 12, paddingHorizontal: 14 },
  olive: { backgroundColor: tokens.oliveSoft, borderRadius: 20, paddingVertical: 14, paddingHorizontal: 16 },
  tomato: { backgroundColor: tokens.tomatoSoft, borderRadius: 20, paddingVertical: 14, paddingHorizontal: 16 },
});
