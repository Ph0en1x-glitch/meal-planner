import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import type { NativeGesture } from "react-native-gesture-handler";

import { Card } from "../../components/Card";
import { Notice } from "../../components/Notice";
import { PrimaryButton } from "../../components/PrimaryButton";
import type { TodayMinutes } from "../../data/api/today";
import { ApiError } from "../../data/errors";
import { useLanguage, useTranslation } from "../../i18n";
import { formatCzk } from "../../lib/format";
import { font, tokens } from "../../theme";
import { useHowtoAuto } from "../howto/howtoFlag";
import { HowtoOverlay } from "../howto/HowtoOverlay";
import { EmptyPlate } from "../menu/EmptyPlate";
import { macroTexts } from "../menu/MacroChips";
import { usePragueToday } from "../menu/useToday";
import { pickDateLabel } from "./logic";
import { takeTodayQuestionsRequest } from "./menuMode";
import { TodayList } from "./TodayList";
import { TodayNotes } from "./TodayNotes";
import { TodayPlate } from "./TodayPlate";
import { TodayQuestions } from "./TodayQuestions";
import { useTodayRealtime } from "./useTodayList";
import { useTodayPick } from "./useTodayPick";

/**
 * The Меню tab in "Today" mode: one dish of the day for the household, its recipe a tap away, a
 * swipe down (or «Другое блюдо») for another, and its own shopping list below. Rendered inside the
 * menu's page ScrollView, whose gesture the plate blocks while it is dragged.
 */
export function TodayScreen({ scrollGesture = null }: { scrollGesture?: NativeGesture | null }) {
  const { t } = useTranslation();
  const lang = useLanguage();
  const router = useRouter();
  const today = usePragueToday();
  const pick = useTodayPick();
  useTodayRealtime();
  const [asking, setAsking] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  // «Как пользоваться» opens by itself the first time a user sees this mode; the questions sheet
  // (onboarding's "today" finish opens it) waits until it is closed: one modal at a time.
  // Not over the load error. `settled`: the questions also wait for the first answer, so a
  // requested sheet never opens under a tutorial that is about to appear.
  const settled = !pick.query.isPending;
  const howto = useHowtoAuto("today", settled && !pick.query.isError);

  // The offline hint of a blocked swipe goes once the connection is back.
  useEffect(() => {
    if (pick.online) setHint(null);
  }, [pick.online]);

  // Onboarding's «Что приготовить сегодня» lands here with the questions open.
  useEffect(() => {
    if (takeTodayQuestionsRequest()) setAsking(true);
  }, []);

  const ask = () => {
    pick.resetPick();
    setAsking(true);
  };
  const dish = pick.pick;
  const questions = (
    <>
      <HowtoOverlay mode="today" visible={howto.visible} onClose={howto.dismiss} />
      <TodayQuestions
        visible={asking && settled && howto.ready && !howto.visible}
        initial={dish ? { meal: dish.meal, maxMinutes: (dish.maxMinutes as TodayMinutes | null) ?? null, occasion: dish.occasion } : null}
        onConfirm={(answers) => {
          void pick.pickDish(answers).then(() => setAsking(false), () => {});
        }}
        onClose={() => setAsking(false)}
        busy={pick.picking}
        offline={!pick.online}
        error={pick.pickError}
      />
    </>
  );

  if (pick.query.isPending) {
    return (
      <View style={styles.center} testID="today-loading">
        <ActivityIndicator color={tokens.olive} />
        <Text style={styles.muted}>{t("common.loading")}</Text>
        {questions}
      </View>
    );
  }
  if (pick.query.isError && !dish) {
    const offline = pick.query.error instanceof ApiError && (pick.query.error.code === "offline" || pick.query.error.code === "network");
    return (
      <View style={styles.pad}>
        <Notice tone="warning" text={t(offline ? "today.errors.loadOffline" : "today.errors.load")} />
        <PrimaryButton variant="secondary" label={t("common.retry")} onPress={() => void pick.query.refetch()} />
        {questions}
      </View>
    );
  }
  if (!dish) {
    return (
      <View style={styles.pad}>
        <Text style={styles.headline} accessibilityRole="header">{t("today.empty.title")}</Text>
        <Card tone="olive" testID="today-empty" style={styles.invite}>
          <EmptyPlate size={120} variant="food" style={styles.invitePlate} />
          <Text style={styles.inviteText}>{t("today.empty.text")}</Text>
          <PrimaryButton testID="today-start" label={t("today.empty.cta")} onPress={ask} disabled={!pick.online} />
          {!pick.online ? <Text style={styles.mutedSmall}>{t("today.errors.offline")}</Text> : null}
        </Card>
        {questions}
      </View>
    );
  }

  const recipe = pick.recipe;
  const name = recipe?.name
    ?? t(pick.recipesStatus === "loading" ? "menu.recipeLoading" : pick.recipesStatus === "error" ? "menu.recipeError" : "menu.recipeMissing");
  const caption = [
    recipe ? t("menu.info.minutes", { count: recipe.minutes }) : null,
    t("menu.info.servings", { count: dish.servings }),
    dish.shopping.totalCzk > 0 ? t("today.toBuy", { amount: formatCzk(dish.shopping.totalCzk) }) : t("today.allAtHome"),
  ].filter(Boolean).join(" · ");
  const message = hint ?? pick.message;
  const macros = recipe?.macros ? macroTexts(t, recipe.macros) : null;

  return (
    <>
      <View style={styles.pad}>
        {dish.pickedOn !== today ? (
          <Card tone="tomato" testID="today-stale" style={styles.stale}>
            <Text style={styles.staleText}>{t("today.stale.text", { date: pickDateLabel(dish.pickedOn, lang) })}</Text>
            <PrimaryButton testID="today-stale-pick" label={t("today.stale.cta")} onPress={ask} disabled={!pick.online} />
          </Card>
        ) : null}
        <Text style={styles.headline} accessibilityRole="header" testID="today-headline">{t(`today.headline.${dish.meal}`)}</Text>
        {dish.occasion ? (
          <View style={styles.pills}>
            <Text style={styles.pill}>{t(`menu.occasion.${dish.occasion}`)}</Text>
          </View>
        ) : null}
      </View>

      <TodayPlate
        recipeId={dish.recipeId}
        recipe={recipe}
        servings={dish.servings}
        canReroll={pick.canReroll}
        busy={pick.rerolling}
        onReroll={() => {
          setHint(null);
          pick.reroll();
        }}
        onRerollBlocked={() => setHint(pick.online ? null : t("today.errors.offline"))}
        onOpen={() => router.push("/recipe/today")}
        blockGesture={scrollGesture}
      />
      <View style={styles.caption}>
        <Text style={styles.name} testID="today-title" numberOfLines={2}>{name}</Text>
        <Text style={styles.sub} testID="today-caption">{caption}</Text>
        {macros ? (
          <Text style={styles.sub} testID="today-macros">
            {t("today.perServing", { macros: [macros.protein, macros.fat, macros.carbs, macros.kcal].join(" · ") })}
          </Text>
        ) : null}
        <Text style={styles.sub}>{t("today.plate.swipe")}</Text>
      </View>

      <View style={[styles.pad, styles.lower]}>
        {message ? <Text style={styles.message} testID="today-message" accessibilityLiveRegion="polite">{message}</Text> : null}
        <View style={styles.buttons}>
          <PrimaryButton
            testID="today-reroll"
            variant="secondary"
            label={t("today.reroll")}
            onPress={() => {
              setHint(null);
              pick.reroll();
            }}
            busy={pick.rerolling}
            disabled={!pick.canReroll}
            style={styles.button}
          />
          <PrimaryButton testID="today-again" variant="ghost" label={t("today.again")} onPress={ask} disabled={!pick.online} style={styles.again} />
        </View>
        <TodayNotes pick={dish} />
        <TodayList />
      </View>
      {questions}
    </>
  );
}

