import { type ComponentRef, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";

import { font, tokens } from "../../theme";

/** Keep only what a code may contain: digits, or (for family codes) A–Z and 0–9 in upper case. */
export function sanitizeCode(raw: string, kind: "digits" | "alnum", length: number): string {
  const clean = kind === "digits" ? raw.replace(/\D/g, "") : raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return clean.slice(0, length);
}

export type CodeInputProps = {
  value: string;
  onChange: (code: string) => void;
  /** Called once the last cell is filled. */
  onComplete?: (code: string) => void;
  length: number;
  kind?: "digits" | "alnum";
  accessibilityLabel: string;
  autoFocus?: boolean;
  testID?: string;
};

/**
 * One cell per character (grey `chip` cells, the current one outlined in olive), backed by a single
 * transparent TextInput laid over the cells so paste, autofill (`oneTimeCode`) and the keyboard work.
 */
export function CodeInput({ value, onChange, onComplete, length, kind = "digits", accessibilityLabel, autoFocus, testID }: CodeInputProps) {
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const [focused, setFocused] = useState(false);
  const cells = Array.from({ length }, (_, i) => value[i] ?? "");
  const current = Math.min(value.length, length - 1);

  const change = (raw: string) => {
    const code = sanitizeCode(raw, kind, length);
    onChange(code);
    if (code.length === length && code !== value) onComplete?.(code);
  };

  return (
    <Pressable onPress={() => input.current?.focus()} style={styles.wrap} accessible={false}>
      <View style={styles.row} pointerEvents="none">
        {cells.map((c, i) => (
          <View
            key={i}
            style={[
              styles.cell,
              length > 6 && styles.cellNarrow,
              c !== "" && styles.cellFilled,
              focused && i === current && styles.cellActive,
            ]}
          >
            <Text style={[styles.char, length > 6 && styles.charNarrow]}>{c}</Text>
          </View>
        ))}
      </View>
      <TextInput
        ref={input}
        testID={testID}
        value={value}
        onChangeText={change}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        autoFocus={autoFocus}
        accessibilityLabel={accessibilityLabel}
        keyboardType={kind === "digits" ? "number-pad" : "default"}
        autoCapitalize={kind === "digits" ? "none" : "characters"}
        autoCorrect={false}
        autoComplete={kind === "digits" ? "one-time-code" : "off"}
        textContentType={kind === "digits" ? "oneTimeCode" : "none"}
        maxLength={length + 4}
        caretHidden
        style={styles.input}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: { position: "relative" },
  row: { flexDirection: "row", gap: 8 },
  cell: {
    flex: 1,
    height: 58,
    borderRadius: 16,
    backgroundColor: tokens.chip,
    borderWidth: 2,
    borderColor: tokens.chip,
    alignItems: "center",
    justifyContent: "center",
  },
  cellNarrow: { height: 52, borderRadius: 14 },
  cellFilled: { backgroundColor: tokens.bg, borderColor: tokens.line },
  cellActive: { borderColor: tokens.olive, backgroundColor: tokens.bg },
  char: { fontFamily: font.headingBold, fontSize: 22, color: tokens.ink },
  charNarrow: { fontSize: 18 },
  input: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    opacity: 0.02,
    color: "transparent",
    fontSize: 1,
    outlineStyle: "none",
  } as object,
});
