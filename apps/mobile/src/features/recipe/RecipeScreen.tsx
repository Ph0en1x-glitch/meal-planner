import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { type ComponentRef, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { PrimaryButton } from "../../components/PrimaryButton";
import { ScreenHeader } from "../../components/ScreenHeader";
import { getPantry } from "../../data/api/pantry";
import { getProfile, updateProfile } from "../../data/api/profile";
import { useOnline } from "../../data/offlineQueue";
import { queryKeys } from "../../data/queryClient";
import { type HouseholdProfileRow, MEAL_TYPES, type MealType } from "../../data/types";
import { useTranslation } from "../../i18n";
import { font, tokens } from "../../theme";
import { type FlatSlot, useWeek } from "../menu/useWeek";
import { FavoriteButton } from "./FavoriteButton";
import { pricePerServing } from "./format";
import { IngredientList } from "./IngredientList";
import { RecipeHeader, RecipeHero } from "./RecipeHeader";
import { ReplaceButton, useReplace } from "./ReplaceButton";
import { StepList } from "./StepList";

type Tab = "ingredients" | "steps";

/** The recipe of one slot of the week (`D-Recipe`), at `/recipe/[day]/[meal]`. */
export function RecipeScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const online = useOnline();
  const params = useLocalSearchParams<{ day?: string; meal?: string }>();
  const day = Number(params.day);
  const meal = (MEAL_TYPES as readonly string[]).includes(params.meal ?? "") ? (params.meal as MealType) : null;

  const week = useWeek();
  const slot = week.slots.find((s) => s.day === day && s.meal === meal) ?? null;
  const recipe = slot?.recipe ?? null;
  const pantry = useQuery({ queryKey: queryKeys.pantry(), queryFn: getPantry });
  const atHome = useMemo(
    () => new Set((pantry.data ?? []).filter((p) => p.quantity > 0).map((p) => p.productId)),
    [pantry.data],
  );
  const favorite = useFavorite(slot?.recipeId ?? null);
  const replace = useReplace({ plan: week.plan, slot, online });

  const rootRef = useRef<ComponentRef<typeof View>>(null);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const tabsY = useRef(0);
  const [tab, setTab] = useState<Tab>("ingredients");

  const servings = slot ? servingsOf(slot, week.slots) ?? recipe?.servings ?? null : null;
  const price = recipe && week.plan ? pricePerServing(recipe.ingredients, recipe.servings, week.plan.shopping.items) : null;

  const cook = () => {
    setTab("steps");
    scrollRef.current?.scrollTo({ y: Math.max(0, tabsY.current - 12), animated: true });
  };

  let body: React.ReactNode;
  if (week.isLoading) {
    body = (
      <View style={styles.center} testID="recipe-loading">
        <ActivityIndicator color={tokens.olive} />
        <Text style={styles.muted}>{t("common.loading")}</Text>
      </View>
    );
  } else if (!slot) {
    body = <Text style={[styles.muted, styles.pad]}>{t(week.error && !week.plan ? "recipe.loadError" : "recipe.notFound")}</Text>;
  } else if (!slot.recipeId) {
    body = (
      <>
        <RecipeHero recipe={null} macros={null} rootRef={rootRef} />
        <View style={[styles.pad, styles.emptyText]}>
          <Text style={styles.title} accessibilityRole="header">{t("recipe.empty.title")}</Text>
          <Text style={styles.muted}>{t("recipe.empty.text")}</Text>
        </View>
      </>
    );
  } else {
    body = (
      <>
        <RecipeHero recipe={slot.recipe ?? { id: slot.recipeId, photoPath: null }} macros={recipe?.macros ?? null} rootRef={rootRef} name={recipe?.name} />
        <View style={[styles.pad, styles.details]}>
          <RecipeHeader
            name={recipe?.name ?? t(
              week.recipesStatus === "loading" ? "common.loading" : week.recipesStatus === "error" ? "recipe.loadError" : "menu.recipeMissing",
            )}
            minutes={recipe?.minutes ?? null}
            servings={servings}
            kidFriendly={recipe?.kidFriendly ?? false}
            pricePerServing={price}
          />
          {recipe ? (
            <>
              <View style={styles.tabs} accessibilityRole="tablist" onLayout={(e) => (tabsY.current = e.nativeEvent.layout.y)}>
                <TabButton label={t("recipe.tabs.ingredients")} active={tab === "ingredients"} onPress={() => setTab("ingredients")} />
                <TabButton
                  label={t("recipe.tabs.steps", { count: recipe.steps.length })}
                  active={tab === "steps"}
                  onPress={() => setTab("steps")}
                />
              </View>
              {tab === "ingredients" ? (
                <IngredientList ingredients={recipe.ingredients} servings={servings} recipeServings={recipe.servings} atHome={atHome} />
              ) : (
                <StepList steps={recipe.steps} />
              )}
            </>
          ) : null}
        </View>
      </>
    );
  }

  const message = replace.message ?? favorite.error;
  return (
    <View ref={rootRef} style={styles.screen} collapsable={false}>
      <Stack.Screen options={{ animation: "fade", animationDuration: 200 }} />
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={[styles.content, { paddingTop: Math.max(52, insets.top + 12) }]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.pad}>
          <ScreenHeader
            onBack={() => router.back()}
            right={slot?.recipeId ? (
              <FavoriteButton favorite={favorite.on} onToggle={favorite.toggle} disabled={!favorite.ready} />
            ) : undefined}
          />
        </View>
        {body}
      </ScrollView>
      {slot?.recipeId ? (
        <View style={[styles.footer, { paddingBottom: Math.max(34, insets.bottom + 12) }]}>
          {message ? <Text style={styles.message} accessibilityLiveRegion="polite">{message}</Text> : null}
          <View style={styles.buttons}>
            <ReplaceButton replace={replace} style={styles.button} />
            <PrimaryButton testID="recipe-cook" label={t("recipe.cook")} onPress={cook} disabled={!recipe} style={styles.button} />
          </View>
        </View>
      ) : null}
      {replace.dialog}
    </View>
  );
}

