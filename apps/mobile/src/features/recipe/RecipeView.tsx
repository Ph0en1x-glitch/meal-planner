import { useQuery } from "@tanstack/react-query";
import { Stack, useRouter } from "expo-router";
import { type ComponentRef, type ReactNode, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ScreenHeader } from "../../components/ScreenHeader";
import type { Recipe } from "../../data/api/catalog";
import { getPantry } from "../../data/api/pantry";
import { queryKeys } from "../../data/queryClient";
import { useTranslation } from "../../i18n";
import { font, tokens } from "../../theme";
import { IngredientList } from "./IngredientList";
import { RecipeHeader, RecipeHero } from "./RecipeHeader";
import { StepList } from "./StepList";

type Tab = "ingredients" | "steps";

/**
 * What the recipe screen shows:
 * - loading: a spinner;
 * - missing: a line of text (not found, failed to load);
 * - empty: an empty plate ("nothing is cooked here");
 * - dish: the hero, header, ingredients and steps of `recipeId` (`recipe` null while it loads; `name`
 *   is then the fallback title).
 */
export type RecipeViewContent =
  | { kind: "loading" }
  | { kind: "missing"; text: string }
  | { kind: "empty" }
  | { kind: "dish"; recipeId: string; recipe: Recipe | null; name: string; servings: number | null; pricePerServing: number | null };

/**
 * The `D-Recipe` screen shared by the week's recipe and the dish of the day's: back button and a
 * header-right slot (the favourite heart), the plate hero with its macro chips, the header chips,
 * the Ingredients | Steps tabs, and a footer slot pinned to the bottom. `footer` gets `cook`, which
 * opens the steps and scrolls to them.
 */
export function RecipeView({ content, headerRight, footer, children }: {
  content: RecipeViewContent;
  headerRight?: ReactNode;
  footer?: (cook: () => void) => ReactNode;
  /** Rendered last, over the screen (dialogs). */
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const pantry = useQuery({ queryKey: queryKeys.pantry(), queryFn: getPantry });
  const atHome = useMemo(
    () => new Set((pantry.data ?? []).filter((p) => p.quantity > 0).map((p) => p.productId)),
    [pantry.data],
  );
  const rootRef = useRef<ComponentRef<typeof View>>(null);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const tabsY = useRef(0);
  const [tab, setTab] = useState<Tab>("ingredients");

  const cook = () => {
    setTab("steps");
    scrollRef.current?.scrollTo({ y: Math.max(0, tabsY.current - 12), animated: true });
  };

  let body: ReactNode;
  if (content.kind === "loading") {
    body = (
      <View style={styles.center} testID="recipe-loading">
        <ActivityIndicator color={tokens.olive} />
        <Text style={styles.muted}>{t("common.loading")}</Text>
      </View>
    );
  } else if (content.kind === "missing") {
    body = <Text style={[styles.muted, styles.pad]}>{content.text}</Text>;
  } else if (content.kind === "empty") {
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
    const { recipe, servings } = content;
    body = (
      <>
        <RecipeHero recipe={recipe ?? { id: content.recipeId, photoPath: null }} macros={recipe?.macros ?? null} rootRef={rootRef} name={recipe?.name} />
        <View style={[styles.pad, styles.details]}>
          <RecipeHeader
            name={content.name}
            minutes={recipe?.minutes ?? null}
            servings={servings}
            kidFriendly={recipe?.kidFriendly ?? false}
            pricePerServing={content.pricePerServing}
          />
          {recipe ? (
            <>
              <View style={styles.tabs} accessibilityRole="tablist" onLayout={(e) => (tabsY.current = e.nativeEvent.layout.y)}>
                <TabButton label={t("recipe.tabs.ingredients")} active={tab === "ingredients"} onPress={() => setTab("ingredients")} />
                <TabButton label={t("recipe.tabs.steps", { count: recipe.steps.length })} active={tab === "steps"} onPress={() => setTab("steps")} />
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

  return (
    <View ref={rootRef} style={styles.screen} collapsable={false}>
      <Stack.Screen options={{ animation: "fade", animationDuration: 200 }} />
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={[styles.content, { paddingTop: Math.max(52, insets.top + 12) }]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.pad}>
          <ScreenHeader onBack={() => router.back()} right={headerRight} />
        </View>
        {body}
      </ScrollView>
      {footer ? <View style={[styles.footer, { paddingBottom: Math.max(34, insets.bottom + 12) }]}>{footer(cook)}</View> : null}
      {children}
    </View>
  );
}

/** The footer's content: an optional message line over a row of (two) buttons, each `recipeFooterButton`. */
export function RecipeFooter({ message, messageTestID, top, children }: {
  message: string | null; messageTestID?: string; top?: ReactNode; children: ReactNode;
}) {
  return (
    <>
      {top}
      {message ? <Text style={styles.message} testID={messageTestID} accessibilityLiveRegion="polite">{message}</Text> : null}
      <View style={styles.buttons}>{children}</View>
    </>
  );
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
});

/** A footer button takes half the row. */
export const recipeFooterButton = { flex: 1 } as const;
