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
jest.mock("../../data/api/catalog", () => require("../menu/testing/mocks").catalogModule);
jest.mock("../../data/api/family", () => require("../menu/testing/mocks").familyModule);
let mockOnline = true;
const mockPending: unknown[] = [];
jest.mock("../../data/offlineQueue", () => ({
  useOnline: () => mockOnline,
  isOnline: () => mockOnline,
  pendingOps: () => mockPending,
  flush: jest.fn(async () => {}),
  subscribeOnline: () => () => {},
}));

import { act, fireEvent, screen, waitFor, within } from "@testing-library/react-native";

import { ApiError } from "../../data/errors";
import { bumpHouseholdEpoch } from "../../data/householdEpoch";
import { catalogModule, familyModule, routerMock } from "../menu/testing/mocks";
import { addDays, pragueToday } from "../menu/prague";
import { renderMenu } from "../menu/testing/render";
import { defaultTodayMeal } from "./logic";
import { requestTodayQuestions } from "./menuMode";
import { makePick, item, TODAY_RECIPES } from "./testing/fixtures";
import { gestures, panDown, realtime, tapPlate, todayModule } from "./testing/mocks";
import { TodayScreen } from "./TodayScreen";
import { TodaySnackbar } from "./TodaySnackbar";

/** The today body and its snackbar, as MenuScreen renders them (the snackbar outside the scroll). */
const Today = () => (
  <>
    <TodayScreen />
    <TodaySnackbar />
  </>
);
import { resetTodayUndo } from "./useTodayPick";

// The undo store's 6 s timer must not outlive the test file.
afterEach(() => resetTodayUndo());

beforeEach(() => {
  jest.clearAllMocks();
  mockOnline = true;
  mockPending.length = 0;
  resetTodayUndo();
  gestures.pan = null;
  gestures.tap = null;
  catalogModule.getRecipes.mockImplementation(async (ids: string[]) => TODAY_RECIPES.filter((r) => ids.includes(r.id)));
  familyModule.listMembers.mockResolvedValue([
    { userId: "u1", displayName: "Anna", isMe: true, joinedAt: "" },
    { userId: "u2", displayName: "Petr", isMe: false, joinedAt: "" },
  ]);
  todayModule.todayGet.mockResolvedValue(null);
  todayModule.getTodayItems.mockResolvedValue([]);
  todayModule.getMyHouseholdId.mockResolvedValue("h1");
});

const showPick = async (pick = makePick()) => {
  todayModule.todayGet.mockResolvedValue(pick);
  todayModule.getTodayItems.mockResolvedValue([
    item("rice", "Rice"),
    item("chicken", "Chicken breast", { department: "meat", cost_czk: 238, packs: [{ size: 500, count: 2, priceCzk: 119 }] }),
  ]);
  await renderMenu(<Today />);
  await screen.findByText("Chicken with rice");
};

describe("empty state", () => {
  it("asks what to cook and opens the questions with the meal of this Prague hour", async () => {
    await renderMenu(<Today />);
    expect(await screen.findByText("What to cook today?")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("today-start"));
    const sheet = await screen.findByTestId("today-questions");
    expect(within(sheet).getByTestId(`today-meal-${defaultTodayMeal()}`)).toBeChecked();
    expect(within(sheet).getByTestId("today-time-any")).toBeChecked();
  });

  it("shows a partner's new pick live while the empty state is open", async () => {
    await renderMenu(<Today />);
    await screen.findByText("What to cook today?");
    await waitFor(() => expect(realtime.onChange).not.toBeNull());
    expect(realtime.householdId).toBe("h1");
    todayModule.todayGet.mockResolvedValue(makePick());
    await act(async () => realtime.onChange?.({ type: "RESYNC" }));
    expect(await screen.findByText("Chicken with rice")).toBeTruthy();
  });

  it("opens the questions at once when onboarding asked for them", async () => {
    requestTodayQuestions();
    await renderMenu(<Today />);
    expect(await screen.findByTestId("today-questions")).toBeTruthy();
  });
});

