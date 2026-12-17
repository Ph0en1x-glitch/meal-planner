jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);
jest.mock("expo-localization", () => ({ getLocales: () => [{ languageTag: "en-US", languageCode: "en" }] }));
jest.mock("react-native-safe-area-context", () => require("react-native-safe-area-context/jest/mock").default);
jest.mock("react-native-worklets", () => require("../menu/testing/reanimatedMock").workletsModule);
jest.mock("react-native-reanimated", () => require("../menu/testing/reanimatedMock").reanimatedModule);
jest.mock("react-native-gesture-handler", () => require("../menu/testing/reanimatedMock").gestureHandlerModule);
jest.mock("expo-haptics", () => require("../menu/testing/mocks").hapticsModule);
jest.mock("expo-router", () => require("../menu/testing/mocks").expoRouterModule);
jest.mock("../../lib/supabase", () => require("../../data/testing/mocks").supabaseModule);
jest.mock("../../data/api/plan", () => require("../menu/testing/mocks").planModule);
jest.mock("../../data/api/catalog", () => require("../menu/testing/mocks").catalogModule);
jest.mock("../../data/api/family", () => require("../menu/testing/mocks").familyModule);
jest.mock("../../data/api/pantry", () => require("../menu/testing/mocks").pantryModule);
jest.mock("../../data/api/profile", () => require("../menu/testing/mocks").profileModule);
jest.mock("../../data/api/today", () => require("../today/testing/mocks").todayModule);
jest.mock("../../data/offlineQueue", () => ({
  useOnline: () => true,
  isOnline: () => true,
  pendingOps: () => [],
  flush: jest.fn(async () => {}),
  subscribeOnline: () => () => {},
}));
// A signed-in user whose id the tests switch.
let mockUserId = "u1";
jest.mock("../../auth/auth", () => {
  const actual = jest.requireActual("../../auth/auth");
  const state = () => ({ status: "signedIn", userId: mockUserId, isAnonymous: true, email: null });
  return { ...actual, getAuthState: state, useAuth: state };
});

import AsyncStorage from "@react-native-async-storage/async-storage";
import { act, fireEvent, screen } from "@testing-library/react-native";
import { useState } from "react";

import { MenuScreen } from "../menu/MenuScreen";
import { catalogModule, familyModule, focus, pantryModule, planModule, profileModule } from "../menu/testing/mocks";
import { SHEET_CLOSE_MS } from "../menu/MenuScreen";
import { dinnerWeek, RECIPES } from "../menu/testing/fixtures";
import { renderMenu } from "../menu/testing/render";
import { resetWeekSelection } from "../menu/useWeek";
import { MENU_MODE_KEY, requestTodayQuestions, resetMenuModeForTests } from "../today/menuMode";
import { makePick, TODAY_RECIPES } from "../today/testing/fixtures";
import { todayModule } from "../today/testing/mocks";
import { howtoSeenKey, resetHowtoFlagForTests, useHowtoAuto } from "./howtoFlag";
import { HowtoOverlay } from "./HowtoOverlay";

beforeEach(async () => {
  jest.clearAllMocks();
  await AsyncStorage.clear();
  resetHowtoFlagForTests();
  resetMenuModeForTests();
  resetWeekSelection();
  mockUserId = "u1";
  focus.value = true;
  catalogModule.getRecipes.mockResolvedValue([...RECIPES, ...TODAY_RECIPES]);
  familyModule.listMembers.mockResolvedValue([]);
  pantryModule.getPantry.mockResolvedValue([]);
  profileModule.getProfile.mockResolvedValue({
    weekly_budget_czk: 1500, meal_types: ["dinner"], macro_preference: "balanced", kid_mode: false,
    blocked_group_ids: [], blocked_product_ids: [],
  });
  planModule.getPlan.mockResolvedValue(dinnerWeek());
  todayModule.todayGet.mockResolvedValue(makePick());
});

