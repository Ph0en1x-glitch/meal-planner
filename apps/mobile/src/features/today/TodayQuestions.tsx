import { useEffect, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Chip, ChipGroup } from "../../components/Chip";
import { Notice } from "../../components/Notice";
import { PrimaryButton } from "../../components/PrimaryButton";
import { type TodayAnswers, TODAY_MEALS, TODAY_MINUTES, type TodayMeal, type TodayMinutes } from "../../data/api/today";
import type { Occasion } from "../../data/types";
import { useTranslation } from "../../i18n";
import { font, tokens } from "../../theme";
import { defaultTodayMeal, occasionsForToday } from "./logic";

/**
 * The quick questions before a pick: the meal (by default the one of this Prague hour), the time
 * (up to 20 or 40 minutes, or any) and an optional occasion. The rest comes from the profile.
 * `initial` pre-fills the answers of the current pick ("Pick again").
 */
export function TodayQuestions({ visible, initial, onConfirm, onClose, busy = false, offline = false, error }: {
  visible: boolean; initial?: Partial<TodayAnswers> | null; onConfirm: (answers: Required<TodayAnswers>) => void;
  onClose: () => void; busy?: boolean; offline?: boolean; error?: string | null;
}) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [meal, setMeal] = useState<TodayMeal>(defaultTodayMeal());
  const [minutes, setMinutes] = useState<TodayMinutes | null>(null);
  const [occasion, setOccasion] = useState<Occasion | null>(null);

  // Every opening starts from the current pick's answers (the meal: this hour's, unless given).
  useEffect(() => {
    if (!visible) return;
    setMeal(initial?.meal ?? defaultTodayMeal());
    setMinutes(initial?.maxMinutes ?? null);
    setOccasion(initial?.occasion ?? null);
  }, [visible, initial?.meal, initial?.maxMinutes, initial?.occasion]);

  const pickMeal = (m: TodayMeal) => {
    setMeal(m);
    if (occasion && !occasionsForToday(m).includes(occasion)) setOccasion(null);
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityRole="button" accessibilityLabel={t("common.cancel")} />
        <View style={[styles.sheet, { paddingBottom: Math.max(24, insets.bottom + 12) }]} testID="today-questions">
          <View style={styles.handle} />
          <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
            <Text style={styles.title} accessibilityRole="header">{t("today.questions.title")}</Text>
            <Text style={styles.text}>{t("today.questions.text")}</Text>

            <Text style={styles.label}>{t("today.questions.meal")}</Text>
            <ChipGroup>
              {TODAY_MEALS.map((m) => (
                <Chip key={m} testID={`today-meal-${m}`} mode="radio" label={t(`menu.mealTitle.${m}`)} selected={meal === m} onPress={() => pickMeal(m)} />
              ))}
            </ChipGroup>

            <Text style={styles.label}>{t("today.questions.time")}</Text>
            <ChipGroup>
              {TODAY_MINUTES.map((m) => (
                <Chip key={m} testID={`today-time-${m}`} mode="radio" label={t("today.questions.upTo", { minutes: m })} selected={minutes === m} onPress={() => setMinutes(m)} />
              ))}
              <Chip testID="today-time-any" mode="radio" label={t("today.questions.anyTime")} selected={minutes === null} onPress={() => setMinutes(null)} />
            </ChipGroup>

            <Text style={styles.label}>{t("today.questions.occasion")}</Text>
            <ChipGroup>
              <Chip testID="today-occasion-none" mode="radio" label={t("today.questions.noOccasion")} selected={occasion === null} onPress={() => setOccasion(null)} />
              {occasionsForToday(meal).map((o) => (
                <Chip key={o} testID={`today-occasion-${o}`} mode="radio" tone="tomato" label={t(`menu.occasion.${o}`)} selected={occasion === o} onPress={() => setOccasion(o)} />
              ))}
            </ChipGroup>

            {offline ? <Notice text={t("today.errors.offline")} /> : null}
            {error ? <Notice tone="warning" text={error} /> : null}
          </ScrollView>
          <View style={styles.footer}>
            <PrimaryButton
              testID="today-confirm"
              label={t("today.questions.confirm")}
              onPress={() => onConfirm({ meal, maxMinutes: minutes, occasion })}
              busy={busy}
              disabled={offline}
            />
            <PrimaryButton variant="ghost" label={t("common.cancel")} onPress={onClose} />
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(29, 38, 24, 0.35)" },
  sheet: { backgroundColor: tokens.bg, borderTopLeftRadius: 27, borderTopRightRadius: 27, maxHeight: "88%", paddingTop: 10 },
  handle: { alignSelf: "center", width: 40, height: 5, borderRadius: 3, backgroundColor: tokens.line, marginBottom: 6 },
  content: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 12, gap: 12 },
  title: { fontFamily: font.headingBold, fontSize: 22, lineHeight: 26, color: tokens.ink },
  text: { fontFamily: font.body, fontSize: 15, lineHeight: 21, color: tokens.muted },
  label: { fontFamily: font.bodyExtraBold, fontSize: 13, letterSpacing: 0.8, textTransform: "uppercase", color: tokens.muted, marginTop: 4 },
  footer: { paddingHorizontal: 20, paddingTop: 8, gap: 4 },
});