describe("questions", () => {
  it("picks with the answers and shows the dish with its list", async () => {
    todayModule.todayPick.mockResolvedValue(makePick({ maxMinutes: 40 }));
    await renderMenu(<Today />);
    await fireEvent.press(await screen.findByTestId("today-start"));
    await fireEvent.press(screen.getByTestId("today-meal-dinner"));
    await fireEvent.press(screen.getByTestId("today-time-40"));
    await fireEvent.press(screen.getByTestId("today-occasion-guests"));
    todayModule.getTodayItems.mockResolvedValue([item("rice", "Rice")]);
    await fireEvent.press(screen.getByTestId("today-confirm"));
    expect(todayModule.todayPick).toHaveBeenCalledWith({ meal: "dinner", maxMinutes: 40, occasion: "guests" });
    expect(await screen.findByText("Chicken with rice")).toBeTruthy();
    expect(await screen.findByTestId("item-rice")).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId("today-questions")).toBeNull());
  });

  it("offers breakfast in bed only for breakfast and drops it when the meal changes", async () => {
    todayModule.todayPick.mockResolvedValue(makePick({ meal: "lunch" }));
    await renderMenu(<Today />);
    await fireEvent.press(await screen.findByTestId("today-start"));
    await fireEvent.press(screen.getByTestId("today-meal-breakfast"));
    await fireEvent.press(screen.getByTestId("today-occasion-breakfast_in_bed"));
    expect(screen.queryByTestId("today-occasion-guests")).toBeNull();
    await fireEvent.press(screen.getByTestId("today-meal-lunch"));
    expect(screen.queryByTestId("today-occasion-breakfast_in_bed")).toBeNull();
    await fireEvent.press(screen.getByTestId("today-confirm"));
    expect(todayModule.todayPick).toHaveBeenCalledWith({ meal: "lunch", maxMinutes: null, occasion: null });
  });

  it("says when there is no connection and keeps the sheet open on an error", async () => {
    todayModule.todayPick.mockRejectedValue(new ApiError("internal", 500));
    await renderMenu(<Today />);
    await fireEvent.press(await screen.findByTestId("today-start"));
    await fireEvent.press(screen.getByTestId("today-confirm"));
    expect(await screen.findByText("Couldn't pick a dish. Please try again.")).toBeTruthy();
    expect(screen.getByTestId("today-questions")).toBeTruthy();
  });

  it("explains no_recipes: try another meal or check the allergies", async () => {
    todayModule.todayPick.mockRejectedValue(new ApiError("no_recipes", 409));
    await renderMenu(<Today />);
    await fireEvent.press(await screen.findByTestId("today-start"));
    await fireEvent.press(screen.getByTestId("today-confirm"));
    expect(await screen.findByText(/Try another meal or check the allergies/)).toBeTruthy();
  });
});