const styles = StyleSheet.create({
  pad: { paddingHorizontal: 20, gap: 14 },
  lower: { paddingTop: 18 },
  center: { alignItems: "center", justifyContent: "center", gap: 10, paddingVertical: 120 },
  muted: { fontFamily: font.body, fontSize: 15, color: tokens.muted },
  mutedSmall: { fontFamily: font.body, fontSize: 13, color: tokens.muted, textAlign: "center" },
  headline: { fontFamily: font.headingBold, fontSize: 25, lineHeight: 29, color: tokens.ink, marginTop: 14 },
  pills: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  pill: {
    fontFamily: font.bodyExtraBold,
    fontSize: 13,
    lineHeight: 17,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 14,
    overflow: "hidden",
    backgroundColor: tokens.tomatoSoft,
    color: tokens.tomatoInk,
  },
  invite: { alignItems: "stretch", gap: 14, paddingVertical: 22 },
  invitePlate: { alignSelf: "center", boxShadow: "0px 14px 30px rgba(40, 60, 20, 0.12)" },
  inviteText: { fontFamily: font.bodyMedium, fontSize: 15, lineHeight: 21, color: tokens.oliveDark, textAlign: "center" },
  stale: { marginTop: 14, gap: 10 },
  staleText: { fontFamily: font.bodySemiBold, fontSize: 14, lineHeight: 20, color: tokens.tomatoInk },
  caption: { paddingHorizontal: 20, gap: 4, alignItems: "center" },
  name: { fontFamily: font.bodyExtraBold, fontSize: 20, lineHeight: 26, color: tokens.ink, textAlign: "center" },
  sub: { fontFamily: font.body, fontSize: 13, lineHeight: 18, color: tokens.muted, textAlign: "center" },
  message: { fontFamily: font.bodySemiBold, fontSize: 13, lineHeight: 18, color: tokens.muted, textAlign: "center" },
  buttons: { flexDirection: "row", gap: 10 },
  button: { flex: 1 },
  again: { paddingHorizontal: 12 },
});
