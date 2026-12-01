import { StyleSheet, Text, View } from "react-native";

import { font, tokens } from "../theme";

/** The `D-List` progress bar: 10 high, olive on olive-soft, with an optional muted label above. */
export function ProgressBar({ value, label, testID }: { value: number; label?: string; testID?: string }) {
  const pct = Math.round(Math.min(1, Math.max(0, value)) * 100);
  return (
    <View testID={testID} style={styles.wrap}>
      {label ? <Text style={styles.label}>{label}</Text> : null}
      <View
        style={styles.track}
        accessibilityRole="progressbar"
        accessibilityLabel={label}
        accessibilityValue={{ min: 0, max: 100, now: pct }}
      >
        <View style={[styles.fill, { width: `${pct}%` }]} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 8 },
  label: { fontFamily: font.bodyExtraBold, fontSize: 13, color: tokens.muted },
  track: { height: 10, borderRadius: 5, backgroundColor: tokens.oliveSoft, overflow: "hidden" },
  fill: { height: 10, borderRadius: 5, backgroundColor: tokens.olive },
});
