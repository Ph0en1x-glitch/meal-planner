import { type ComponentRef, type RefObject, useEffect, useRef, useState } from "react";
import { Platform, StyleSheet, Text, View } from "react-native";
import Animated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withSpring, withTiming } from "react-native-reanimated";

import type { Macros } from "../../data/api/catalog";
import { useTranslation } from "../../i18n";
import { font, tokens } from "../../theme";
import { Plate, type PlateRecipe } from "../menu/Plate";
import { flightStart, hasFlight, takeFlight } from "../../lib/flight";

/** `D-Recipe` hero: a 270-high stage around a 240 plate. */
export const HERO_HEIGHT = 270;
export const HERO_PLATE = 240;
const FLY_SPRING = { damping: 20, stiffness: 160, mass: 0.9 } as const;
/** How long the plate may stay hidden waiting for its layout before it just fades in. */
const LAND_TIMEOUT_MS = 250;

export type RecipeHeroProps = {
  recipe: PlateRecipe | null;
  macros: Macros | null;
  /** The screen's root view: the landing spot is measured against it, so a screen transition does not skew it. */
  rootRef: RefObject<ComponentRef<typeof View> | null>;
  name?: string;
};

/**
 * The big plate with the four macro chips. When the home plate was just tapped (native), the plate
 * flies from where the home plate was into place; otherwise (web, a deep link, a swapped dish) it
 * fades and scales in. The chips appear once the plate has landed. Nothing here waits on the
 * animation: the screen is fully usable from the first frame.
 */
export function RecipeHero({ recipe, macros, rootRef, name }: RecipeHeroProps) {
  const { t } = useTranslation();
  const recipeId = recipe?.id ?? null;
  const plateRef = useRef<ComponentRef<typeof View>>(null);
  const flying = useRef(Platform.OS !== "web" && recipeId !== null && hasFlight(recipeId));
  const landed = useRef(false);
  // Hidden from screen readers too while the plate waits for its flight.
  const [waiting, setWaiting] = useState(flying.current);
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const scale = useSharedValue(flying.current ? 1 : 0.86);
  const opacity = useSharedValue(0);
  const chips = useSharedValue(0);

  const settle = (delay: number) => {
    chips.value = withDelay(delay, withTiming(1, { duration: 220 }));
  };
  const fadeIn = () => {
    landed.current = true;
    setWaiting(false);
    scale.value = 0.86;
    opacity.value = withTiming(1, { duration: 260, easing: Easing.out(Easing.cubic) });
    scale.value = withSpring(1, FLY_SPRING);
    settle(160);
  };

  // A waiting flight that never gets its layout must not leave the plate hidden.
  useEffect(() => {
    if (!flying.current) {
      fadeIn();
      return;
    }
    const timer = setTimeout(() => {
      if (!landed.current) fadeIn();
    }, LAND_TIMEOUT_MS);
    return () => clearTimeout(timer);
    // Runs once on mount; a swapped dish replays the fade below.
  }, []);

  // A new dish (replace, regenerate) pops in where the old one was.
  const shownId = useRef(recipeId);
  useEffect(() => {
    if (shownId.current === recipeId) return;
    shownId.current = recipeId;
    chips.value = 0;
    opacity.value = 0;
    fadeIn();
  }, [recipeId]);

  const onLayout = () => {
    if (!flying.current || landed.current || !recipeId) return;
    flying.current = false;
    const from = takeFlight(recipeId);
    const root = rootRef.current;
    const plate = plateRef.current;
    if (!from || !root || !plate) {
      fadeIn();
      return;
    }
    plate.measureLayout(
      root,
      (x, y, width, height) => {
        if (landed.current) return;
        landed.current = true;
        setWaiting(false);
        const start = flightStart(from, { x, y, width, height });
        tx.value = start.dx;
        ty.value = start.dy;
        scale.value = start.scale;
        opacity.value = 1;
        tx.value = withSpring(0, FLY_SPRING);
        ty.value = withSpring(0, FLY_SPRING);
        scale.value = withSpring(1, FLY_SPRING);
        settle(260);
      },
      () => fadeIn(),
    );
  };

  const plateStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateX: tx.value }, { translateY: ty.value }, { scale: scale.value }],
  }));
  const chipsStyle = useAnimatedStyle(() => ({ opacity: chips.value }));

  return (
    <View style={styles.stage} testID="recipe-hero">
      <Animated.View
        ref={plateRef}
        testID="recipe-plate"
        onLayout={onLayout}
        accessibilityElementsHidden={waiting}
        importantForAccessibility={waiting ? "no-hide-descendants" : "auto"}
        style={[styles.plate, plateStyle]}
        accessible
        accessibilityRole="image"
        accessibilityLabel={name ? t("recipe.plate", { name }) : undefined}
      >
        <Plate recipe={recipe} size={HERO_PLATE} shadow="hero" photo="full" />
      </Animated.View>
      {macros ? (
        <Animated.View style={[StyleSheet.absoluteFill, chipsStyle]} pointerEvents="none" testID="recipe-macros">
          <Text style={[styles.chip, styles.protein]}>{t("recipe.macros.protein", { value: Math.round(macros.protein) })}</Text>
          <Text style={[styles.chip, styles.fat]}>{t("recipe.macros.fat", { value: Math.round(macros.fat) })}</Text>
          <Text style={[styles.chip, styles.carbs]}>{t("recipe.macros.carbs", { value: Math.round(macros.carbs) })}</Text>
          <Text style={[styles.chip, styles.kcal]}>{t("recipe.macros.kcal", { value: Math.round(macros.kcal) })}</Text>
        </Animated.View>
      ) : null}
    </View>
  );
}

