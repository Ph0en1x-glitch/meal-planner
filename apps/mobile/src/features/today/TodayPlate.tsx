import * as Haptics from "expo-haptics";
import { type ComponentRef, useEffect, useRef, useState } from "react";
import { type LayoutChangeEvent, Platform, StyleSheet, View } from "react-native";
import {
  GestureDetector,
  type NativeGesture,
  useCompetingGestures,
  usePanGesture,
  useTapGesture,
} from "react-native-gesture-handler";
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import type { Recipe } from "../../data/api/catalog";
import { useTranslation } from "../../i18n";
import { launchFlight } from "../../lib/flight";
import { MacroChips } from "../menu/MacroChips";
import { Plate } from "../menu/Plate";
import { HERO_HEIGHT, hitsPlate, PLATE_SIZE, plateHitSlop, releaseDown, SPRING, TAP_MAX_DISTANCE } from "../menu/swipe";

/** The week hero's geometry (`D-Home`). */
const STAGE = HERO_HEIGHT;
const PLATE = PLATE_SIZE;
/** How far the plate travels down when it is swiped away. */
const AWAY = 260;

export type TodayPlateProps = {
  recipeId: string;
  recipe: Recipe | null;
  servings: number;
  /** A swipe down may ask for another dish (online, nothing in flight). */
  canReroll: boolean;
  /** Waiting for the new dish: the plate stays away until it comes or the request fails. */
  busy: boolean;
  onReroll: () => void;
  /** A swipe down that could not reroll (offline, busy): the plate springs back. */
  onRerollBlocked: () => void;
  onOpen: () => void;
  /** The page's scroll gesture: a vertical drag on the plate must not scroll the page. */
  blockGesture?: NativeGesture | null;
};

/**
 * The big plate of the dish of the day with its macro chips. A tap (less than TAP_MAX_DISTANCE of
 * movement) opens the recipe; a swipe down rerolls: the plate follows the finger, slides away and
 * fades, and the new dish drops in. The tap is a gesture-handler Tap racing the Pan (not an RN
 * Pressable), so a drag never opens the recipe on Android.
 */
export function TodayPlate({
  recipeId, recipe, servings, canReroll, busy, onReroll, onRerollBlocked, onOpen, blockGesture = null,
}: TodayPlateProps) {
  const { t } = useTranslation();
  const [width, setWidth] = useState(390);
  const ty = useSharedValue(0);
  const opacity = useSharedValue(1);
  const hitRef = useRef<ComponentRef<typeof View>>(null);
  const shown = useRef(recipeId);

  // A new dish drops in from above; a failed or finished request brings the plate back.
  useEffect(() => {
    if (busy) return;
    if (shown.current !== recipeId) {
      shown.current = recipeId;
      ty.value = -40;
      opacity.value = 0;
    }
    ty.value = withSpring(0, SPRING);
    opacity.value = withTiming(1, { duration: 220 });
  }, [busy, recipeId, ty, opacity]);

  const reroll = () => {
    if (Platform.OS !== "web") Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    onReroll();
  };
  const open = () => {
    // Where the plate is, for the recipe screen's plate flight (native only; never delays navigation).
    if (Platform.OS !== "web") {
      hitRef.current?.measureInWindow((x, y, w, h) => launchFlight(recipeId, { x, y, width: w, height: h }));
    }
    onOpen();
  };

  const pan = usePanGesture({
    activeOffsetY: 20, // downwards only
    // Only a pull that starts on the plate; an upward drag fails at once. Both leave the page scrolling.
    hitSlop: plateHitSlop(width),
    failOffsetY: -12,
    failOffsetX: [-16, 16],
    block: blockGesture ?? undefined,
    onUpdate: (e) => {
      "worklet";
      const y = Math.max(0, e.translationY);
      ty.value = y < 140 ? y : 140 + (y - 140) * 0.3;
    },
    onDeactivate: (e) => {
      "worklet";
      const down = releaseDown(e.translationY, e.velocityY); // the week plate's release rule
      if (canReroll && down) {
        ty.value = withTiming(AWAY, { duration: 220 });
        opacity.value = withTiming(0, { duration: 200 });
        scheduleOnRN(reroll);
        return;
      }
      ty.value = withSpring(0, SPRING);
      if (!canReroll && down) scheduleOnRN(onRerollBlocked);
    },
  });
  const tap = useTapGesture({
    runOnJS: true,
    maxDistance: TAP_MAX_DISTANCE,
    onActivate: (e) => {
      // The stage around the plate is not the plate.
      if (hitsPlate(e.x, e.y, width, PLATE, STAGE)) open();
    },
  });
  const gesture = useCompetingGestures(pan, tap);

  const plateStyle = useAnimatedStyle(() => ({ opacity: opacity.value, transform: [{ translateY: ty.value }] }));
  const name = recipe?.name ?? "";

  return (
    <GestureDetector gesture={gesture}>
      <View style={styles.stage} onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)} testID="today-plate-stage">
        <Animated.View style={[StyleSheet.absoluteFill, plateStyle]}>
          <View
            ref={hitRef}
            collapsable={false}
            style={[styles.plate, { left: width / 2 - PLATE / 2 }]}
            testID="today-plate"
            accessible
            accessibilityRole="button"
            accessibilityLabel={t("menu.hero.open", { name })}
            accessibilityHint={t("today.plate.hint")}
            accessibilityActions={[{ name: "activate" }, { name: "reroll", label: t("today.reroll") }]}
            onAccessibilityAction={(e) => {
              if (e.nativeEvent.actionName === "reroll") {
                if (canReroll) reroll();
                else onRerollBlocked();
              } else open();
            }}
          >
            <Plate recipe={recipe ?? { id: recipeId, photoPath: null }} size={PLATE} shadow="hero" photo="full" />
          </View>
          {recipe ? <MacroChips macros={recipe.macros} minutes={recipe.minutes} servings={servings} /> : null}
        </Animated.View>
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  stage: { height: STAGE, alignSelf: "stretch", overflow: "hidden" },
  plate: { position: "absolute", top: (STAGE - PLATE) / 2, width: PLATE, height: PLATE },
});
