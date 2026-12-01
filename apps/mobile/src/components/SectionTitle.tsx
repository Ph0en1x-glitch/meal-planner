import { StyleSheet, Text } from "react-native";

import { font, tokens } from "../theme";

/** Uppercase muted group heading (`D-List` department headings). */
export function SectionTitle({ children }: { children: string }) {
  return (
    <Text accessibilityRole="header" style={styles.title}>
      {children}
    </Text>
  );
}

const styles = StyleSheet.create({
  title: {
    fontFamily: font.bodyExtraBold,
    fontSize: 13,
    letterSpacing: 0.8,
    textTransform: "uppercase",
    color: tokens.muted,
    marginTop: 4,
  },
});