/** The dish name (Unbounded 22) and its info chips: time, servings, kid-friendly, price per serving. */
export function RecipeHeader({ name, minutes, servings, kidFriendly, pricePerServing }: {
  name: string; minutes: number | null; servings: number | null; kidFriendly: boolean; pricePerServing: number | null;
}) {
  const { t } = useTranslation();
  return (
    <View style={styles.header}>
      <Text style={styles.title} accessibilityRole="header" testID="recipe-title">{name}</Text>
      <View style={styles.infoRow}>
        {minutes != null ? <Text style={styles.info}>{t("recipe.info.minutes", { count: minutes })}</Text> : null}
        {servings != null ? <Text style={styles.info}>{t("recipe.info.servings", { count: servings })}</Text> : null}
        {kidFriendly ? <Text style={[styles.info, styles.kid]}>{t("recipe.info.kid")}</Text> : null}
        {pricePerServing != null ? (
          <Text style={styles.info}>{t("recipe.info.price", { value: Math.round(pricePerServing) })}</Text>
        ) : null}
      </View>
    </View>
  );
}

const chipBase = {
  position: "absolute",
  fontFamily: font.bodyExtraBold,
  fontSize: 12,
  lineHeight: 16,
  paddingVertical: 6,
  paddingHorizontal: 10,
  borderRadius: 12,
  overflow: "hidden",
  color: tokens.ink,
  backgroundColor: tokens.bg,
  boxShadow: "0px 4px 12px rgba(0, 0, 0, 0.08)",
} as const;

const styles = StyleSheet.create({
  stage: { height: HERO_HEIGHT, alignItems: "center", justifyContent: "center" },
  plate: { width: HERO_PLATE, height: HERO_PLATE },
  chip: chipBase,
  protein: { top: 26, left: 30 },
  fat: { top: 120, right: 22 },
  carbs: { bottom: 20, left: 44 },
  kcal: { bottom: 30, right: 54, backgroundColor: tokens.olive, color: tokens.bg, boxShadow: "none" },
  header: { gap: 6 },
  title: { fontFamily: font.headingBold, fontSize: 22, lineHeight: 26, color: tokens.ink },
  infoRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  info: {
    fontFamily: font.bodyBold,
    fontSize: 12,
    lineHeight: 16,
    paddingVertical: 5,
    paddingHorizontal: 9,
    borderRadius: 10,
    overflow: "hidden",
    backgroundColor: tokens.chip,
    color: tokens.muted,
  },
  kid: { backgroundColor: tokens.oliveSoft, color: tokens.oliveDark },
});
