import { StyleSheet, TextInput, type TextInputProps, View } from "react-native";

import { font, radius, tokens } from "../theme";
import { Icon, type IconName } from "./Icon";

export type TextFieldProps = Omit<TextInputProps, "style" | "placeholderTextColor"> & { icon?: IconName };

/** A grey `chip` input, 50 high, radius 18, with an optional leading icon. */
export function TextField({ icon, accessibilityLabel, placeholder, ...rest }: TextFieldProps) {
  return (
    <View style={styles.wrap}>
      {icon ? <Icon name={icon} color={tokens.muted} size={20} /> : null}
      <TextInput
        {...rest}
        placeholder={placeholder}
        accessibilityLabel={accessibilityLabel ?? placeholder}
        placeholderTextColor={tokens.muted}
        style={styles.input}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    height: 50,
    borderRadius: radius.sm,
    backgroundColor: tokens.chip,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    gap: 10,
  },
  input: { flex: 1, height: 50, fontFamily: font.bodySemiBold, fontSize: 15, color: tokens.ink, outlineStyle: "none" } as object,
});
