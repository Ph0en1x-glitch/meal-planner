import * as Haptics from "expo-haptics";
import { type ComponentRef, useCallback, useEffect, useRef, useState } from "react";
import { type LayoutChangeEvent, Platform, Pressable, StyleSheet, View } from "react-native";
import { GestureDetector, type NativeGesture, usePanGesture } from "react-native-gesture-handler";
import Animated, {
  cancelAnimation,
  Extrapolation,
  interpolate,
  type SharedValue,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { useTranslation } from "../../i18n";
import { launchFlight } from "../../lib/flight";
import { MacroChips, type MacroValues } from "./MacroChips";
import { Plate } from "./Plate";
import { releaseTarget } from "./swipe";
import type { FlatSlot } from "./week";

/** Hero geometry from `D-Home`: a 300-high stage, a ~240 plate, neighbours at 0.6 peeking off the edges. */
export const HERO_HEIGHT = 300;
export const PLATE_SIZE = 236;
const SIDE_SCALE = 0.6;
const SIDE_OPACITY = 0.6;
const MAX_ROTATION = 25;
const SPRING = { damping: 18, stiffness: 170, mass: 0.9 } as const;
/** Plates rendered either side of the current one (they fade out by two steps away). */
const WINDOW = 2;

export type PlateHeroProps = {
  slots: readonly FlatSlot[];
  index: number;
  /** A swipe settled on another slot. */
  onIndexChange: (index: number) => void;
  /** The centre plate was tapped. */
  onOpen: (slot: FlatSlot) => void;
  macros?: MacroValues | null;
  /**
   * The page's scroll gesture (gesture-handler ScrollView). The plate pan blocks it, so a horizontal
   * swipe never scrolls the page; a vertical drag fails the pan and scrolls.
   */
  blockGesture?: NativeGesture | null;
};

/**
 * The plate carousel: the selected slot's plate in the centre, the previous and next ones scaled to
 * 0.6 and cut by the screen edges. A horizontal pan drives one shared value (`offset`, in slots):
 * the plates slide, shrink and fade by their distance from it, and the outgoing plate rotates up to
 * 25°. Released past a quarter step or fast enough, it springs to the neighbour, selects it right
 * away (so the title changes with the motion) and gives a light haptic tick.
 */
export function PlateHero({ slots, index, onIndexChange, onOpen, macros = null, blockGesture = null }: PlateHeroProps) {
  const { t } = useTranslation();
  const [width, setWidth] = useState(390);
  const step = width / 2 - 5; // the mockup's side plates sit 5 pt in from the edges
  const count = slots.length;

  const offset = useSharedValue(Math.max(0, index));
  const target = useSharedValue(Math.max(0, index));
  const start = useSharedValue(0);
  const lastPan = useRef(0);
  const hitRef = useRef<ComponentRef<typeof View>>(null);

  // Follow selection changes made elsewhere (week strip, a new plan). Long jumps enter from the
  // neighbouring position so the motion stays one step long.
  useEffect(() => {
    if (index < 0 || target.value === index) return;
    target.value = index;
    const from = offset.value;
    if (Math.abs(from - index) > 1.5) offset.value = index + Math.sign(from - index);
    offset.value = withSpring(index, SPRING);
  }, [index, offset, target]);

  const commit = useCallback(
    (to: number) => {
      if (Platform.OS !== "web") Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      onIndexChange(to);
    },
    [onIndexChange],
  );
  const markPan = useCallback(() => {
    lastPan.current = Date.now();
  }, []);

  const pan = usePanGesture({
    activeOffsetX: [-12, 12],
    failOffsetY: [-16, 16],
    enabled: count > 1,
    block: blockGesture ?? undefined,
    onActivate: () => {
      "worklet";
      cancelAnimation(offset);
      start.value = offset.value;
    },
    onUpdate: (e) => {
      "worklet";
      let v = start.value - e.translationX / step;
      const max = count - 1;
      // Rubber band past the ends.
      if (v < 0) v = v * 0.3;
      else if (v > max) v = max + (v - max) * 0.3;
      offset.value = v;
    },
    onDeactivate: (e) => {
      "worklet";
      const base = target.value;
      const to = releaseTarget(base, offset.value - base, e.velocityX, count);
      target.value = to;
      offset.value = withSpring(to, { ...SPRING, velocity: -e.velocityX / step });
      if (to !== base) scheduleOnRN(commit, to);
    },
    onFinalize: () => {
      "worklet";
      scheduleOnRN(markPan);
    },
  });

  const chipsStyle = useAnimatedStyle(() => ({
    opacity: interpolate(Math.abs(offset.value - target.value), [0, 0.35], [1, 0], Extrapolation.CLAMP),
  }));

  const current = index >= 0 ? slots[index] : undefined;
  const open = () => {
    if (!current || Date.now() - lastPan.current < 300) return;
    // Where the plate is, for the recipe screen's plate flight (native only; never delays navigation).
    const recipeId = current.recipeId;
    if (recipeId && Platform.OS !== "web") {
      hitRef.current?.measureInWindow((x, y, w, h) => launchFlight(recipeId, { x, y, width: w, height: h }));
    }
    onOpen(current);
  };
  const go = (dir: 1 | -1) => {
    const to = Math.min(count - 1, Math.max(0, index + dir));
    if (to !== index) commit(to);
  };

  const visible: number[] = [];
  for (let i = Math.max(0, index - WINDOW); i <= Math.min(count - 1, index + WINDOW); i++) visible.push(i);
  // Farther plates first, so the centre plate is drawn on top.
  visible.sort((a, b) => Math.abs(b - index) - Math.abs(a - index));

  return (
    <View style={styles.root}>
      <GestureDetector gesture={pan}>
        <View style={styles.stage} onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)} testID="plate-stage">
          {visible.map((i) => (
            <HeroPlate key={i} slot={slots[i]!} position={i} current={i === index} offset={offset} step={step} width={width} />
          ))}
          <Animated.View style={[StyleSheet.absoluteFill, chipsStyle]} pointerEvents="none">
            {current?.recipe ? (
              <MacroChips macros={macros ?? current.recipe.macros ?? null} minutes={current.recipe.minutes} servings={current.servings ?? current.recipe.servings} />
            ) : null}
          </Animated.View>
          <Pressable
            ref={hitRef}
            testID="plate-hero"
            onPress={open}
            accessibilityRole="adjustable"
            accessibilityLabel={current?.recipe ? t("menu.hero.open", { name: current.recipe.name }) : t("menu.emptySlot.title")}
            accessibilityHint={t("menu.hero.hint")}
            accessibilityActions={[{ name: "increment" }, { name: "decrement" }, { name: "activate" }]}
            onAccessibilityAction={(e) => {
              if (e.nativeEvent.actionName === "increment") go(1);
              else if (e.nativeEvent.actionName === "decrement") go(-1);
              else open();
            }}
            style={[styles.hit, { left: width / 2 - PLATE_SIZE / 2 }]}
          />
        </View>
      </GestureDetector>
    </View>
  );
}

