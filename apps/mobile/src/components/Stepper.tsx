import { Pressable, StyleSheet, Text, View } from "react-native";

import { useTranslation } from "../i18n";
import { font, tokens } from "../theme";
import { Icon } from "./Icon";

export type StepperProps = {
  label: string;
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  /** Secondary line under the label. */
  hint?: string;
  formatValue?: (value: number) => string;
  /** Prefix for `-minus`, `-plus` and `-value` test ids. */
  testID?: string;
};

/** A labelled number with round − / + buttons (44 px; − grey, + olive). The ends disable at min/max. */
export function Stepper({ label, value, onChange, min = 0, max = Number.MAX_SAFE_INTEGER, step = 1, hint, formatValue, testID }: StepperProps) {
  const { t } = useTranslation();
  const canDec = value - step >= min;
  const canInc = value + step <= max;
  const text = formatValue ? formatValue(value) : String(value);
  return (
    <View style={styles.row} testID={testID}>
      <View style={styles.labels}>
        <Text style={styles.label}>{label}</Text>
        {hint ? <Text style={styles.hint}>{hint}</Text> : null}
      </View>
      <View style={styles.controls} accessibilityRole="adjustable" accessibilityLabel={label} accessibilityValue={{ text }}>
        <Pressable
          testID={testID && `${testID}-minus`}
          accessibilityRole="button"
          accessibilityLabel={t("common.decrease", { label })}
          accessibilityState={{ disabled: !canDec }}
          disabled={!canDec}
          hitSlop={6}
          onPress={() => onChange(value - step)}
          style={[styles.btn, styles.minus, !canDec && styles.off]}
        >
          <Icon name="minus" color={tokens.ink} size={18} strokeWidth={2.6} />
        </Pressable>
        <Text testID={testID && `${testID}-value`} style={styles.value} numberOfLines={1}>
          {text}
        </Text>
        <Pressable
          testID={testID && `${testID}-plus`}
          accessibilityRole="button"
          accessibilityLabel={t("common.increase", { label })}
          accessibilityState={{ disabled: !canInc }}
          disabled={!canInc}
          hitSlop={6}
          onPress={() => onChange(value + step)}
          style={[styles.btn, styles.plus, !canInc && styles.off]}
        >
          <Icon name="plus" color={tokens.bg} size={18} strokeWidth={2.6} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 56 },
  labels: { flex: 1, gap: 2 },
  label: { fontFamily: font.bodyBold, fontSize: 16, color: tokens.ink },
  hint: { fontFamily: font.body, fontSize: 13, color: tokens.muted },
  controls: { flexDirection: "row", alignItems: "center", gap: 6 },
  btn: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  minus: { backgroundColor: tokens.chip },
  plus: { backgroundColor: tokens.olive },
  off: { opacity: 0.35 },
  value: { fontFamily: font.bodyExtraBold, fontSize: 17, color: tokens.ink, minWidth: 40, textAlign: "center" },
});
