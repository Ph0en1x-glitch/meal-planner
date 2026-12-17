import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { GestureHandlerRootView, type NativeGesture, ScrollView } from "react-native-gesture-handler";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Card } from "../../components/Card";
import { MemberAvatars } from "../../components/MemberAvatars";
import { Notice } from "../../components/Notice";
import { PantryBanner, pantryNames } from "../../components/PantryBanner";
import { PrimaryButton } from "../../components/PrimaryButton";
import { Snackbar, snackbarDock } from "../../components/Snackbar";
import { listMembers } from "../../data/api/family";
import { getPantry } from "../../data/api/pantry";
import { generatePlan } from "../../data/api/plan";
import { getProfile } from "../../data/api/profile";
import { ApiError } from "../../data/errors";
import { useOnline } from "../../data/offlineQueue";
import { queryKeys } from "../../data/queryClient";
import type { HouseholdProfileRow, PlanDto, PlanOccasion } from "../../data/types";
import { useLanguage, useTranslation } from "../../i18n";
import { font, tokens } from "../../theme";
import { useHowtoAuto } from "../howto/howtoFlag";
import { HowtoOverlay } from "../howto/HowtoOverlay";
import { useMenuMode } from "../today/menuMode";
import { ModeSwitch } from "../today/ModeSwitch";
import { TodayScreen } from "../today/TodayScreen";
import { TodaySnackbar } from "../today/TodaySnackbar";
import { BudgetCard } from "./BudgetCard";
import { EmptyPlate } from "./EmptyPlate";
import { capitalize, longToday } from "./format";
import { NewMenuSheet } from "./NewMenuSheet";
import { PlateHero } from "./PlateHero";
import { SlotCaption } from "./SlotCaption";
import { type SwipeReplace, useSwipeReplace } from "./useSwipeReplace";
import { resetWeekSelection, useWeek, type Week } from "./useWeek";
import { Warnings } from "./Warnings";
import { weekdayIndex } from "./week";
import { WeekStrip } from "./WeekStrip";

