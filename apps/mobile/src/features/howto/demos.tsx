import { useEffect, useState } from "react";
import { type LayoutChangeEvent, StyleSheet, Text, View } from "react-native";
import Animated, {
  cancelAnimation,
  Easing,
  Extrapolation,
  interpolate,
  type SharedValue,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import Svg, { Circle, Ellipse, Path } from "react-native-svg";

import { useTranslation } from "../../i18n";
import { font, tokens } from "../../theme";

/**
 * The looping gesture demos of «Как пользоваться». Each demo drives everything from one shared value
 * `t` running 0 → 1 over the loop; elements read it through keyframes (`kf`). With «Reduce motion» on
 * (`useReducedMotion`), `t` stays at the demo's `pose`: a still frame that shows the gesture mid-way.
 */
export const STAGE_HEIGHT = 230;

function useLoop(duration: number, pose: number): SharedValue<number> {
  const reduced = useReducedMotion();
  const t = useSharedValue(reduced ? pose : 0);
  useEffect(() => {
    if (reduced) {
      t.value = pose;
      return;
    }
    t.value = 0;
    t.value = withRepeat(withTiming(1, { duration, easing: Easing.linear }), -1, false);
    return () => cancelAnimation(t);
  }, [reduced, duration, pose, t]);
  return t;
}

/** Keyframes on the loop: `at` (0..1, ascending) → `to`, clamped between them. */
function kf(t: number, at: number[], to: number[]): number {
  "worklet";
  return interpolate(t, at, to, Extrapolation.CLAMP);
}

/** The stage width, measured (the overlay card is narrower than the screen). */
function useWidth(initial = 300): [number, (e: LayoutChangeEvent) => void] {
  const [w, setW] = useState(initial);
  return [w, (e) => setW(Math.round(e.nativeEvent.layout.width))];
}

// --- drawings ------------------------------------------------------------------------------------

const DISHES = [
  // chicken with rice and pepper
  { base: "#F7F1E3", bits: [["#E9B872", 0.42, 0.4, 0.17], ["#D9480F", 0.62, 0.44, 0.09], ["#E9B872", 0.55, 0.62, 0.14], ["#6E9A3A", 0.36, 0.62, 0.08], ["#D9480F", 0.45, 0.25, 0.06]] },
  // goulash
  { base: "#C8662E", bits: [["#F1E3CC", 0.4, 0.42, 0.11], ["#F1E3CC", 0.6, 0.55, 0.1], ["#8E3B16", 0.55, 0.32, 0.08], ["#6E9A3A", 0.42, 0.62, 0.05]] },
  // salad
  { base: "#B9D88A", bits: [["#6E9A3A", 0.4, 0.4, 0.13], ["#D9480F", 0.6, 0.42, 0.08], ["#FFFFFF", 0.5, 0.6, 0.1], ["#4E7A26", 0.62, 0.6, 0.09], ["#D9480F", 0.38, 0.6, 0.06]] },
] as const;

/** A plate seen from above, as on the menu (white rim, `plateFood` well), with a stylised dish on it. */
export function DemoPlate({ size, dish = 0 }: { size: number; dish?: number }) {
  const d = DISHES[dish % DISHES.length]!;
  const r = size / 2;
  return (
    <View style={[styles.plateShadow, { width: size, height: size, borderRadius: r, boxShadow: `0px ${Math.round(size * 0.08)}px ${Math.round(size * 0.16)}px rgba(40, 60, 20, 0.16)` }]}>
      <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <Circle cx={r} cy={r} r={r - 0.5} fill={tokens.bg} stroke={tokens.line} strokeWidth={1} />
        <Circle cx={r} cy={r} r={r * 0.865} fill={tokens.plateFood} />
        <Ellipse cx={r} cy={r} rx={r * 0.55} ry={r * 0.5} fill={d.base} />
        {d.bits.map(([color, x, y, k], i) => (
          <Circle key={i} cx={size * x} cy={size * y} r={size * k * 0.5} fill={color} />
        ))}
      </Svg>
    </View>
  );
}

/** A hand pointing up with its index finger; the fingertip is at (HAND_TIP_X, 0). */
const HAND_W = 54;
const HAND_H = 70;
const HAND_TIP_X = 22;
function Hand() {
  return (
    <Svg width={HAND_W} height={HAND_H} viewBox="0 0 54 70">
      <Path
        d="M16 34V9a6 6 0 0 1 12 0v19l3-1.2a5.6 5.6 0 0 1 6.6 3l.4.8 2.4-.8a5.6 5.6 0 0 1 6.9 3.4l.2.6 1.2-.3a5 5 0 0 1 6.3 4.8V48c0 10-7.6 18-17.6 18h-4.2c-6 0-11.2-3-14.4-8L7 46.6a5.4 5.4 0 0 1 8-7z"
        fill={tokens.bg}
        stroke={tokens.ink}
        strokeWidth={2.6}
        strokeLinejoin="round"
      />
      <Path d="M28 28v10M37 30v8M46 34v6" stroke={tokens.ink} strokeWidth={2.2} strokeLinecap="round" />
    </Svg>
  );
}

/** The hand, with its fingertip placed at (x, y) of the stage by the caller's animated style. */
function AnimatedHand({ style }: { style: ReturnType<typeof useAnimatedStyle> }) {
  return (
    <Animated.View pointerEvents="none" style={[styles.hand, style]}>
      <Hand />
    </Animated.View>
  );
}
const handAt = (x: number, y: number) => ({ left: x - HAND_TIP_X, top: y });

/** A soft ring where the finger presses. */
function Ripple({ x, y, style }: { x: number; y: number; style: ReturnType<typeof useAnimatedStyle> }) {
  return <Animated.View pointerEvents="none" style={[styles.ripple, { left: x - 22, top: y - 22 }, style]} />;
}

function Stage({ children, onLayout, a11y }: { children: React.ReactNode; onLayout?: (e: LayoutChangeEvent) => void; a11y: string }) {
  return (
    <View
      style={styles.stage}
      onLayout={onLayout}
      accessible
      accessibilityRole="image"
      accessibilityLabel={a11y}
      testID="howto-demo"
    >
      <View style={StyleSheet.absoluteFill} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {children}
      </View>
    </View>
  );
}

// --- week 1: swipe sideways -------------------------------------------------------------------------

const SWIPE_PLATE = 140;
/** 0–.1 rest, .12–.42 swipe left to the next plate, .5–.6 rest, .62–.92 swipe right back. */
const SWIPE_AT = [0, 0.12, 0.42, 0.62, 0.92, 1];
const SWIPE_OFFSET = [0, 0, 1, 1, 0, 0];

function CarouselPlate({ i, t, step, width }: { i: number; t: SharedValue<number>; step: number; width: number }) {
  const style = useAnimatedStyle(() => {
    const o = kf(t.value, SWIPE_AT, SWIPE_OFFSET);
    const d = i - 1 - o;
    const a = Math.abs(d);
    return {
      opacity: kf(a, [0, 1, 1.8], [1, 0.6, 0]),
      transform: [
        { translateX: d * step },
        { scale: kf(a, [0, 1], [1, 0.6]) },
        { rotate: `${kf(d, [-1, 0, 1], [-18, 0, 18])}deg` },
      ],
    };
  });
  return (
    <Animated.View style={[styles.abs, { left: width / 2 - SWIPE_PLATE / 2, top: STAGE_HEIGHT / 2 - SWIPE_PLATE / 2 - 10 }, style]}>
      <DemoPlate size={SWIPE_PLATE} dish={i} />
    </Animated.View>
  );
}

export function SwipeDemo({ a11y }: { a11y: string }) {
  const [width, onLayout] = useWidth();
  const t = useLoop(3800, 0.3);
  const step = width / 2 - 4;
  const cy = STAGE_HEIGHT / 2 + 4;
  const hand = useAnimatedStyle(() => {
    const x = kf(t.value, [0, 0.12, 0.42, 0.5, 0.62, 0.92], [60, 60, -60, -60, -60, 60]);
    const opacity = kf(t.value, [0, 0.06, 0.12, 0.42, 0.48, 0.56, 0.62, 0.92, 0.98], [0, 1, 1, 1, 0, 1, 1, 1, 0]);
    return { opacity, transform: [{ translateX: x }] };
  });
  return (
    <Stage onLayout={onLayout} a11y={a11y}>
      {[0, 1, 2, 3].map((i) => <CarouselPlate key={i} i={i} t={t} step={step} width={width} />)}
      <AnimatedHand style={[handAt(width / 2, cy), hand] as never} />
    </Stage>
  );
}

// --- week 2: tap → recipe ---------------------------------------------------------------------------

export function TapDemo({ a11y }: { a11y: string }) {
  const [width, onLayout] = useWidth();
  const t = useLoop(3200, 0.62);
  const size = 140;
  const cx = width / 2;
  const cy = STAGE_HEIGHT / 2 - 8;
  const plate = useAnimatedStyle(() => ({
    transform: [{ scale: kf(t.value, [0, 0.4, 0.46, 0.62, 0.86, 0.96], [1, 1, 0.95, 1.18, 1.18, 1]) }],
  }));
  const hand = useAnimatedStyle(() => ({
    opacity: kf(t.value, [0, 0.08, 0.66, 0.74], [0, 1, 1, 0]),
    transform: [
      { translateX: kf(t.value, [0, 0.36], [70, 0]) },
      { translateY: kf(t.value, [0, 0.36], [70, 0]) },
      { scale: kf(t.value, [0.36, 0.42, 0.5], [1, 0.88, 1]) },
    ],
  }));
  const ripple = useAnimatedStyle(() => ({
    opacity: kf(t.value, [0.38, 0.44, 0.6], [0, 0.55, 0]),
    transform: [{ scale: kf(t.value, [0.38, 0.6], [0.4, 1.8]) }],
  }));
  return (
    <Stage onLayout={onLayout} a11y={a11y}>
      <Animated.View style={[styles.abs, { left: cx - size / 2, top: cy - size / 2 }, plate]}>
        <DemoPlate size={size} dish={0} />
      </Animated.View>
      <Ripple x={cx} y={cy} style={ripple} />
      <AnimatedHand style={[handAt(cx, cy), hand] as never} />
    </Stage>
  );
}

// --- week 3 / today 2: swipe down → another dish ------------------------------------------------------

/**
 * The plate is pulled down and fades, a new one drops in. `finale`: "undo" shows the «Вернуть»
 * snackbar (week); "tap" taps the new plate (today: tap opens the recipe).
 */
export function DownDemo({ a11y, finale }: { a11y: string; finale: "undo" | "tap" }) {
  const { t: tr } = useTranslation();
  const [width, onLayout] = useWidth();
  const t = useLoop(4200, 0.22);
  const size = 128;
  const cx = width / 2;
  const cy = STAGE_HEIGHT / 2 - 30;
  const oldPlate = useAnimatedStyle(() => ({
    opacity: kf(t.value, [0, 0.05, 0.14, 0.4], [0, 1, 1, 0]),
    transform: [{ translateY: kf(t.value, [0.14, 0.4], [0, 130]) }],
  }));
  const newPlate = useAnimatedStyle(() => ({
    opacity: kf(t.value, [0.44, 0.56, 0.92, 1], [0, 1, 1, 0]),
    transform: [
      { translateY: kf(t.value, [0.44, 0.58], [-70, 0]) },
      { scale: finale === "tap" ? kf(t.value, [0.7, 0.74, 0.82], [1, 0.95, 1.12]) : 1 },
    ],
  }));
  const hand = useAnimatedStyle(() => {
    const down = { opacity: kf(t.value, [0.04, 0.1, 0.36, 0.42], [0, 1, 1, 0]), y: kf(t.value, [0.14, 0.4], [-30, 110]) };
    if (finale !== "tap") return { opacity: down.opacity, transform: [{ translateY: down.y }] };
    const tapOpacity = kf(t.value, [0.58, 0.64, 0.84, 0.9], [0, 1, 1, 0]);
    const inTap = t.value > 0.5;
    return {
      opacity: inTap ? tapOpacity : down.opacity,
      transform: [
        { translateY: inTap ? kf(t.value, [0.58, 0.7], [60, 0]) : down.y },
        { scale: inTap ? kf(t.value, [0.7, 0.74, 0.8], [1, 0.88, 1]) : 1 },
      ],
    };
  });
  const undo = useAnimatedStyle(() => ({
    opacity: kf(t.value, [0.58, 0.66, 0.9, 0.96], [0, 1, 1, 0]),
    transform: [{ translateY: kf(t.value, [0.58, 0.66], [16, 0]) }],
  }));
  return (
    <Stage onLayout={onLayout} a11y={a11y}>
      <Animated.View style={[styles.abs, { left: cx - size / 2, top: cy - size / 2 }, oldPlate]}>
        <DemoPlate size={size} dish={1} />
      </Animated.View>
      <Animated.View style={[styles.abs, { left: cx - size / 2, top: cy - size / 2 }, newPlate]}>
        <DemoPlate size={size} dish={2} />
      </Animated.View>
      <View style={[styles.abs, { left: cx + size / 2 + 14, top: cy - 26 }]}>
        <Svg width={24} height={64} viewBox="0 0 24 64">
          <Path d="M12 4v52M4 46l8 10 8-10" fill="none" stroke={tokens.olive} strokeOpacity={0.55} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
        </Svg>
      </View>
      <AnimatedHand style={[handAt(cx, cy), hand] as never} />
      {finale === "undo" ? (
        <Animated.View style={[styles.snack, undo]}>
          <Text style={styles.snackText} numberOfLines={1}>{tr("howto.demoReplaced")}</Text>
          <Text style={styles.snackAction}>{tr("howto.demoUndo")}</Text>
        </Animated.View>
      ) : null}
    </Stage>
  );
}

// --- week 4: the shared shopping list ----------------------------------------------------------------

function ListRowDemo({ t, ticked, widthPct }: { t?: SharedValue<number>; ticked?: boolean; widthPct: number }) {
  const check = useAnimatedStyle(() => {
    const v = t ? kf(t.value, [0.3, 0.38, 0.92, 1], [0, 1, 1, 0]) : ticked ? 1 : 0;
    return { opacity: v, transform: [{ scale: kf(v, [0, 1], [0.4, 1]) }] };
  });
  const strike = useAnimatedStyle(() => {
    const v = t ? kf(t.value, [0.36, 0.48, 0.92, 1], [0, 1, 1, 0]) : ticked ? 1 : 0;
    return { width: `${v * 100}%` };
  });
  const avatar = useAnimatedStyle(() => {
    const v = t ? kf(t.value, [0.46, 0.56, 0.92, 1], [0, 1, 1, 0]) : ticked ? 1 : 0;
    return { opacity: v, transform: [{ scale: kf(v, [0, 0.7, 1], [0.3, 1.15, 1]) }] };
  });
  return (
    <View style={styles.listRow}>
      <View style={styles.box}>
        <Animated.View style={[styles.boxOn, check]}>
          <Svg width={16} height={16} viewBox="0 0 24 24">
            <Path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke={tokens.bg} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
          </Svg>
        </Animated.View>
      </View>
      <View style={[styles.line, { width: `${widthPct}%` }]}>
        <Animated.View style={[styles.strike, strike]} />
      </View>
      <View style={styles.flex} />
      <Animated.View style={[styles.avatar, avatar]}>
        <Svg width={18} height={18} viewBox="0 0 24 24">
          <Circle cx={12} cy={8.5} r={4} fill={tokens.tomatoInk} />
          <Path d="M4.5 21a7.5 7.5 0 0 1 15 0z" fill={tokens.tomatoInk} />
        </Svg>
      </Animated.View>
    </View>
  );
}

export function ListDemo({ a11y }: { a11y: string }) {
  const [width, onLayout] = useWidth();
  const t = useLoop(3600, 0.6);
  const cardLeft = 24;
  // The second row's checkbox, where the finger taps (card padding 14 + row 44 + half the box).
  const tipX = cardLeft + 14 + 13;
  const tipY = 30 + 14 + 44 + 22;
  const hand = useAnimatedStyle(() => ({
    opacity: kf(t.value, [0.04, 0.12, 0.4, 0.5], [0, 1, 1, 0]),
    transform: [
      { translateX: kf(t.value, [0.04, 0.28], [80, 0]) },
      { translateY: kf(t.value, [0.04, 0.28], [60, 0]) },
      { scale: kf(t.value, [0.28, 0.32, 0.38], [1, 0.88, 1]) },
    ],
  }));
  return (
    <Stage onLayout={onLayout} a11y={a11y}>
      <View style={[styles.listCard, { left: cardLeft, width: width - cardLeft * 2 }]}>
        <ListRowDemo ticked widthPct={44} />
        <ListRowDemo t={t} widthPct={52} />
        <ListRowDemo widthPct={36} />
      </View>
      <AnimatedHand style={[handAt(tipX, tipY), hand] as never} />
    </Stage>
  );
}

// --- today 1: a couple of questions ------------------------------------------------------------------

function QuestionRow({ t, at, label }: { t: SharedValue<number>; at: number; label: string }) {
  const on = useAnimatedStyle(() => {
    const v = kf(t.value, [at, at + 0.06, 0.92, 1], [0, 1, 1, 0]);
    return { opacity: v };
  });
  return (
    <View style={styles.qRow}>
      <View style={styles.chip}>
        <Text style={styles.chipText}>{label}</Text>
        <Animated.View style={[StyleSheet.absoluteFill, styles.chipOn, on]}>
          <Text style={[styles.chipText, styles.chipTextOn]}>{label}</Text>
        </Animated.View>
      </View>
      <View style={[styles.chip, styles.chipBlank]} />
      <View style={[styles.chip, styles.chipBlank, styles.chipShort]} />
    </View>
  );
}

export function AskDemo({ a11y }: { a11y: string }) {
  const { t: tr } = useTranslation();
  const [, onLayout] = useWidth();
  const t = useLoop(4000, 0.75);
  const plate = useAnimatedStyle(() => {
    const v = kf(t.value, [0.52, 0.64, 0.92, 1], [0, 1, 1, 0]);
    return { opacity: v, transform: [{ scale: kf(v, [0, 0.8, 1], [0.4, 1.08, 1]) }] };
  });
  return (
    <Stage onLayout={onLayout} a11y={a11y}>
      <View style={styles.questions}>
        <QuestionRow t={t} at={0.1} label={tr("howto.chips.meal")} />
        <QuestionRow t={t} at={0.24} label={tr("howto.chips.time")} />
        <QuestionRow t={t} at={0.38} label={tr("howto.chips.occasion")} />
        <Animated.View style={[styles.askPlate, plate]}>
          <DemoPlate size={84} dish={0} />
        </Animated.View>
      </View>
    </Stage>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  stage: { height: STAGE_HEIGHT, borderRadius: 22, backgroundColor: tokens.oliveSoft, overflow: "hidden" },
  abs: { position: "absolute" },
  plateShadow: { backgroundColor: tokens.bg },
  hand: { position: "absolute", width: HAND_W, height: HAND_H },
  ripple: { position: "absolute", width: 44, height: 44, borderRadius: 22, backgroundColor: tokens.olive },
  snack: {
    position: "absolute",
    left: 22,
    right: 22,
    bottom: 16,
    height: 44,
    borderRadius: 14,
    backgroundColor: tokens.ink,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    gap: 10,
  },
  snackText: { flexShrink: 1, fontFamily: font.bodySemiBold, fontSize: 13, color: tokens.bg },
  snackAction: { fontFamily: font.bodyExtraBold, fontSize: 13, color: tokens.plateFood },
  listCard: {
    position: "absolute",
    top: 30,
    backgroundColor: tokens.bg,
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 14,
    boxShadow: "0px 10px 24px rgba(40, 60, 20, 0.10)",
  },
  listRow: { flexDirection: "row", alignItems: "center", gap: 12, height: 44 },
  box: { width: 26, height: 26, borderRadius: 8, borderWidth: 2, borderColor: tokens.line, overflow: "hidden" },
  boxOn: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: tokens.olive, alignItems: "center", justifyContent: "center" },
  line: { height: 10, borderRadius: 5, backgroundColor: tokens.chip, justifyContent: "center" },
  strike: { height: 2, backgroundColor: tokens.muted },
  avatar: { width: 28, height: 28, borderRadius: 14, backgroundColor: tokens.tomatoSoft, alignItems: "center", justifyContent: "center" },
  questions: { paddingHorizontal: 22, paddingTop: 22, gap: 10 },
  qRow: { flexDirection: "row", gap: 8 },
  chip: {
    height: 34,
    paddingHorizontal: 14,
    borderRadius: 17,
    backgroundColor: tokens.bg,
    justifyContent: "center",
    overflow: "hidden",
  },
  chipBlank: { width: 64 },
  chipShort: { width: 40 },
  chipOn: { backgroundColor: tokens.olive, alignItems: "center", justifyContent: "center", borderRadius: 17 },
  chipText: { fontFamily: font.bodyBold, fontSize: 13, color: tokens.ink },
  chipTextOn: { color: tokens.bg },
  askPlate: { alignSelf: "flex-end", marginTop: -4, marginRight: 4 },
});