describe("the overlay", () => {
  const open = async (mode: "week" | "today") => {
    const onClose = jest.fn();
    await renderMenu(<HowtoOverlay mode={mode} visible onClose={onClose} />);
    return onClose;
  };

  it("walks the week's four screens with Next, then closes on Start", async () => {
    const onClose = await open("week");
    for (const [key, title] of [
      ["swipe", "Swipe through your meals"],
      ["tap", "Tap the plate to open the recipe"],
      ["down", "Don't fancy a dish? Swipe down and we'll pick another"],
    ] as const) {
      expect(screen.getByTestId(`howto-step-${key}`)).toBeTruthy();
      expect(screen.getByText(title)).toBeTruthy();
      await fireEvent.press(screen.getByTestId("howto-next"));
    }
    expect(screen.getByTestId("howto-step-list")).toBeTruthy();
    expect(screen.getByTestId("howto-progress").props.accessibilityLabel).toBe("Step 4 of 4");
    expect(screen.queryByTestId("howto-next")).toBeNull();
    expect(screen.queryByTestId("howto-skip")).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByText("Start"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("Skip closes it from any screen", async () => {
    const onClose = await open("week");
    await fireEvent.press(screen.getByTestId("howto-next"));
    await fireEvent.press(screen.getByText("Skip"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("has two screens in the today mode", async () => {
    await open("today");
    expect(screen.getByText("Answer a couple of questions and we'll pick one dish")).toBeTruthy();
    expect(screen.getByTestId("howto-progress").props.accessibilityLabel).toBe("Step 1 of 2");
    await fireEvent.press(screen.getByTestId("howto-next"));
    expect(screen.getByText("Swipe down for another dish; tap for the recipe")).toBeTruthy();
    expect(screen.getByTestId("howto-start")).toBeTruthy();
  });

  it("describes each animation to screen readers", async () => {
    await open("week");
    expect(screen.getByTestId("howto-demo").props.accessibilityLabel).toBe(
      "Animation: the plate slides aside and the next one slides in.",
    );
  });
});

describe("shown once per mode, per user", () => {
  function Auto({ mode }: { mode: "week" | "today" }) {
    const h = useHowtoAuto(mode, true);
    return <HowtoOverlay mode={mode} visible={h.visible} onClose={h.dismiss} />;
  }

  it("opens until dismissed, then never again for that user and mode", async () => {
    const first = await renderMenu(<Auto mode="week" />);
    expect(await screen.findByTestId("howto-overlay")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("howto-skip"));
    expect(screen.queryByTestId("howto-overlay")).toBeNull();
    expect(await AsyncStorage.getItem(howtoSeenKey("week", "u1"))).toBe("1");
    first.unmount();

    // A restart: the flag comes back from storage.
    resetHowtoFlagForTests();
    await renderMenu(<Auto mode="week" />);
    await act(async () => {});
    expect(screen.queryByTestId("howto-overlay")).toBeNull();
  });

  it("keeps the week and today flags apart, and each user has their own", async () => {
    await AsyncStorage.setItem(howtoSeenKey("week", "u1"), "1");
    const a = await renderMenu(<Auto mode="today" />);
    expect(await screen.findByTestId("howto-step-ask")).toBeTruthy();
    a.unmount();
    mockUserId = "u2";
    await renderMenu(<Auto mode="week" />);
    expect(await screen.findByTestId("howto-step-swipe")).toBeTruthy();
  });
});

describe("on the Меню tab", () => {
  it("opens over the week once a plan is on show, and not again after Start", async () => {
    const first = await renderMenu(<MenuScreen />);
    expect(await screen.findByTestId("howto-step-swipe")).toBeTruthy();
    for (let i = 0; i < 3; i++) await fireEvent.press(screen.getByTestId("howto-next"));
    await fireEvent.press(screen.getByTestId("howto-start"));
    expect(screen.queryByTestId("howto-overlay")).toBeNull();
    first.unmount();

    await renderMenu(<MenuScreen />);
    expect(await screen.findByTestId("menu-headline")).toBeTruthy();
    expect(screen.queryByTestId("howto-overlay")).toBeNull();
  });

  it("does not open over the empty week (no plan yet)", async () => {
    planModule.getPlan.mockResolvedValue(null);
    await renderMenu(<MenuScreen />);
    expect(await screen.findByTestId("menu-empty")).toBeTruthy();
    expect(screen.queryByTestId("howto-overlay")).toBeNull();
  });

  it("in the today mode shows the today tutorial first and opens the requested questions after it", async () => {
    await AsyncStorage.setItem(MENU_MODE_KEY, "today");
    requestTodayQuestions();
    await renderMenu(<MenuScreen />);
    expect(await screen.findByTestId("howto-step-ask")).toBeTruthy();
    expect(screen.queryByTestId("today-questions")).toBeNull();
    await fireEvent.press(screen.getByTestId("howto-skip"));
    expect(screen.queryByTestId("howto-overlay")).toBeNull();
    expect(await screen.findByTestId("today-questions")).toBeTruthy();
    expect(await AsyncStorage.getItem(howtoSeenKey("today", "u1"))).toBe("1");
    expect(await AsyncStorage.getItem(howtoSeenKey("week", "u1"))).toBeNull();
  });
});

describe("never over another modal, an unfocused screen or an error", () => {
  // The storage mock's getItem is itself a jest.fn: keep its implementation to call and restore.
  const getItem = AsyncStorage.getItem as jest.Mock;
  const realGetItem = getItem.getMockImplementation()!;
  afterEach(() => getItem.mockImplementation(realGetItem));

  /** Hold the reads of the tutorial flags until `release()`. */
  function holdHowtoReads() {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    getItem.mockImplementation(async (key: string) => {
      if (key.startsWith("mp.howtoSeen.")) await gate;
      return realGetItem(key);
    });
    return () => act(async () => release());
  }

  it("today: the requested questions stay closed while the dish of the day is loading", async () => {
    await AsyncStorage.setItem(MENU_MODE_KEY, "today");
    await AsyncStorage.setItem(howtoSeenKey("today", "u1"), "1");
    let answer!: (v: ReturnType<typeof makePick>) => void;
    todayModule.todayGet.mockImplementation(() => new Promise((r) => (answer = r)));
    requestTodayQuestions();
    await renderMenu(<MenuScreen />);
    expect(await screen.findByTestId("today-loading")).toBeTruthy();
    expect(screen.queryByTestId("today-questions")).toBeNull();
    await act(async () => answer(makePick()));
    expect(await screen.findByTestId("today-questions")).toBeTruthy();
    expect(screen.queryByTestId("howto-overlay")).toBeNull();
  });

  it("today: the questions wait for the tutorial flag, so they never open first", async () => {
    await AsyncStorage.setItem(MENU_MODE_KEY, "today");
    const release = holdHowtoReads();
    requestTodayQuestions();
    await renderMenu(<MenuScreen />);
    expect(await screen.findByTestId("today-headline")).toBeTruthy();
    expect(screen.queryByTestId("today-questions")).toBeNull();
    await release();
    expect(await screen.findByTestId("howto-step-ask")).toBeTruthy();
    expect(screen.queryByTestId("today-questions")).toBeNull();
  });

  it("today: not over the load error", async () => {
    await AsyncStorage.setItem(MENU_MODE_KEY, "today");
    todayModule.todayGet.mockRejectedValue(new Error("boom"));
    await renderMenu(<MenuScreen />);
    expect(await screen.findByText("Try again")).toBeTruthy();
    await act(async () => {});
    expect(screen.queryByTestId("howto-overlay")).toBeNull();
  });

  it("week: not while the new-menu sheet is open or sliding away", async () => {
    jest.useFakeTimers();
    try {
      const release = holdHowtoReads();
      await renderMenu(<MenuScreen />);
      await fireEvent.press(await screen.findByTestId("new-menu"));
      expect(screen.getByTestId("new-menu-sheet")).toBeTruthy();
      await release();
      expect(screen.queryByTestId("howto-overlay")).toBeNull();
      await fireEvent.press(screen.getAllByLabelText("Cancel")[0]!);
      expect(screen.queryByTestId("howto-overlay")).toBeNull();
      await act(async () => jest.advanceTimersByTime(SHEET_CLOSE_MS));
      expect(screen.getByTestId("howto-overlay")).toBeTruthy();
    } finally {
      jest.useRealTimers();
    }
  });

  it("not on an unfocused screen, and opens once it is focused", async () => {
    focus.value = false;
    let refresh!: () => void;
    function Host() {
      const [, setN] = useState(0);
      refresh = () => setN((n) => n + 1);
      return <MenuScreen />;
    }
    await renderMenu(<Host />);
    expect(await screen.findByTestId("menu-headline")).toBeTruthy();
    await act(async () => {});
    expect(screen.queryByTestId("howto-overlay")).toBeNull();
    focus.value = true;
    await act(async () => refresh());
    expect(await screen.findByTestId("howto-overlay")).toBeTruthy();
  });
});