/** Home: the week's menu (`D-Home`), or the dish of the day in the "Today" mode. */
export function MenuScreen() {
  const { t } = useTranslation();
  const lang = useLanguage();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const queryClient = useQueryClient();
  const online = useOnline();
  const week = useWeek();
  const members = useQuery({ queryKey: queryKeys.members(), queryFn: listMembers });
  const pantry = useQuery({ queryKey: queryKeys.pantry(), queryFn: getPantry });
  const profile = useQuery({ queryKey: queryKeys.profile(), queryFn: getProfile });
  const [sheetOpen, setSheetOpen] = useState(false);
  const [mode, setMode] = useMenuMode();
  const swipe = useSwipeReplace();
  // «Как пользоваться» opens by itself the first time a user sees their week.
  // Not while the new-menu sheet is open or sliding away (two modals at once).
  const sheetIdle = useSheetIdle(sheetOpen);
  const howto = useHowtoAuto("week", mode === "week" && !!week.plan && sheetIdle);
  // The page's scroll gesture, handed to the plate pan so a horizontal swipe blocks scrolling.
  const [scrollGesture, setScrollGesture] = useState<NativeGesture | null>(null);

  const generate = useMutation({
    mutationFn: (occasions: PlanOccasion[]) => generatePlan(occasions),
    onSuccess: (plan) => {
      resetWeekSelection();
      queryClient.setQueryData<PlanDto | null>(queryKeys.plan(), plan);
      void queryClient.invalidateQueries({ queryKey: ["shopping"] });
      setSheetOpen(false);
    },
  });
  const generateError = generate.error
    ? t(generate.error instanceof ApiError && (generate.error.code === "offline" || generate.error.code === "network")
      ? "menu.offlineGenerate" : "menu.generateError")
    : null;

  const header = (
    <View style={styles.topRow}>
      <Text style={styles.eyebrow}>{longToday(lang)}</Text>
      <MemberAvatars members={members.data ?? []} labelKey="menu.avatar.family" testID="family-avatars" />
    </View>
  );

  let body;
  if (mode === null) {
    body = null; // the remembered mode is being read
  } else if (mode === "today") {
    body = <TodayScreen scrollGesture={scrollGesture} />;
  } else if (week.isLoading) {
    body = (
      <View style={styles.center} testID="menu-loading">
        <ActivityIndicator color={tokens.olive} />
        <Text style={styles.muted}>{t("common.loading")}</Text>
      </View>
    );
  } else if (week.error && !week.plan) {
    body = (
      <View style={styles.pad}>
        <Notice tone="warning" text={t(week.error instanceof ApiError && week.error.code === "offline" ? "menu.loadOffline" : "menu.loadError")} />
        <PrimaryButton variant="secondary" label={t("common.retry")} onPress={week.refetch} />
      </View>
    );
  } else if (!week.plan) {
    body = (
      <View style={styles.pad}>
        <Text style={styles.headline} accessibilityRole="header">{t("menu.empty.title")}</Text>
        <Card tone="olive" testID="menu-empty" style={styles.invite}>
          <EmptyPlate size={120} variant="food" style={styles.invitePlate} />
          <Text style={styles.inviteText}>{t("menu.empty.text")}</Text>
          <PrimaryButton
            label={t("menu.empty.cta")}
            onPress={() => generate.mutate([])}
            busy={generate.isPending}
            disabled={!online}
          />
          {!online ? <Text style={styles.mutedSmall}>{t("menu.offlineGenerate")}</Text> : null}
          {generateError ? <Notice tone="warning" text={generateError} /> : null}
        </Card>
      </View>
    );
  } else {
    body = (
      <WeekBody
        week={week}
        plan={week.plan}
        profile={profile.data ?? null}
        pantry={pantry.data ? pantryNames(pantry.data, lang) : null}
        online={online}
        scrollGesture={scrollGesture}
        onOpen={(day, meal) => router.push(`/recipe/${day}/${meal}`)}
        swipe={swipe}
        onPantry={() => router.navigate("/pantry")}
        onNewMenu={() => {
          generate.reset();
          setSheetOpen(true);
        }}
      />
    );
  }

  return (
    <GestureHandlerRootView style={styles.screen}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: Math.max(52, insets.top + 12) }]}
        testID="menu-scroll"
        showsVerticalScrollIndicator={false}
        directionalLockEnabled
        onGestureUpdate_CAN_CAUSE_INFINITE_RERENDER={setScrollGesture}
      >
        <View style={styles.pad}>
          {header}
          <ModeSwitch mode={mode} onChange={setMode} />
        </View>
        {body}
      </ScrollView>
      {week.plan && mode === "week" ? (
        <NewMenuSheet
          visible={sheetOpen}
          mealTypes={profile.data?.meal_types ?? null}
          onConfirm={(occasions) => generate.mutate(occasions)}
          onClose={() => setSheetOpen(false)}
          busy={generate.isPending}
          offline={!online}
          error={generateError}
        />
      ) : null}
      {mode === "week" && swipe.toast ? (
        <Snackbar
          style={snackbarDock}
          testID={swipe.toast.kind === "undo" ? "swipe-undo" : "swipe-toast"}
          text={swipe.toast.text}
          actionLabel={swipe.toast.kind === "undo" ? t("menu.swipe.undo") : undefined}
          onAction={() => void swipe.undo()}
          actionDisabled={swipe.busy || !online}
        />
      ) : null}
      {mode === "today" ? <TodaySnackbar style={snackbarDock} /> : null}
      <HowtoOverlay mode="week" visible={howto.visible} onClose={howto.dismiss} />
    </GestureHandlerRootView>
  );
}

