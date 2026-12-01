// Resume: the app comes back to the foreground (AppState → active).
jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);
jest.mock("expo-localization", () => ({ getLocales: () => [{ languageTag: "en-US", languageCode: "en" }] }));
jest.mock("../../lib/supabase", () => require("../../data/testing/mocks").supabaseModule);
jest.mock("../../data/api/plan", () => require("./testing/mocks").planModule);
jest.mock("../../data/api/catalog", () => require("./testing/mocks").catalogModule);

import { focusManager } from "@tanstack/react-query";
import { act, waitFor } from "@testing-library/react-native";
import { AppState, type AppStateStatus } from "react-native";

import { wireFocusManager } from "../../data/queryClient";
import { subscribeResume } from "../../lib/appState";
import { addDays, pragueToday } from "./prague";
import { catalogModule, planModule } from "./testing/mocks";
import { RECIPES, dinnerWeek } from "./testing/fixtures";
import { renderMenuHook } from "./testing/render";
import { usePlanSync } from "./usePlanSync";
import { refreshToday, usePragueToday } from "./useToday";
import { resetWeekSelection, useWeek } from "./useWeek";

/** Capture AppState listeners so a test can play background → active. */
let appListeners: ((s: AppStateStatus) => void)[] = [];
beforeEach(() => {
  jest.clearAllMocks();
  resetWeekSelection();
  catalogModule.getRecipes.mockResolvedValue(RECIPES);
  appListeners = [];
  jest.spyOn(AppState, "addEventListener").mockImplementation(((_type: string, l: (s: AppStateStatus) => void) => {
    appListeners.push(l);
    return { remove: () => (appListeners = appListeners.filter((x) => x !== l)) };
  }) as never);
});
afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
  focusManager.setEventListener(() => () => {});
  focusManager.setFocused(undefined);
  refreshToday();
});

const appGoes = (s: AppStateStatus) => act(async () => appListeners.forEach((l) => l(s)));
const resume = async () => {
  await appGoes("background");
  await appGoes("active");
};

it("subscribeResume fires on background → active only", async () => {
  const cb = jest.fn();
  const stop = subscribeResume(cb);
  await appGoes("background");
  await appGoes("inactive");
  expect(cb).not.toHaveBeenCalled();
  await appGoes("active");
  expect(cb).toHaveBeenCalledTimes(1);
  stop();
  expect(appListeners).toHaveLength(0);
});

it("wires React Query's focus to AppState (TanStack RN recipe)", async () => {
  wireFocusManager();
  await appGoes("background");
  expect(focusManager.isFocused()).toBe(false);
  await appGoes("active");
  expect(focusManager.isFocused()).toBe(true);
});

it("the household plan sync refetches the plan on resume, so a partner's new week shows", async () => {
  wireFocusManager();
  planModule.getPlan.mockResolvedValue({ ...dinnerWeek(), id: "plan-1" });
  const { result } = await renderMenuHook(() => {
    usePlanSync();
    return useWeek();
  });
  await waitFor(() => expect(result.current.plan?.id).toBe("plan-1"));

  planModule.getPlan.mockResolvedValue({ ...dinnerWeek(), id: "plan-2" });
  await resume();

  await waitFor(() => expect(result.current.plan?.id).toBe("plan-2"));
  expect(planModule.getPlan).toHaveBeenCalledTimes(2);
});

it("recomputes today on resume", async () => {
  jest.useFakeTimers({ doNotFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "setImmediate", "clearImmediate", "nextTick", "queueMicrotask"] });
  jest.setSystemTime(new Date("2026-12-06T12:00:00Z"));
  refreshToday();
  planModule.getPlan.mockResolvedValue(dinnerWeek());
  const { result } = await renderMenuHook(() => ({ today: usePragueToday(), week: useWeek() }));
  await waitFor(() => expect(result.current.week.plan).not.toBeNull());
  expect(result.current.today).toBe("2026-12-06");
  expect(result.current.week.today).toBe(2); // dinnerWeek: day 2 is "today" (built on Dec 6)

  jest.setSystemTime(new Date("2026-12-07T12:00:00Z")); // the next day, app still in the background
  expect(result.current.today).toBe("2026-12-06");
  await resume();

  expect(result.current.today).toBe("2026-12-07");
  expect(pragueToday()).toBe(addDays("2026-12-06", 1));
  expect(result.current.week.today).toBe(3);
});
