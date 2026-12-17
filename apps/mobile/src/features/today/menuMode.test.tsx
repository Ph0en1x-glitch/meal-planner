jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);
jest.mock("expo-localization", () => ({ getLocales: () => [{ languageTag: "en-US", languageCode: "en" }] }));
jest.mock("react-native-safe-area-context", () => require("react-native-safe-area-context/jest/mock").default);
jest.mock("react-native-worklets", () => require("../menu/testing/reanimatedMock").workletsModule);
jest.mock("react-native-reanimated", () => require("../menu/testing/reanimatedMock").reanimatedModule);
jest.mock("react-native-gesture-handler", () => require("./testing/mocks").gestureHandlerModule);
jest.mock("expo-haptics", () => require("../menu/testing/mocks").hapticsModule);
jest.mock("expo-router", () => require("../menu/testing/mocks").expoRouterModule);
jest.mock("../../lib/supabase", () => require("../../data/testing/mocks").supabaseModule);
jest.mock("../../data/api/today", () => require("./testing/mocks").todayModule);
jest.mock("../../data/api/plan", () => require("../menu/testing/mocks").planModule);
jest.mock("../../data/api/catalog", () => require("../menu/testing/mocks").catalogModule);
jest.mock("../../data/api/family", () => require("../menu/testing/mocks").familyModule);
jest.mock("../../data/api/pantry", () => require("../menu/testing/mocks").pantryModule);
jest.mock("../../data/api/profile", () => require("../menu/testing/mocks").profileModule);
jest.mock("../../data/offlineQueue", () => ({
  useOnline: () => true,
  isOnline: () => true,
  pendingOps: () => [],
  flush: jest.fn(async () => {}),
  subscribeOnline: () => () => {},
}));

import AsyncStorage from "@react-native-async-storage/async-storage";
import { fireEvent, screen, waitFor, within } from "@testing-library/react-native";

import { MenuScreen } from "../menu/MenuScreen";
import { planModule, profileModule } from "../menu/testing/mocks";
import { renderMenu } from "../menu/testing/render";
import { MENU_MODE_KEY, resetMenuModeForTests } from "./menuMode";
import { makePick } from "./testing/fixtures";
import { todayModule } from "./testing/mocks";
import { resetTodayUndo } from "./useTodayPick";

// The undo store's 6 s timer must not outlive the test file.
afterEach(() => resetTodayUndo());

beforeEach(async () => {
  jest.clearAllMocks();
  resetMenuModeForTests();
  await AsyncStorage.clear();
  planModule.getPlan.mockResolvedValue(null);
  profileModule.getProfile.mockResolvedValue({ meal_types: ["dinner"], weekly_budget_czk: 1500 });
  todayModule.todayGet.mockResolvedValue(null);
});

it("starts on the week, switches to today and remembers it on the phone", async () => {
  await renderMenu(<MenuScreen />);
  expect(await screen.findByTestId("menu-empty")).toBeTruthy();
  expect(screen.getByTestId("menu-mode-week")).toBeSelected();
  await fireEvent.press(screen.getByTestId("menu-mode-today"));
  expect(await screen.findByTestId("today-empty")).toBeTruthy();
  expect(screen.queryByTestId("menu-empty")).toBeNull();
  await waitFor(async () => expect(await AsyncStorage.getItem(MENU_MODE_KEY)).toBe("today"));
  // Today mode never generates or replaces the week.
  expect(planModule.generatePlan).not.toHaveBeenCalled();
});

it("today mode pins its «Undo» snackbar outside the scrolling page", async () => {
  await AsyncStorage.setItem(MENU_MODE_KEY, "today");
  todayModule.todayGet.mockResolvedValue(makePick());
  todayModule.todayReroll.mockResolvedValueOnce(makePick({ recipeId: "r-soup" }));
  await renderMenu(<MenuScreen />);
  await fireEvent.press(await screen.findByTestId("today-reroll"));
  expect(await screen.findByTestId("today-undo-bar")).toBeTruthy();
  expect(within(screen.getByTestId("menu-scroll")).queryByTestId("today-undo-bar")).toBeNull();
});

it("opens in the remembered mode", async () => {
  await AsyncStorage.setItem(MENU_MODE_KEY, "today");
  await renderMenu(<MenuScreen />);
  expect(await screen.findByTestId("today-empty")).toBeTruthy();
  expect(screen.getByTestId("menu-mode-today")).toBeSelected();
  expect(screen.queryByTestId("menu-empty")).toBeNull();
});
