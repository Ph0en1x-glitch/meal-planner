import { useEffect, useState } from "react";
import { Modal, Pressable, StyleSheet, Text, View } from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { PrimaryButton } from "../../components/PrimaryButton";
import { useTranslation } from "../../i18n";
import { font, radius, tokens } from "../../theme";
import { AskDemo, DownDemo, ListDemo, SwipeDemo, TapDemo } from "./demos";
import type { HowtoMode } from "./howtoFlag";

type Step = { key: string; Demo: (p: { a11y: string }) => React.ReactElement };

/** The screens of each mode's tutorial; texts are `howto.<mode>.<key>.{title,text,a11y}`. */
export const HOWTO_STEPS: Record<HowtoMode, Step[]> = {
  week: [
    { key: "swipe", Demo: SwipeDemo },
    { key: "tap", Demo: TapDemo },
    { key: "down", Demo: (p) => <DownDemo {...p} finale="undo" /> },
    { key: "list", Demo: ListDemo },
  ],
  today: [
    { key: "ask", Demo: AskDemo },
    { key: "plate", Demo: (p) => <DownDemo {...p} finale="tap" /> },
  ],
};

/**
 * «Как пользоваться»: a translucent overlay over the screen with a card of looping gesture demos,
 * progress dots, «Пропустить» and «Далее» («Начать» on the last screen). `onClose` runs on skip, on
 * start and on the system back; the caller remembers the tutorial as seen.
 */
export function HowtoOverlay({ mode, visible, onClose }: { mode: HowtoMode; visible: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const steps = HOWTO_STEPS[mode];
  const [index, setIndex] = useState(0);
  useEffect(() => {
    if (visible) setIndex(0);
  }, [visible, mode]);

  const i = Math.min(index, steps.length - 1);
  const step = steps[i]!;
  const last = i === steps.length - 1;
  const base = `howto.${mode}.${step.key}`;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={[styles.backdrop, { paddingBottom: Math.max(16, insets.bottom + 8), paddingTop: Math.max(24, insets.top + 8) }]} testID="howto-overlay">
        <View style={styles.card} accessibilityViewIsModal>
          <View style={styles.top}>
            <View
              style={styles.dots}
              accessible
              accessibilityLabel={t("howto.progress", { step: i + 1, count: steps.length })}
              testID="howto-progress"
            >
              {steps.map((s, k) => (
                <View key={s.key} style={[styles.dot, k === i && styles.dotOn]} />
              ))}
            </View>
            {!last ? (
              <Pressable testID="howto-skip" accessibilityRole="button" onPress={onClose} hitSlop={12}>
                <Text style={styles.skip}>{t("howto.skip")}</Text>
              </Pressable>
            ) : null}
          </View>
          <Animated.View key={`${mode}-${step.key}`} entering={FadeIn.duration(220)} style={styles.body} testID={`howto-step-${step.key}`}>
            <step.Demo a11y={t(`${base}.a11y`)} />
            <Text style={styles.title} accessibilityRole="header">{t(`${base}.title`)}</Text>
            <Text style={styles.text}>{t(`${base}.text`)}</Text>
          </Animated.View>
          <PrimaryButton
            testID={last ? "howto-start" : "howto-next"}
            label={t(last ? "howto.start" : "howto.next")}
            onPress={() => (last ? onClose() : setIndex(i + 1))}
          />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: "flex-end", paddingHorizontal: 16, backgroundColor: "rgba(29, 38, 24, 0.55)" },
  card: {
    backgroundColor: tokens.bg,
    borderRadius: radius.lg,
    padding: 20,
    gap: 16,
    boxShadow: "0px 18px 40px rgba(0, 0, 0, 0.22)",
  },
  top: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 24 },
  dots: { flexDirection: "row", gap: 6, alignItems: "center" },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: tokens.line },
  dotOn: { width: 22, backgroundColor: tokens.olive },
  skip: { fontFamily: font.bodyExtraBold, fontSize: 14, color: tokens.muted },
  body: { gap: 10 },
  title: { fontFamily: font.headingBold, fontSize: 20, lineHeight: 25, color: tokens.ink, marginTop: 6 },
  text: { fontFamily: font.bodyMedium, fontSize: 15, lineHeight: 21, color: tokens.muted },
});
