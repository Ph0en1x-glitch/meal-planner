import * as Haptics from "expo-haptics";
import { type ComponentRef, useCallback, useEffect, useRef, useState } from "react";
import { type LayoutChangeEvent, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { GestureDetector, type NativeGesture, useCompetingGestures, usePanGesture, useTapGesture } from "react-native-gesture-handler";
import Animated, {
  cancelAnimation,
  Extrapolation,
  interpolate,
  type SharedValue,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { useTranslation } from "../../i18n";
import { launchFlight } from "../../lib/flight";
import { font, tokens } from "../../theme";
import { MacroChips, type MacroValues } from "./MacroChips";
import { Plate } from "./Plate";
import { hitsPlate, releaseDown, releaseTarget, tapAllowed } from "./swipe";
import { useSwipeReplace } from "./useSwipeReplace";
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
/** A pull on a plate that cannot be swiped away only follows the finger this much. */
const DOWN_RESIST = 0.3;

export type PlateHeroProps = {
  slots: readonly FlatSlot[];
  index: number;
  /** A swipe settled on another slot. */
  onIndexChange: (index: number) => void;
  /** The centre plate was tapped. */
  onOpen: (slot: FlatSlot) => void;
  macros?: MacroValues | null;
  /**
   * The page's scroll gesture (gesture-handler ScrollView). Both plate pans block it: a horizontal
   * swipe or a pull down on the plate never scrolls the page; an upward drag fails both pans and
   * scrolls.
   */
  blockGesture?: NativeGesture | null;
};

/**
 * The plate carousel: the selected slot's plate in the centre, the previous and next ones scaled to
 * 0.6 and cut by the screen edges. A horizontal pan drives one shared value (`offset`, in slots):
 * the plates slide, shrink and fade by their distance from it, and the outgoing plate rotates up to
 * 25°. Released past a quarter step or fast enough, it springs to the neighbour, selects it right
 * away (so the title changes with the motion) and gives a light haptic tick.
 *
 * A pull down on a cook replaces it (`useSwipeReplace`): the plate slides down and fades, the new
 * one drops in, and «Вернуть» undoes it for 6 s. A leftover or empty slot springs back with a hint.
 * A tap on the centre plate opens the recipe. All three are gesture-handler gestures racing in one
 * detector, so a tap never fights a pan (the RN Pressable lost every tap to the pan on Android).
 */
export function PlateHero({ slots, index, onIndexChange, onOpen, macros = null, blockGesture = null }: PlateHeroProps) {
  const { t } = useTranslation();
  const [width, setWidth] = useState(390);
  const step = width / 2 - 5; // the mockup's side plates sit 5 pt in from the edges
  const count = slots.length;

  const offset = useSharedValue(Math.max(0, index));
  const target = useSharedValue(Math.max(0, index));
  const start = useSharedValue(0);
  // When the last pan that really moved the plate ended (null: none yet, or one is in progress).
  const lastPan = useRef<number | null>(null);
  const hitRef = useRef<ComponentRef<typeof View>>(null);
  // Swipe down: the current plate's drop (pt) and fade, and how much it follows the finger.
  const dropY = useSharedValue(0);
  const fade = useSharedValue(1);
  const resist = useSharedValue(1);
  const swipe = useSwipeReplace();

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
  // Only pans that activated reach these: a tap also finalizes the pans, and must not count.
  const panStarted = useCallback(() => {
    lastPan.current = null;
  }, []);
  const panEnded = useCallback(() => {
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
      scheduleOnRN(panStarted);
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
      scheduleOnRN(panEnded);
    },
  });

  const current = index >= 0 ? slots[index] : undefined;
  const currentRef = useRef(current);
  currentRef.current = current;
  const canDrop = swipe.action(current) === "replace";
  useEffect(() => {
    resist.value = canDrop ? 1 : DOWN_RESIST;
  }, [canDrop, resist]);

  const springBack = useCallback(() => {
    dropY.value = withSpring(0, SPRING);
    fade.value = withTiming(1, { duration: 160 });
  }, [dropY, fade]);

  // A released pull down: replace a cook (the plate leaves while the server works), or spring back
  // and say why not.
  const { action: swipeAction, replace: swipeReplace } = swipe;
  const dropped = useCallback(async () => {
    const slot = currentRef.current;
    if (!slot) return;
    if (swipeAction(slot) !== "replace") {
      springBack();
      await swipeReplace(slot);
      return;
    }
    if (Platform.OS !== "web") Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    dropY.value = withTiming(HERO_HEIGHT * 0.6, { duration: 220 });
    fade.value = withTiming(0, { duration: 220 });
    const next = await swipeReplace(slot);
    // A failure, or the server kept the same dish (no in-place change drops a new plate in).
    if (next === null || next === slot.recipeId) springBack();
  }, [dropY, fade, springBack, swipeAction, swipeReplace]);

  const down = usePanGesture({
    activeOffsetY: 20,
    // Only a pull that starts on the centre plate: one on the side plates or the corners scrolls.
    hitSlop: {
      left: -(width / 2 - PLATE_SIZE / 2),
      right: -(width / 2 - PLATE_SIZE / 2),
      top: -(HERO_HEIGHT - PLATE_SIZE) / 2,
      bottom: -(HERO_HEIGHT - PLATE_SIZE) / 2,
    },
    failOffsetY: -12,
    failOffsetX: [-16, 16],
    enabled: current != null && !swipe.busy,
    block: blockGesture ?? undefined,
    onActivate: () => {
      "worklet";
      cancelAnimation(dropY);
      scheduleOnRN(panStarted);
    },
    onUpdate: (e) => {
      "worklet";
      dropY.value = Math.max(0, e.translationY) * resist.value;
    },
    onDeactivate: (e) => {
      "worklet";
      scheduleOnRN(panEnded);
      if (releaseDown(e.translationY, e.velocityY)) scheduleOnRN(dropped);
      else dropY.value = withSpring(0, SPRING);
    },
  });

  const tap = useTapGesture({
    runOnJS: true,
    // A finger that travels further is a pan (or a scroll), never a tap.
    maxDistance: 10,
    enabled: current != null,
    onActivate: (e) => {
      if (hitsPlate(e.x, e.y, width, PLATE_SIZE, HERO_HEIGHT)) open();
    },
  });

  const gesture = useCompetingGestures(pan, down, tap);

  // The dish of the shown slot changed in place (a replace or its undo): drop the new plate in.
  const shown = useRef<{ key: string; recipeId: string | null } | null>(null);
  useEffect(() => {
    const key = current ? `${current.day}:${current.meal}` : "";
    const recipeId = current?.recipeId ?? null;
    const before = shown.current;
    shown.current = { key, recipeId };
    if (before && before.key === key && before.recipeId !== recipeId) {
      dropY.value = -40;
      fade.value = 0;
      dropY.value = withSpring(0, SPRING);
      fade.value = withTiming(1, { duration: 220 });
    } else if (before && before.key !== key) {
      dropY.value = 0;
      fade.value = 1;
    }
  }, [current, dropY, fade]);

  const chipsStyle = useAnimatedStyle(() => ({
    opacity: interpolate(Math.abs(offset.value - target.value), [0, 0.35], [1, 0], Extrapolation.CLAMP) * fade.value,
    transform: [{ translateY: dropY.value }],
  }));

  function open() {
    if (!current || !tapAllowed(lastPan.current, Date.now())) return;
    // Where the plate is, for the recipe screen's plate flight (native only; never delays navigation).
    const recipeId = current.recipeId;
    if (recipeId && Platform.OS !== "web") {
      hitRef.current?.measureInWindow((x, y, w, h) => launchFlight(recipeId, { x, y, width: w, height: h }));
    }
    onOpen(current);
  }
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
      <GestureDetector gesture={gesture}>
        <View style={styles.stage} onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)} testID="plate-stage">
          {visible.map((i) => (
            <HeroPlate
              key={i}
              slot={slots[i]!}
              position={i}
              current={i === index}
              offset={offset}
              step={step}
              width={width}
              dropY={dropY}
              fade={fade}
            />
          ))}
          <Animated.View style={[StyleSheet.absoluteFill, styles.chips, chipsStyle]} pointerEvents="none">
            {current?.recipe ? (
              <MacroChips macros={macros ?? current.recipe.macros ?? null} minutes={current.recipe.minutes} servings={current.servings ?? current.recipe.servings} />
            ) : null}
          </Animated.View>
          {/* The tap itself is the detector's Tap gesture; this view is the plate for screen readers. */}
          <View
            ref={hitRef}
            testID="plate-hero"
            accessible
            accessibilityRole="adjustable"
            accessibilityLabel={current?.recipe ? t("menu.hero.open", { name: current.recipe.name }) : t("menu.emptySlot.title")}
            accessibilityHint={t("menu.hero.hint")}
            accessibilityActions={[
              { name: "increment" },
              { name: "decrement" },
              { name: "activate" },
              ...(canDrop ? [{ name: "replace", label: t("menu.swipe.a11yReplace") }] : []),
            ]}
            onAccessibilityAction={(e) => {
              const name = e.nativeEvent.actionName;
              if (name === "increment") go(1);
              else if (name === "decrement") go(-1);
              else if (name === "replace") void dropped();
              else open();
            }}
            style={[styles.hit, { left: width / 2 - PLATE_SIZE / 2 }]}
          />
        </View>
      </GestureDetector>
      {swipe.toast ? (
        <View
          style={styles.toast}
          testID={swipe.toast.kind === "undo" ? "swipe-undo" : "swipe-toast"}
          accessibilityLiveRegion="polite"
          accessibilityRole="alert"
        >
          <Text style={styles.toastText}>{swipe.toast.text}</Text>
          {swipe.toast.kind === "undo" ? (
            <Pressable onPress={() => void swipe.undo()} accessibilityRole="button" hitSlop={10} disabled={swipe.busy}>
              <Text style={styles.toastAction}>{t("menu.swipe.undo")}</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

function HeroPlate({ slot, position, current, offset, step, width, dropY, fade }: {
  slot: FlatSlot; position: number; current: boolean; offset: SharedValue<number>; step: number; width: number;
  dropY: SharedValue<number>; fade: SharedValue<number>;
}) {
  const style = useAnimatedStyle(() => {
    const p = position - offset.value;
    const d = Math.abs(p);
    return {
      opacity: interpolate(d, [0, 1, 2], [1, SIDE_OPACITY, 0], Extrapolation.CLAMP) * (current ? fade.value : 1),
      zIndex: Math.round(100 - d * 10),
      transform: [
        { translateX: p * step },
        { translateY: current ? dropY.value : 0 },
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
  // Above every plate (their zIndex is at most 100): the full macro names reach over the plate rim.
  chips: { zIndex: 150 },
  toast: {
    position: "absolute",
    left: 20,
    right: 20,
    bottom: 6,
    zIndex: 200,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 16,
    backgroundColor: tokens.ink,
    boxShadow: "0px 8px 20px rgba(0, 0, 0, 0.18)",
  },
  toastText: { flexShrink: 1, fontFamily: font.bodySemiBold, fontSize: 14, lineHeight: 19, color: tokens.bg },
  toastAction: { fontFamily: font.bodyExtraBold, fontSize: 14, lineHeight: 19, color: tokens.plateFood },
  stage: { height: HERO_HEIGHT, overflow: "hidden" },
  plate: { position: "absolute", top: (HERO_HEIGHT - PLATE_SIZE) / 2, width: PLATE_SIZE, height: PLATE_SIZE },
  hit: { position: "absolute", top: (HERO_HEIGHT - PLATE_SIZE) / 2, width: PLATE_SIZE, height: PLATE_SIZE, borderRadius: PLATE_SIZE / 2 },
});
