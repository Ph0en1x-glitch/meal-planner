/**
 * jest.mock factories for the today tests. Each test file declares the mocks itself, e.g.
 *   jest.mock("../../data/api/today", () => require("./testing/mocks").todayModule);
 *   jest.mock("react-native-gesture-handler", () => require("./testing/mocks").gestureHandlerModule);
 */
import type React from "react";
import { ScrollView, type ScrollViewProps, View } from "react-native";

import type { DayPickDto, TodayChange } from "../../../data/api/today";

const actual = jest.requireActual("../../../data/api/today") as typeof import("../../../data/api/today");

/** The data layer, with the realtime callback kept so a test can play a partner's change. */
export const realtime: {
  householdId: string | null; onChange: ((c: TodayChange) => void) | null; onStatus: ((s: string) => void) | null;
} = {
  householdId: null,
  onChange: null,
  onStatus: null,
};
export const todayModule = {
  TODAY_MEALS: actual.TODAY_MEALS,
  TODAY_MINUTES: actual.TODAY_MINUTES,
  getMyHouseholdId: jest.fn(async () => "h1"),
  todayGet: jest.fn(async (): Promise<DayPickDto | null> => null),
  todayPick: jest.fn(),
  todayReroll: jest.fn(),
  getTodayItems: jest.fn(async (): Promise<unknown[]> => []),
  setTodayChecked: jest.fn(async () => ({ queued: false })),
  subscribeToday: jest.fn((householdId: string, onChange: (c: TodayChange) => void, onStatus?: (s: string) => void) => {
    realtime.householdId = householdId;
    realtime.onChange = onChange;
    realtime.onStatus = onStatus ?? null;
    return () => {
      realtime.onChange = null;
      realtime.onStatus = null;
    };
  }),
};

type Config = Record<string, unknown> & Partial<Record<"onBegin" | "onActivate" | "onUpdate" | "onDeactivate" | "onFinalize", (e: object) => void>>;

/** The configs of the last pan and tap gestures created (the today plate has one of each). */
export const gestures: { pan: Config | null; tap: Config | null } = { pan: null, tap: null };

/** Gesture handler: plain views, detectors render their child, gesture configs are recorded. */
export const gestureHandlerModule = {
  GestureHandlerRootView: View,
  ScrollView: ({ onGestureUpdate_CAN_CAUSE_INFINITE_RERENDER: _ignored, ...props }: ScrollViewProps & { onGestureUpdate_CAN_CAUSE_INFINITE_RERENDER?: unknown }) => (
    <ScrollView {...props} />
  ),
  GestureDetector: ({ children }: { children: React.ReactNode }) => children,
  usePanGesture: (config: Config) => {
    gestures.pan = config;
    return { type: "pan", config };
  },
  useTapGesture: (config: Config) => {
    gestures.tap = config;
    return { type: "tap", config };
  },
  useCompetingGestures: (...g: unknown[]) => ({ type: "race", gestures: g }),
  useExclusiveGestures: (...g: unknown[]) => ({ type: "exclusive", gestures: g }),
  useSimultaneousGestures: (...g: unknown[]) => ({ type: "simultaneous", gestures: g }),
};

/** Play a vertical pan that activates and is released at `translationY` with `velocityY`. */
export function panDown(translationY: number, velocityY = 0) {
  const c = gestures.pan;
  if (!c) throw new Error("no pan gesture");
  const e = { translationX: 0, translationY, velocityX: 0, velocityY };
  c.onBegin?.({ translationX: 0, translationY: 0 });
  c.onActivate?.({ translationX: 0, translationY: 0 });
  c.onUpdate?.(e);
  c.onDeactivate?.({ ...e, canceled: false });
  c.onFinalize?.({ ...e, canceled: false });
}

/** Play a tap: the tap activates; the pan saw the touch but never activated. */
export function tapPlate() {
  const t = gestures.tap;
  if (!t) throw new Error("no tap gesture");
  gestures.pan?.onBegin?.({ translationX: 0, translationY: 0 });
  t.onBegin?.({ x: 100, y: 100 });
  t.onActivate?.({ x: 100, y: 100 });
  t.onDeactivate?.({ x: 100, y: 100, canceled: false });
  t.onFinalize?.({ x: 100, y: 100, canceled: false });
  gestures.pan?.onFinalize?.({ translationX: 0, translationY: 0, canceled: true });
}
