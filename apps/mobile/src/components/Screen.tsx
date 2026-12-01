import type { ReactNode } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { tokens } from "../theme";

/**
 * A full screen in the mockups' frame: 20 px sides, 52 px from the top (or the status bar + 12),
 * scrolling content with a 14 px gap and an optional footer pinned above the home indicator
 * (`D-Recipe`: 12 / 20 / 34).
 */
export function Screen({ children, footer, scroll = true, testID }: {
  children: ReactNode; footer?: ReactNode; scroll?: boolean; testID?: string;
}) {
  const insets = useSafeAreaInsets();
  const top = Math.max(52, insets.top + 12);
  const body = scroll ? (
    <ScrollView
      style={styles.flex}
      contentContainerStyle={[styles.content, { paddingTop: top }]}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
    >
      {children}
    </ScrollView>
  ) : (
    <View style={[styles.flex, styles.content, { paddingTop: top }]}>{children}</View>
  );
  return (
    <KeyboardAvoidingView testID={testID} style={styles.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      {body}
      {footer ? <View style={[styles.footer, { paddingBottom: Math.max(34, insets.bottom + 12) }]}>{footer}</View> : null}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: tokens.bg },
  flex: { flex: 1 },
  content: { paddingHorizontal: 20, paddingBottom: 24, gap: 14 },
  footer: { paddingTop: 12, paddingHorizontal: 20, gap: 10, backgroundColor: tokens.bg },
});