describe("the dish of the day", () => {
  it("shows the dish, servings, cost, full macros and the list grouped by department", async () => {
    await showPick();
    expect(screen.getByTestId("today-headline")).toHaveTextContent("Today's dinner");
    expect(screen.getByTestId("today-caption")).toHaveTextContent(/35 min.*3 servings.*280 Kč/);
    expect(screen.getByTestId("macro-chips")).toBeTruthy();
    expect(screen.getByTestId("today-macros")).toHaveTextContent("Per serving: Protein 31 g · Fat 6 g · Carbs 58 g · 410 kcal");
    expect(await screen.findByTestId("department-dry")).toBeTruthy();
    expect(screen.getByTestId("department-meat")).toBeTruthy();
    expect(screen.getByTestId("list-progress")).toHaveTextContent(/2/);
  });

  it("«Another dish» rerolls, and «Undo» brings the previous dish back", async () => {
    await showPick();
    todayModule.todayReroll.mockResolvedValueOnce(makePick({ recipeId: "r-soup", seen: ["r-rice", "r-soup"] }));
    await fireEvent.press(screen.getByTestId("today-reroll"));
    expect(todayModule.todayReroll).toHaveBeenLastCalledWith();
    expect(await screen.findByText("Lentil soup")).toBeTruthy();
    todayModule.todayReroll.mockResolvedValueOnce(makePick());
    await fireEvent.press(await screen.findByTestId("today-undo"));
    expect(todayModule.todayReroll).toHaveBeenLastCalledWith("r-rice");
    expect(await screen.findByText("Chicken with rice")).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId("today-undo")).toBeNull());
  });

  it("an undo that fails for the network keeps «Undo» to try again", async () => {
    await showPick();
    todayModule.todayReroll.mockResolvedValueOnce(makePick({ recipeId: "r-soup" }));
    await fireEvent.press(screen.getByTestId("today-reroll"));
    await screen.findByText("Lentil soup");
    todayModule.todayReroll.mockRejectedValueOnce(new ApiError("network", 0));
    await fireEvent.press(await screen.findByTestId("today-undo"));
    expect(await screen.findByTestId("today-undo")).toBeTruthy();
    todayModule.todayReroll.mockResolvedValueOnce(makePick());
    await fireEvent.press(screen.getByTestId("today-undo"));
    expect(todayModule.todayReroll).toHaveBeenLastCalledWith("r-rice");
    expect(await screen.findByText("Chicken with rice")).toBeTruthy();
  });

  it("a new reroll withdraws the pending «Undo» at once, so the two never race", async () => {
    await showPick();
    todayModule.todayReroll.mockResolvedValueOnce(makePick({ recipeId: "r-soup" }));
    await fireEvent.press(screen.getByTestId("today-reroll"));
    await screen.findByTestId("today-undo");
    let answer: (p: unknown) => void = () => {};
    todayModule.todayReroll.mockReturnValueOnce(new Promise((r) => { answer = r; }));
    await fireEvent.press(screen.getByTestId("today-reroll"));
    expect(screen.queryByTestId("today-undo")).toBeNull();
    await act(async () => answer(makePick({ recipeId: "r-oats" })));
    expect(await screen.findByText("Oatmeal with apple")).toBeTruthy();
  });

  it("switching household drops the pending undo", async () => {
    await showPick();
    todayModule.todayReroll.mockResolvedValueOnce(makePick({ recipeId: "r-soup" }));
    await fireEvent.press(screen.getByTestId("today-reroll"));
    expect(await screen.findByTestId("today-undo")).toBeTruthy();
    await act(async () => bumpHouseholdEpoch());
    expect(screen.queryByTestId("today-undo")).toBeNull();
  });

  it("an undo whose dish no longer fits says so and keeps the new dish", async () => {
    await showPick();
    todayModule.todayReroll.mockResolvedValueOnce(makePick({ recipeId: "r-soup" }));
    await fireEvent.press(screen.getByTestId("today-reroll"));
    await screen.findByText("Lentil soup");
    todayModule.todayReroll.mockRejectedValueOnce(new ApiError("not_eligible", 400));
    await fireEvent.press(await screen.findByTestId("today-undo"));
    expect(await screen.findByTestId("today-undo-error")).toHaveTextContent("The previous dish no longer fits — it can't be brought back.");
    expect(screen.getByText("Lentil soup")).toBeTruthy();
  });

  it("a swipe down past the threshold rerolls; a short one springs back", async () => {
    await showPick();
    todayModule.todayReroll.mockResolvedValue(makePick({ recipeId: "r-soup" }));
    await act(async () => panDown(30));
    expect(todayModule.todayReroll).not.toHaveBeenCalled();
    await act(async () => panDown(160));
    expect(todayModule.todayReroll).toHaveBeenCalledTimes(1);
    expect(await screen.findByText("Lentil soup")).toBeTruthy();
  });

  it("offline, a swipe down does not call the server and shows why", async () => {
    mockOnline = false;
    await showPick();
    await act(async () => panDown(160));
    expect(todayModule.todayReroll).not.toHaveBeenCalled();
    expect(screen.getByTestId("today-message")).toHaveTextContent(/No connection/);
    expect(screen.getByTestId("today-reroll")).toBeDisabled();
  });

  it("a tap on the plate opens the recipe; a swipe never does", async () => {
    await showPick();
    todayModule.todayReroll.mockResolvedValue(makePick({ recipeId: "r-soup" }));
    await act(async () => panDown(160));
    expect(routerMock.push).not.toHaveBeenCalled();
    expect(gestures.tap?.maxDistance).toBeLessThanOrEqual(10);
    await act(async () => tapPlate());
    expect(routerMock.push).toHaveBeenCalledWith("/recipe/today");
  });

  it("only lets the pull down start on the plate, so the stage's sides and corners still scroll the page", async () => {
    await showPick();
    // The default stage is 390 wide: the 236 plate leaves 77 pt either side, and 32 pt above and below.
    expect(gestures.pan?.hitSlop).toEqual({ left: -77, right: -77, top: -32, bottom: -32 });
    // An upward drag fails the pull at once and scrolls the page.
    expect(gestures.pan?.failOffsetY).toBe(-12);
    expect("block" in (gestures.pan ?? {})).toBe(true);
  });

  it("a tap opens the recipe only on the plate, not on the stage around it", async () => {
    await showPick();
    await act(async () => gestures.tap?.onActivate?.({ x: 12, y: 12 }));
    expect(routerMock.push).not.toHaveBeenCalled();
    await act(async () => gestures.tap?.onActivate?.({ x: 195, y: 150 }));
    expect(routerMock.push).toHaveBeenCalledWith("/recipe/today");
  });

  it("an old pick shows the banner and offers a new pick for today", async () => {
    await showPick(makePick({ pickedOn: addDays(pragueToday(), -1) }));
    const banner = screen.getByTestId("today-stale");
    expect(banner).toHaveTextContent(/This dish was picked on .+ — pick one for today\?/);
    await fireEvent.press(within(banner).getByTestId("today-stale-pick"));
    expect(await screen.findByTestId("today-questions")).toBeTruthy();
  });

  it("explains what was relaxed and the server's warnings", async () => {
    await showPick(makePick({ relaxed: ["time", "occasion"], warnings: ["repeats_allowed"] }));
    expect(screen.getByTestId("today-relaxed-time")).toBeTruthy();
    expect(screen.getByTestId("today-relaxed-occasion")).toBeTruthy();
    expect(screen.getByTestId("today-warning-repeats_allowed")).toHaveTextContent(/shown/);
  });
});

