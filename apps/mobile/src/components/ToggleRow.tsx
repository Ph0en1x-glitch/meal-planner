import { StyleSheet, Switch, Text, View } from "react-native";

import { font, tokens } from "../theme";

/** A labelled on/off switch in olive. */
export function ToggleRow({ label, hint, value, onValueChange, testID }: {
  label: string; hint?: string; value: boolean; onValueChange: (v: boolean) => void; testID?: string;
}) {
  return (
    <View style={styles.row}>
      <View style={styles.labels}>
        <Text style={styles.label}>{label}</Text>
        {hint ? <Text style={styles.hint}>{hint}</Text> : null}
      </View>
      <Switch
        testID={testID}
        accessibilityLabel={label}
        value={value}
        onValueChange={onValueChange}
        trackColor={{ false: tokens.line, true: tokens.olive }}
        thumbColor={tokens.bg}
        ios_backgroundColor={tokens.line}
        {...({ activeThumbColor: tokens.bg } as object)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 56 },
  labels: { flex: 1, gap: 2 },
  label: { fontFamily: font.bodyBold, fontSize: 16, color: tokens.ink },
  hint: { fontFamily: font.body, fontSize: 13, color: tokens.muted },
});
