import { ActivityIndicator, Pressable, type StyleProp, StyleSheet, Text, type ViewStyle } from "react-native";

import { font, radius, tokens } from "../theme";

export type PrimaryButtonProps = {
  label: string;
  onPress: () => void;
  /** primary: olive fill. secondary: white with an olive outline. ghost: text only. */
  variant?: "primary" | "secondary" | "ghost";
  /** Shows a spinner and ignores presses. */
  busy?: boolean;
  disabled?: boolean;
  testID?: string;
  style?: StyleProp<ViewStyle>;
};

/** The variant D action button: 54 high, radius 27, Manrope 800 15 (`D-Recipe` footer). */
export function PrimaryButton({ label, onPress, variant = "primary", busy = false, disabled = false, testID, style }: PrimaryButtonProps) {
  const inactive = busy || disabled;
  const v = VARIANTS[variant];
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: inactive, busy }}
      disabled={inactive}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        v.button,
        pressed && { backgroundColor: v.pressed },
        disabled && !busy && { opacity: 0.45 },
        style,
      ]}
    >
      {busy ? <ActivityIndicator color={v.text.color} /> : <Text style={[styles.label, v.text]}>{label}</Text>}
    </Pressable>
  );
}

const VARIANTS = {
  primary: { button: { backgroundColor: tokens.olive }, text: { color: tokens.bg }, pressed: tokens.oliveDark },
  secondary: {
    button: { backgroundColor: tokens.bg, borderWidth: 2, borderColor: tokens.olive },
    text: { color: tokens.oliveDark },
    pressed: tokens.oliveSoft,
  },
  ghost: { button: { backgroundColor: "transparent" }, text: { color: tokens.oliveDark }, pressed: tokens.oliveSoft },
} as const;

const styles = StyleSheet.create({
  button: {
    height: 54,
    borderRadius: radius.lg,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 20,
  },
  label: { fontFamily: font.bodyExtraBold, fontSize: 15 },
});