describe("the list", () => {
  it("ticks an item and shows a partner's tick live", async () => {
    await showPick();
    await fireEvent.press(await screen.findByTestId("item-rice"));
    expect(todayModule.setTodayChecked).toHaveBeenCalledWith("h1", "rice", true);
    expect(realtime.householdId).toBe("h1");
    await waitFor(() => expect(screen.getByTestId("item-rice")).toBeChecked());
    await act(async () => realtime.onChange?.({
      type: "UPDATE",
      row: { pick_household_id: "h1", product_id: "chicken", department: "meat", needed: 600, packs: [], cost_czk: 238, checked: true, checked_by: "u2" },
    }));
    await waitFor(() => expect(screen.getByTestId("item-chicken")).toBeChecked());
    expect(await screen.findByText("Petr got it")).toBeTruthy();
  });

  it("a reroll keeps the tick of a product the new dish still needs; new products start unticked", async () => {
    await showPick();
    todayModule.getTodayItems.mockResolvedValue([
      item("rice", "Rice", { checked: true, checked_by: "u2" }),
      item("onion", "Onion", { department: "produce" }),
    ]);
    todayModule.todayReroll.mockResolvedValueOnce(makePick({ recipeId: "r-soup" }));
    await fireEvent.press(screen.getByTestId("today-reroll"));
    await waitFor(() => expect(screen.getByTestId("item-rice")).toBeChecked());
    expect(screen.getByTestId("item-onion")).not.toBeChecked();
    expect(screen.queryByTestId("item-chicken")).toBeNull();
  });

  it("a reroll with no_recipes says why", async () => {
    await showPick();
    todayModule.todayReroll.mockRejectedValueOnce(new ApiError("no_recipes", 409));
    await fireEvent.press(screen.getByTestId("today-reroll"));
    expect(await screen.findByText(/Try another meal or check the allergies/)).toBeTruthy();
  });

  it("a partner's new pick refetches the dish and the list", async () => {
    await showPick();
    todayModule.todayGet.mockResolvedValue(makePick({ recipeId: "r-oats", meal: "breakfast" }));
    await act(async () => realtime.onChange?.({ type: "RESYNC" }));
    expect(await screen.findByText("Oatmeal with apple")).toBeTruthy();
    expect(todayModule.getTodayItems.mock.calls.length).toBeGreaterThan(1);
  });
});