function WeekBody({ week, plan, profile, pantry, online, scrollGesture, onOpen, swipe, onPantry, onNewMenu }: {
  week: Week; plan: PlanDto; profile: HouseholdProfileRow | null; pantry: string[] | null; online: boolean;
  scrollGesture: NativeGesture | null;
  onOpen: (day: number, meal: string) => void; swipe: SwipeReplace; onPantry: () => void; onNewMenu: () => void;
}) {
  const { t } = useTranslation();
  const current = week.current;
  const isToday = current != null && current.day === week.today;
  const cooks = week.slots.filter((s) => s.kind === "cook").length;
  const excluded = (profile?.blocked_group_ids?.length ?? 0) + (profile?.blocked_product_ids?.length ?? 0);
  const headline = current
    ? isToday && current.recipeId
      ? t(`menu.headline.today.${current.meal}`)
      : capitalize(t("menu.headline.other", {
        weekday: t(`menu.weekday.${weekdayOfDay(plan, current.day)}`),
        meal: t(`menu.meal.${current.meal}`),
      }))
    : t("menu.empty.title");

  return (
    <>
      <View style={styles.pad}>
        {week.stale ? (
          <Card tone="tomato" testID="menu-stale" style={styles.stale}>
            <Text style={styles.staleTitle}>{t("menu.stale.title")}</Text>
            <Text style={styles.staleText}>{t("menu.stale.text")}</Text>
            <PrimaryButton label={t("menu.stale.cta")} onPress={onNewMenu} disabled={!online} />
          </Card>
        ) : null}
        <Text style={styles.headline} accessibilityRole="header" testID="menu-headline">{headline}</Text>
        <View style={styles.pills}>
          {cooks > 0 ? <Text style={styles.pill}>{t("menu.chips.cooks", { count: cooks })}</Text> : null}
          {profile && profile.macro_preference !== "balanced" ? (
            <Text style={styles.pill}>{t(`menu.chips.macro.${profile.macro_preference}`)}</Text>
          ) : null}
          {profile?.kid_mode ? <Text style={styles.pill}>{t("menu.chips.kid")}</Text> : null}
          {excluded > 0 ? <Text style={[styles.pill, styles.pillGrey]}>{t("menu.chips.excluded", { count: excluded })}</Text> : null}
        </View>
      </View>

      <View style={styles.hero}>
        <PlateHero
          slots={week.slots}
          index={week.index}
          onIndexChange={(i) => {
            const s = week.slots[i];
            if (s) week.select(s);
          }}
          onOpen={(s) => onOpen(s.day, s.meal)}
          swipe={swipe}
          blockGesture={scrollGesture}
        />
      </View>
      {current ? <SlotCaption plan={plan} slot={current} recipesStatus={week.recipesStatus} /> : null}

      <View style={[styles.pad, styles.lower]}>
        <WeekStrip
          plan={plan}
          slots={week.slots}
          selectedDay={week.selected.day}
          selectedMeal={week.selected.meal}
          today={week.today}
          onSelectDay={(day) => {
            const first = week.slots.find((s) => s.day === day);
            if (first) week.select(first);
          }}
        />
        <BudgetCard totalCzk={plan.shopping.totalCzk} budgetCzk={profile?.weekly_budget_czk ?? null} overBudgetCzk={plan.overBudgetCzk} />
        <Warnings plan={plan} />
        <PantryBanner names={pantry} onPress={onPantry} />
        <PrimaryButton testID="new-menu" variant="secondary" label={t("menu.newMenu.button")} onPress={onNewMenu} disabled={!online} />
        {!online ? <Text style={styles.mutedSmall}>{t("menu.offlineGenerate")}</Text> : null}
      </View>
    </>
  );
}

/** How long the sheet's slide-out takes before another modal may open. */
export const SHEET_CLOSE_MS = 350;

/** False while the sheet is open and for SHEET_CLOSE_MS after it closed. */
function useSheetIdle(open: boolean): boolean {
  const [idle, setIdle] = useState(!open);
  useEffect(() => {
    if (open) {
      setIdle(false);
      return;
    }
    const id = setTimeout(() => setIdle(true), SHEET_CLOSE_MS);
    return () => clearTimeout(id);
  }, [open]);
  return idle && !open;
}

function weekdayOfDay(plan: PlanDto, day: number): number {
  const date = plan.days.find((d) => d.day === day)?.date;
  return date ? weekdayIndex(date) : 0;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: tokens.bg },
  content: { paddingBottom: 28 },
  pad: { paddingHorizontal: 20, gap: 14 },
  topRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", minHeight: 34 },
  eyebrow: { fontFamily: font.bodySemiBold, fontSize: 14, color: tokens.muted, flexShrink: 1 },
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
    backgroundColor: tokens.oliveSoft,
    color: tokens.oliveDark,
  },
  pillGrey: { backgroundColor: tokens.chip, color: tokens.muted },
  hero: { marginTop: 6 },
  lower: { paddingTop: 18 },
  center: { alignItems: "center", justifyContent: "center", gap: 10, paddingVertical: 120 },
  muted: { fontFamily: font.body, fontSize: 15, color: tokens.muted },
  mutedSmall: { fontFamily: font.body, fontSize: 13, color: tokens.muted, textAlign: "center" },
  invite: { alignItems: "stretch", gap: 14, paddingVertical: 22 },
  invitePlate: { alignSelf: "center", boxShadow: "0px 14px 30px rgba(40, 60, 20, 0.12)" },
  stale: { marginTop: 14, gap: 8 },
  staleTitle: { fontFamily: font.bodyExtraBold, fontSize: 16, color: tokens.tomatoInk },
  staleText: { fontFamily: font.body, fontSize: 14, lineHeight: 20, color: tokens.tomatoInk },
  inviteText: { fontFamily: font.bodyMedium, fontSize: 15, lineHeight: 21, color: tokens.oliveDark, textAlign: "center" },
});
