import { useQuery } from "@tanstack/react-query";
import { Stack, useRouter } from "expo-router";
import { type ComponentRef, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { PrimaryButton } from "../../components/PrimaryButton";
import { ScreenHeader } from "../../components/ScreenHeader";
import { getPantry } from "../../data/api/pantry";
import { queryKeys } from "../../data/queryClient";
import { useTranslation } from "../../i18n";
import { font, tokens } from "../../theme";
import { pricePerServing } from "../recipe/format";
import { IngredientList } from "../recipe/IngredientList";
import { RecipeHeader, RecipeHero } from "../recipe/RecipeHeader";
import { StepList } from "../recipe/StepList";
import { UndoBar } from "./UndoBar";
import { useTodayPick } from "./useTodayPick";

type Tab = "ingredients" | "steps";

/**
 * The recipe of the dish of the day (`D-Recipe` with source "today"), at `/recipe/today`: the week
 * recipe's hero, header, ingredients and steps, for the pick's servings and priced from the today
 * list. There is no week «Другой вариант»: «Другое блюдо» rerolls the dish of the day (with «Вернуть»).
 */
export function TodayRecipeScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const today = useTodayPick();
  const pick = today.pick;
  const recipe = today.recipe;
  const pantry = useQuery({ queryKey: queryKeys.pantry(), queryFn: getPantry });
  const atHome = useMemo(
    () => new Set((pantry.data ?? []).filter((p) => p.quantity > 0).map((p) => p.productId)),
    [pantry.data],
  );

  const rootRef = useRef<ComponentRef<typeof View>>(null);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const tabsY = useRef(0);
  const [tab, setTab] = useState<Tab>("ingredients");

  const items = pick?.shopping.items ?? [];
  const price = recipe ? pricePerServing(recipe.ingredients, recipe.servings, items) : null;
  const cook = () => {
    setTab("steps");
    scrollRef.current?.scrollTo({ y: Math.max(0, tabsY.current - 12), animated: true });
  };

  let body: React.ReactNode;
  if (today.query.isPending) {
    body = (
      <View style={styles.center} testID="recipe-loading">
        <ActivityIndicator color={tokens.olive} />
        <Text style={styles.muted}>{t("common.loading")}</Text>
      </View>
    );
  } else if (!pick) {
    body = <Text style={[styles.muted, styles.pad]}>{t(today.query.isError ? "recipe.loadError" : "recipe.notFound")}</Text>;
  } else {
    body = (
      <>
        <RecipeHero recipe={recipe ?? { id: pick.recipeId, photoPath: null }} macros={recipe?.macros ?? null} rootRef={rootRef} name={recipe?.name} />
        <View style={[styles.pad, styles.details]}>
          <RecipeHeader
            name={recipe?.name ?? t(
              today.recipesStatus === "loading" ? "common.loading" : today.recipesStatus === "error" ? "recipe.loadError" : "menu.recipeMissing",
            )}
            minutes={recipe?.minutes ?? null}
            servings={pick.servings}
            kidFriendly={recipe?.kidFriendly ?? false}
            pricePerServing={price}
          />
          {recipe ? (
            <>
              <View style={styles.tabs} accessibilityRole="tablist" onLayout={(e) => (tabsY.current = e.nativeEvent.layout.y)}>
                <TabButton label={t("recipe.tabs.ingredients")} active={tab === "ingredients"} onPress={() => setTab("ingredients")} />
                <TabButton label={t("recipe.tabs.steps", { count: recipe.steps.length })} active={tab === "steps"} onPress={() => setTab("steps")} />
              </View>
              {tab === "ingredients" ? (
                <IngredientList ingredients={recipe.ingredients} servings={pick.servings} recipeServings={recipe.servings} atHome={atHome} />
              ) : (
                <StepList steps={recipe.steps} />
              )}
            </>
          ) : null}
        </View>
      </>
    );
  }

  return (
    <View ref={rootRef} style={styles.screen} collapsable={false}>
      <Stack.Screen options={{ animation: "fade", animationDuration: 200 }} />
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={[styles.content, { paddingTop: Math.max(52, insets.top + 12) }]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.pad}>
          <ScreenHeader onBack={() => router.back()} />
        </View>
        {body}
      </ScrollView>
      {pick ? (
        <View style={[styles.footer, { paddingBottom: Math.max(34, insets.bottom + 12) }]}>
          {today.undo ? <UndoBar onUndo={today.undoReroll} busy={today.busy} /> : null}
          {today.message ? <Text style={styles.message} testID="today-message" accessibilityLiveRegion="polite">{today.message}</Text> : null}
          <View style={styles.buttons}>
            <PrimaryButton
              testID="today-recipe-reroll"
              variant="secondary"
              label={t("today.reroll")}
              onPress={today.reroll}
              disabled={!today.canReroll}
              busy={today.rerolling}
              style={styles.button}
            />
            <PrimaryButton testID="recipe-cook" label={t("recipe.cook")} onPress={cook} disabled={!recipe} style={styles.button} />
          </View>
        </View>
      ) : null}
    </View>
  );
}

function TabButton({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="tab" accessibilityState={{ selected: active }} onPress={onPress} style={[styles.tab, active && styles.tabActive]}>
      <Text style={[styles.tabText, active && styles.tabTextActive]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: tokens.bg },
  content: { paddingBottom: 24 },
  pad: { paddingHorizontal: 20 },
  details: { paddingTop: 18, gap: 14 },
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
