import { type ReactNode, useCallback, useRef, useState } from "react";
import { Modal, Pressable, StyleSheet, Text, View } from "react-native";

import { PrimaryButton } from "../../components/PrimaryButton";
import { useTranslation } from "../../i18n";
import { font, radius, tokens } from "../../theme";

export type ConfirmOptions = {
  title: string;
  body: string;
  confirmLabel: string;
  /** destructive: the confirm button is tomato (data will be deleted or replaced). */
  destructive?: boolean;
};

/**
 * An in-app confirm dialog (Alert.alert does nothing on web). `ask()` opens it and resolves to true
 * on confirm, false on cancel; render `dialog` once in the screen.
 */
export function useConfirm(): { dialog: ReactNode; ask: (o: ConfirmOptions) => Promise<boolean> } {
  const { t } = useTranslation();
  const [open, setOpen] = useState<ConfirmOptions | null>(null);
  const resolver = useRef<((ok: boolean) => void) | null>(null);

  const ask = useCallback(
    (o: ConfirmOptions) =>
      new Promise<boolean>((resolve) => {
        resolver.current?.(false);
        resolver.current = resolve;
        setOpen(o);
      }),
    [],
  );

  const close = (ok: boolean) => {
    resolver.current?.(ok);
    resolver.current = null;
    setOpen(null);
  };

  const dialog = (
    <Modal visible={open !== null} transparent animationType="fade" onRequestClose={() => close(false)}>
      <Pressable style={styles.backdrop} onPress={() => close(false)} accessibilityLabel={t("common.cancel")}>
        {open ? (
          <Pressable testID="confirm-dialog" style={styles.card} accessibilityRole="alert" onPress={() => {}}>
            <Text style={styles.title}>{open.title}</Text>
            <Text style={styles.body}>{open.body}</Text>
            <View style={styles.actions}>
              <PrimaryButton
                testID="confirm-ok"
                label={open.confirmLabel}
                onPress={() => close(true)}
                style={open.destructive ? styles.destructive : undefined}
              />
              <PrimaryButton testID="confirm-cancel" variant="ghost" label={t("common.cancel")} onPress={() => close(false)} />
            </View>
          </Pressable>
        ) : null}
      </Pressable>
    </Modal>
  );

  return { dialog, ask };
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(29, 38, 24, 0.45)", justifyContent: "center", padding: 20 },
  card: { backgroundColor: tokens.bg, borderRadius: radius.lg, padding: 22, gap: 10 },
  title: { fontFamily: font.headingBold, fontSize: 19, lineHeight: 24, color: tokens.ink },
  body: { fontFamily: font.body, fontSize: 15, lineHeight: 21, color: tokens.muted },
  actions: { gap: 4, marginTop: 8 },
  destructive: { backgroundColor: tokens.tomato },
});