function HeroPlate({ slot, position, current, offset, step, width }: {
  slot: FlatSlot; position: number; current: boolean; offset: SharedValue<number>; step: number; width: number;
}) {
  const style = useAnimatedStyle(() => {
    const p = position - offset.value;
    const d = Math.abs(p);
    return {
      opacity: interpolate(d, [0, 1, 2], [1, SIDE_OPACITY, 0], Extrapolation.CLAMP),
      zIndex: Math.round(100 - d * 10),
      transform: [
        { translateX: p * step },
        { scale: interpolate(d, [0, 1, 2], [1, SIDE_SCALE, 0.45], Extrapolation.CLAMP) },
        { rotate: `${interpolate(p, [-1, 0, 1], [-MAX_ROTATION, 0, MAX_ROTATION], Extrapolation.CLAMP)}deg` },
      ],
    };
  });
  return (
    <Animated.View
      pointerEvents="none"
      style={[styles.plate, { left: width / 2 - PLATE_SIZE / 2 }, style]}
      testID={current ? (slot.recipeId ? "hero-plate" : "empty-plate") : undefined}
    >
      <Plate recipe={plateRecipe(slot)} size={PLATE_SIZE} shadow="hero" photo="full" />
    </Animated.View>
  );
}

/** The slot's dish for `<Plate>`: the loaded recipe, or a photo-less stand-in while recipes load. */
export function plateRecipe(slot: FlatSlot): { id: string; photoPath: string | null } | null {
  return slot.recipe ?? (slot.recipeId ? { id: slot.recipeId, photoPath: null } : null);
}

const styles = StyleSheet.create({
  root: { height: HERO_HEIGHT, alignSelf: "stretch" },
  stage: { height: HERO_HEIGHT, overflow: "hidden" },
  plate: { position: "absolute", top: (HERO_HEIGHT - PLATE_SIZE) / 2, width: PLATE_SIZE, height: PLATE_SIZE },
  hit: { position: "absolute", top: (HERO_HEIGHT - PLATE_SIZE) / 2, width: PLATE_SIZE, height: PLATE_SIZE, borderRadius: PLATE_SIZE / 2 },
});