/** Servings the slot is cooked for: its own, a leftover's cook's, else unknown (legacy plans). */
function servingsOf(slot: FlatSlot, slots: readonly FlatSlot[]): number | null {
  if (slot.servings) return slot.servings;
  const cookOf = slot.cookOf;
  if (cookOf) return slots.find((s) => s.day === cookOf.day && s.meal === cookOf.meal)?.servings ?? null;
  return null;
}

/** The favourite heart's state, toggled optimistically in `favorite_recipe_ids` (rolled back on failure). */
function useFavorite(recipeId: string | null) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const profile = useQuery({ queryKey: queryKeys.profile(), queryFn: getProfile });
  const ids = profile.data?.favorite_recipe_ids ?? [];
  const on = recipeId !== null && ids.includes(recipeId);
  const save = useMutation({
    mutationFn: (next: string[]) => updateProfile({ favorite_recipe_ids: next }),
    onMutate: async (next) => {
      await queryClient.cancelQueries({ queryKey: queryKeys.profile() });
      const prev = queryClient.getQueryData<HouseholdProfileRow>(queryKeys.profile());
      if (prev) queryClient.setQueryData<HouseholdProfileRow>(queryKeys.profile(), { ...prev, favorite_recipe_ids: next });
      return { prev };
    },
    onError: (_err, _next, ctx) => {
      if (ctx?.prev) queryClient.setQueryData(queryKeys.profile(), ctx.prev);
    },
  });
  return {
    on,
    ready: recipeId !== null && profile.data !== undefined,
    error: save.isError ? t("recipe.favorite.error") : null,
    toggle: () => {
      if (!recipeId || !profile.data) return;
      save.mutate(on ? ids.filter((id) => id !== recipeId) : [...ids, recipeId]);
    },
  };
}

function TabButton({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={[styles.tab, active && styles.tabActive]}
    >
      <Text style={[styles.tabText, active && styles.tabTextActive]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: tokens.bg },
  content: { paddingBottom: 24 },
  pad: { paddingHorizontal: 20 },
  details: { paddingTop: 18, gap: 14 },
  emptyText: { paddingTop: 18, gap: 6 },
  title: { fontFamily: font.headingBold, fontSize: 22, lineHeight: 26, color: tokens.ink },
  center: { alignItems: "center", justifyContent: "center", gap: 10, paddingVertical: 120 },
  muted: { fontFamily: font.body, fontSize: 15, lineHeight: 21, color: tokens.muted },
  tabs: { flexDirection: "row", gap: 8, borderBottomWidth: 1, borderBottomColor: tokens.line },
  tab: { paddingVertical: 10, paddingHorizontal: 12, borderBottomWidth: 3, borderBottomColor: "transparent", marginBottom: -1 },
  tabActive: { borderBottomColor: tokens.olive, paddingHorizontal: 2 },
  tabText: { fontFamily: font.bodySemiBold, fontSize: 15, color: tokens.muted },
  tabTextActive: { fontFamily: font.bodyExtraBold, color: tokens.ink },
  footer: { paddingTop: 12, paddingHorizontal: 20, gap: 8, backgroundColor: tokens.bg },
  message: { fontFamily: font.bodySemiBold, fontSize: 13, lineHeight: 18, color: tokens.muted, textAlign: "center" },
  buttons: { flexDirection: "row", gap: 10 },
  button: { flex: 1 },
});
