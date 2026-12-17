import type React from "react";
import { cloneElement, useState } from "react";

/**
 * Minimal stand-ins for react-native-reanimated / react-native-worklets in jest (the real mocks need
 * a custom jest resolver). Animated views render as plain views; animations jump to their end.
 *   jest.mock("react-native-reanimated", () => require("./testing/reanimatedMock").reanimatedModule);
 *   jest.mock("react-native-worklets", () => require("./testing/reanimatedMock").workletsModule);
 */
import { ScrollView, type ScrollViewProps, Text, View } from "react-native";

const interpolate = (x: number, input: number[], output: number[]) => {
  if (x <= input[0]!) return output[0]!;
  for (let i = 1; i < input.length; i++) {
    if (x <= input[i]!) {
      const t = (x - input[i - 1]!) / (input[i]! - input[i - 1]!);
      return output[i - 1]! + t * (output[i]! - output[i - 1]!);
    }
  }
  return output[output.length - 1]!;
};

/** Layout animations (`entering={FadeIn.duration(200)}`) are ignored by the plain views. */
const fade = { duration: () => fade, delay: () => fade };

const Animated = { View, Text, createAnimatedComponent: <T,>(c: T) => c };

export const reanimatedModule = {
  __esModule: true,
  default: Animated,
  ...Animated,
  // Kept across renders like the real one, so a test sees what the last gesture left behind.
  useSharedValue: <T,>(v: T) => useState(() => ({ value: v }))[0],
  useAnimatedStyle: (fn: () => object) => fn(),
  withSpring: <T,>(v: T) => v,
  withTiming: <T,>(v: T) => v,
  withRepeat: <T,>(v: T) => v,
  withSequence: <T,>(...v: T[]) => v[v.length - 1],
  withDelay: <T,>(_ms: number, v: T) => v,
  cancelAnimation: () => {},
  useReducedMotion: () => false,
  Easing: { linear: (x: number) => x, inOut: (f: unknown) => f, ease: (x: number) => x, out: (f: unknown) => f, cubic: (x: number) => x },
  FadeIn: fade,
  FadeOut: fade,
  interpolate,
  Extrapolation: { CLAMP: "clamp", EXTEND: "extend", IDENTITY: "identity" },
};

export const workletsModule = {
  scheduleOnRN: (fn: (...a: unknown[]) => unknown, ...args: unknown[]) => fn(...args),
  runOnJS: (fn: unknown) => fn,
};

/**
 * Gesture handler: the root view is a plain view and gestures never fire on their own. A detector
 * hands its gesture to its child as the `testGesture` prop, so a test can drive the callbacks
 * (see `./gestures`).
 */
export const gestureHandlerModule = {
  GestureHandlerRootView: View,
  ScrollView: ({ onGestureUpdate_CAN_CAUSE_INFINITE_RERENDER: _ignored, ...props }: ScrollViewProps & { onGestureUpdate_CAN_CAUSE_INFINITE_RERENDER?: unknown }) => (
    <ScrollView {...props} />
  ),
  GestureDetector: ({ children, gesture }: { children: React.ReactElement; gesture: unknown }) =>
    cloneElement(children as React.ReactElement<{ testGesture?: unknown }>, { testGesture: gesture }),
  usePanGesture: (config: object) => ({ type: "pan", config }),
  useTapGesture: (config: object) => ({ type: "tap", config }),
  useCompetingGestures: (...gestures: unknown[]) => ({ type: "competing", gestures }),
  useExclusiveGestures: (...gestures: unknown[]) => ({ type: "exclusive", gestures }),
  useSimultaneousGestures: (...gestures: unknown[]) => ({ type: "simultaneous", gestures }),
};
