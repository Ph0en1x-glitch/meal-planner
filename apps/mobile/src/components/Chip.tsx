import type { ReactNode } from "react";
import { Pressable, type StyleProp, StyleSheet, Text, View, type ViewStyle } from "react-native";

import { font, tokens } from "../theme";
import { Icon } from "./Icon";

export type ChipTone = "olive" | "tomato";

export type ChipProps = {
  label: string;
  /** Selected (checked) state; shown with the tone's soft fill, border and a check mark. */
  selected?: boolean;
  onPress?: () => void;
  /** checkbox: multi-select (default). radio: one of a set. button: an action (e.g. remove). */
  mode?: "checkbox" | "radio" | "button";
  /** olive for choices, tomato for things to avoid (allergies). */
  tone?: ChipTone;
  /** Shown after the label instead of the check mark (e.g. a close icon on a removable chip). */
  trailing?: ReactNode;
  disabled?: boolean;
  testID?: string;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
};

const TONES = {
  olive: { bg: tokens.oliveSoft, border: tokens.olive, ink: tokens.oliveDark },
  tomato: { bg: tokens.tomatoSoft, border: tokens.tomato, ink: tokens.tomatoInk },
} as const;

/** A pill-shaped choice, 44 high: grey `chip` when off, the tone's soft colour with a border when on. */
export function Chip({
  label, selected = false, onPress, mode = "checkbox", tone = "olive", trailing, disabled, testID, accessibilityLabel, style,
}: ChipProps) {
  const c = TONES[tone];
  const checkable = mode !== "button";
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole={mode}
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={checkable ? { checked: selected, disabled } : { disabled }}
      hitSlop={4}
      style={({ pressed }) => [
        styles.chip,
        selected ? { backgroundColor: c.bg, borderColor: c.border } : null,
        pressed && { opacity: 0.75 },
        disabled && { opacity: 0.45 },
        style,
      ]}
    >
      {selected && checkable && !trailing ? <Icon name="check" color={c.ink} size={16} strokeWidth={2.6} /> : null}
      <Text style={[styles.label, selected && { color: c.ink }]} numberOfLines={1}>
        {label}
      </Text>
      {trailing ? <View>{trailing}</View> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chip: {
    minHeight: 44,
    paddingHorizontal: 16,
    borderRadius: 22,
    borderWidth: 2,
    borderColor: "transparent",
    backgroundColor: tokens.chip,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flexShrink: 1,
  },
  label: { fontFamily: font.bodyExtraBold, fontSize: 15, color: tokens.ink, flexShrink: 1 },
});

/** Wrapping row of chips with the mockup's 8px gap. */
export function ChipGroup({ children, testID, style }: { children: ReactNode; testID?: string; style?: StyleProp<ViewStyle> }) {
  return (
    <View testID={testID} style={[{ flexDirection: "row", flexWrap: "wrap", gap: 8 }, style]}>
      {children}
    </View>
  );
}
