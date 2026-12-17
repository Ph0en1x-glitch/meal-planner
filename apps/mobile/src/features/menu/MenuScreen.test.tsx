jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);
jest.mock("expo-localization", () => ({ getLocales: () => [{ languageTag: "en-US", languageCode: "en" }] }));
jest.mock("react-native-safe-area-context", () => require("react-native-safe-area-context/jest/mock").default);
jest.mock("react-native-worklets", () => require("./testing/reanimatedMock").workletsModule);
jest.mock("react-native-reanimated", () => require("./testing/reanimatedMock").reanimatedModule);
jest.mock("expo-haptics", () => require("./testing/mocks").hapticsModule);
jest.mock("expo-router", () => require("./testing/mocks").expoRouterModule);
jest.mock("../../lib/supabase", () => require("../../data/testing/mocks").supabaseModule);
jest.mock("../../data/api/plan", () => require("./testing/mocks").planModule);
jest.mock("../../data/api/catalog", () => require("./testing/mocks").catalogModule);
jest.mock("../../data/api/family", () => require("./testing/mocks").familyModule);
jest.mock("../../data/api/pantry", () => require("./testing/mocks").pantryModule);
jest.mock("../../data/api/profile", () => require("./testing/mocks").profileModule);
let mockOnline = true;
jest.mock("../../data/offlineQueue", () => ({ useOnline: () => mockOnline, isOnline: () => mockOnline }));
jest.mock("react-native-gesture-handler", () => require("./testing/reanimatedMock").gestureHandlerModule);

import { act, fireEvent, screen, within } from "@testing-library/react-native";

import { ApiError } from "../../data/errors";
import { tokens } from "../../theme";
import { MenuScreen } from "./MenuScreen";
import { gesturesOf, pan, tap, touchWithoutPan } from "./testing/gestures";
import { catalogModule, familyModule, pantryModule, planModule, profileModule, routerMock } from "./testing/mocks";
import { RECIPES, dinnerWeek, makePlan } from "./testing/fixtures";
import { renderMenu } from "./testing/render";
import { resetWeekSelection } from "./useWeek";
import { weekdayIndex } from "./week";

const WEEKDAYS_EN = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

beforeEach(() => {
  jest.clearAllMocks();
  resetWeekSelection();
  mockOnline = true;
  catalogModule.getRecipes.mockResolvedValue(RECIPES);
  familyModule.listMembers.mockResolvedValue([]);
  pantryModule.getPantry.mockResolvedValue([]);
  profileModule.getProfile.mockResolvedValue({
    weekly_budget_czk: 1500, meal_types: ["dinner"], macro_preference: "balanced", kid_mode: false,
    blocked_group_ids: [], blocked_product_ids: [],
  });
});

const show = async (plan: ReturnType<typeof makePlan> | null) => {
  planModule.getPlan.mockResolvedValue(plan);
  await renderMenu(<MenuScreen />);
};

describe("no plan", () => {
  it("shows an invitation card with the make-the-menu button", async () => {
    planModule.generatePlan.mockResolvedValue(dinnerWeek());
    await show(null);
    const card = await screen.findByTestId("menu-empty");
    await fireEvent.press(within(card).getByText("Make the week's menu"));
    expect(planModule.generatePlan).toHaveBeenCalled();
    expect(await screen.findByText("Lentil soup")).toBeTruthy();
  });
});

describe("legacy plan", () => {
  it("renders a week where every row is a cook with servings null", async () => {
    const legacy = makePlan({
      mealTypes: ["breakfast", "lunch", "dinner"],
      minCooks: 0,
      days: Object.fromEntries(
        Array.from({ length: 7 }, (_, d) => [
          d,
          (["breakfast", "lunch", "dinner"] as const).map((meal) => ({
            meal, kind: "cook" as const, recipeId: "r-goulash", servings: null,
          })),
        ]),
      ),
    });
    await show(legacy);
    expect(await screen.findByText("Goulash with potatoes")).toBeTruthy();
    expect(screen.getByTestId("week-strip")).toBeTruthy();
  });
});

describe("hero", () => {
  it("shows today's recipe and opens the recipe on a plate tap", async () => {
    await show(dinnerWeek());
    expect(await screen.findByText("Lentil soup")).toBeTruthy();
    expect(screen.getByTestId("hero-label")).toHaveTextContent(/Cook/);
    await tap(screen.getByTestId("plate-stage"), 195, 150);
    expect(routerMock.push).toHaveBeenCalledWith("/recipe/2/dinner");
  });

  it("opens the recipe on a tap the pans saw but never activated on (the Android tap bug)", async () => {
    await show(dinnerWeek());
    await screen.findByText("Lentil soup");
    const stage = screen.getByTestId("plate-stage");
    // Every touch ends both pans (finalize without activation); that must not count as a swipe.
    await touchWithoutPan(stage, "x");
    await touchWithoutPan(stage, "y");
    await tap(stage, 195, 150);
    expect(routerMock.push).toHaveBeenCalledWith("/recipe/2/dinner");
  });

  it("races the tap against both pans in one detector", async () => {
    await show(dinnerWeek());
    await screen.findByText("Lentil soup");
    const stage = screen.getByTestId("plate-stage");
    expect((stage.props.testGesture as { type: string }).type).toBe("competing");
    expect(gesturesOf(stage).map((g) => g.type).sort()).toEqual(["pan", "pan", "tap"]);
  });

  it("fails the tap once the finger moves more than 10 pt", async () => {
    await show(dinnerWeek());
    await screen.findByText("Lentil soup");
    const tapGesture = gesturesOf(screen.getByTestId("plate-stage")).find((g) => g.type === "tap");
    expect(tapGesture?.config?.maxDistance).toBe(10);
  });

  it("never opens the recipe from a pan, nor from a tap right after one", async () => {
    await show(dinnerWeek());
    await screen.findByText("Lentil soup");
    const stage = screen.getByTestId("plate-stage");
    await pan(stage, "x", 20);
    await tap(stage, 195, 150);
    expect(routerMock.push).not.toHaveBeenCalled();
  });

  it("does not open the recipe from a tap on a side plate", async () => {
    await show(dinnerWeek());
    await screen.findByText("Lentil soup");
    await tap(screen.getByTestId("plate-stage"), 20, 150);
    expect(routerMock.push).not.toHaveBeenCalled();
  });

  it("opens the recipe from the accessibility activate action", async () => {
    await show(dinnerWeek());
    await screen.findByText("Lentil soup");
    await fireEvent(screen.getByTestId("plate-hero"), "accessibilityAction", { nativeEvent: { actionName: "activate" } });
    expect(routerMock.push).toHaveBeenCalledWith("/recipe/2/dinner");
  });

  it("shows the recipe's per-serving protein and kcal on the hero chips, with full names", async () => {
    catalogModule.getRecipes.mockResolvedValue(
      RECIPES.map((r) => (r.id === "r-soup" ? { ...r, macros: { protein: 24.4, fat: 14, carbs: 46, kcal: 409.6 } } : r)),
    );
    await show(dinnerWeek());
    await screen.findByText("Lentil soup");
    const chips = screen.getByTestId("macro-chips");
    expect(within(chips).getByText("Protein 24 g")).toBeTruthy();
    expect(within(chips).getByText("410 kcal")).toBeTruthy();
  });

  it("shows the empty plate and a hint for an empty slot", async () => {
    await show(dinnerWeek());
    await screen.findByText("Lentil soup");
    await fireEvent.press(screen.getByTestId("week-day-5"));
    expect(screen.getByTestId("empty-plate")).toBeTruthy();
    expect(screen.getByText(/Nothing planned/)).toBeTruthy();
  });

  it("labels a leftover with its cook's weekday and meal", async () => {
    const plan = dinnerWeek();
    await show(plan);
    await screen.findByText("Lentil soup");
    await fireEvent.press(screen.getByTestId("week-day-1"));
    const weekday = WEEKDAYS_EN[weekdayIndex(plan.days[0]!.date)];
    expect(screen.getByTestId("hero-label")).toHaveTextContent(`Leftovers from ${weekday} dinner`);
  });

  it("labels a quick slot as quick", async () => {
    await show(
      makePlan({
        mealTypes: ["breakfast", "dinner"],
        days: { 2: [{ meal: "breakfast", kind: "quick", recipeId: "r-oats" }, { meal: "dinner", kind: "empty" }] },
      }),
    );
    await screen.findByTestId("week-strip");
    await fireEvent.press(screen.getByTestId("week-day-2"));
    expect(await screen.findByText("Oatmeal with apple")).toBeTruthy();
    expect(screen.getByTestId("hero-label")).toHaveTextContent(/Quick/);
  });
});

describe("week strip", () => {
  it("highlights today and selects a day's first slot on tap", async () => {
    await show(dinnerWeek());
    await screen.findByText("Lentil soup");
    expect(screen.getByTestId("week-day-label-2")).toHaveStyle({ color: tokens.olive });
    expect(screen.getByTestId("week-day-label-4")).not.toHaveStyle({ color: tokens.olive });
    await fireEvent.press(screen.getByTestId("week-day-4"));
    expect(screen.getByTestId("hero-title")).toHaveTextContent("Pasta primavera");
  });
});

describe("warnings", () => {
  it("explains not_enough_cooks with minCooks", async () => {
    await show(dinnerWeek({ warnings: ["not_enough_cooks"], minCooks: 5 }));
    expect(await screen.findByTestId("warning-not_enough_cooks")).toHaveTextContent(/\b5\b/);
  });

  it("explains not_enough_recipes", async () => {
    await show(dinnerWeek({ warnings: ["not_enough_recipes"] }));
    expect(await screen.findByTestId("warning-not_enough_recipes")).toHaveTextContent(/recipes/i);
  });

  it("shows the budget card in tomato with the overspend", async () => {
    await show(dinnerWeek({ overBudgetCzk: 120, totalCzk: 1620 }));
    const card = await screen.findByTestId("budget-card");
    expect(card).toHaveStyle({ backgroundColor: tokens.tomato });
    expect(card).toHaveTextContent(/120/);
  });

  it("shows the savings and the total against the budget when under it", async () => {
    await show(dinnerWeek({ totalCzk: 1092 }));
    const card = await screen.findByTestId("budget-card");
    await within(card).findByText(/408/);
    expect(card).toHaveTextContent(/1,092/);
    expect(card).toHaveTextContent(/1,500/);
    expect(card).not.toHaveStyle({ backgroundColor: tokens.tomato });
  });
});

describe("stale plan and recipe fallbacks", () => {
  it("offers a new menu when the plan's week is over", async () => {
    await show(dinnerWeek({ todayDay: 9 }));
    const card = await screen.findByTestId("menu-stale");
    expect(card).toHaveTextContent(/ended/i);
  });

  it("does not show the stale card for the current week", async () => {
    await show(dinnerWeek());
    await screen.findByText("Lentil soup");
    expect(screen.queryByTestId("menu-stale")).toBeNull();
  });

  it("says the recipe could not be loaded when getRecipes fails", async () => {
    catalogModule.getRecipes.mockRejectedValue(new Error("network"));
    await show(dinnerWeek());
    expect(await screen.findByText("Couldn't load the recipe")).toBeTruthy();
  });

  it("says the recipe is unavailable when it is missing from the catalog", async () => {
    catalogModule.getRecipes.mockResolvedValue(RECIPES.filter((r) => r.id !== "r-soup"));
    await show(dinnerWeek());
    expect(await screen.findByText("Recipe unavailable")).toBeTruthy();
  });
});

describe("new menu sheet", () => {
  it("passes the chosen occasion to generatePlan", async () => {
    planModule.generatePlan.mockResolvedValue(dinnerWeek());
    await show(dinnerWeek());
    await screen.findByText("Lentil soup");
    await fireEvent.press(screen.getByTestId("new-menu"));
    await fireEvent.press(await screen.findByTestId("occasion-day-2"));
    await fireEvent.press(screen.getByTestId("occasion-meal-dinner"));
    await fireEvent.press(screen.getByTestId("occasion-guests"));
    await fireEvent.press(screen.getByTestId("occasion-add"));
    await fireEvent.press(screen.getByTestId("new-menu-confirm"));
    expect(planModule.generatePlan).toHaveBeenCalledWith([{ day: 2, meal: "dinner", occasion: "guests" }]);
  });

  it("keeps the occasion pickers disabled until the profile has loaded, and uses its meals", async () => {
    let resolveProfile: (v: unknown) => void = () => {};
    profileModule.getProfile.mockReturnValue(new Promise((r) => (resolveProfile = r)));
    await show(dinnerWeek());
    await screen.findByText("Lentil soup");
    await fireEvent.press(screen.getByTestId("new-menu"));
    expect(await screen.findByTestId("occasion-day-0")).toBeDisabled();
    expect(screen.queryByTestId("occasion-meal-dinner")).toBeNull();
    resolveProfile({
      weekly_budget_czk: 1500, meal_types: ["breakfast", "dinner"], macro_preference: "balanced", kid_mode: false,
      blocked_group_ids: [], blocked_product_ids: [],
    });
    expect(await screen.findByTestId("occasion-meal-breakfast")).toBeTruthy();
    expect(screen.getByTestId("occasion-day-0")).not.toBeDisabled();
  });
});

describe("rest of the screen", () => {
  it("links the pantry banner to the pantry tab", async () => {
    pantryModule.getPantry.mockResolvedValue([{ productId: "milk", quantity: 1, product: { name: { en: "Milk", cs: "Mléko", ru: "Молоко" }, unit: "ml", department: "dairy" } }]);
    await show(dinnerWeek());
    expect(await screen.findByTestId("pantry-banner-text")).toHaveTextContent("milk"); // same banner as the list
    await fireEvent.press(await screen.findByTestId("pantry-banner"));
    expect(routerMock.navigate).toHaveBeenCalledWith("/pantry");
  });

  it("shows the family's initials", async () => {
    familyModule.listMembers.mockResolvedValue([
      { userId: "a", displayName: "Anna", isMe: true, joinedAt: "" },
      { userId: "b", displayName: "Petr", isMe: false, joinedAt: "" },
    ]);
    await show(dinnerWeek());
    const avatars = await screen.findByTestId("family-avatars");
    expect(await within(avatars).findByText("A")).toBeTruthy();
    expect(within(avatars).getByText("P")).toBeTruthy();
    expect(avatars.props.accessibilityLabel).toBe("Family: Anna, Petr");
  });

  it("disables the new-menu button offline", async () => {
    mockOnline = false;
    await show(dinnerWeek());
    const button = await screen.findByTestId("new-menu");
    expect(button).toBeDisabled();
  });
});

describe("swipe down to replace", () => {
  const weekWith = (day2: string, id = "plan-1") => {
    const p = dinnerWeek();
    const day = p.days[2]!;
    return { ...p, id, days: p.days.map((d) => (d === day ? { ...d, slots: [{ ...d.slots[0]!, recipeId: day2 }] } : d)) };
  };

  const swipeDown = async (distance = 140) => pan(screen.getByTestId("plate-stage"), "y", distance, 0);

  it("replaces the cook, shows the new dish and offers an undo that restores the previous recipe", async () => {
    await show(dinnerWeek());
    await screen.findByText("Lentil soup");
    planModule.replaceSlot.mockResolvedValueOnce(weekWith("r-pasta", "plan-1"));
    await swipeDown();
    expect(planModule.replaceSlot).toHaveBeenCalledWith("plan-1", 2, "dinner");
    expect(await screen.findByText("Pasta primavera")).toBeTruthy();
    const snack = screen.getByTestId("swipe-undo");
    expect(within(snack).getByText("Dish replaced")).toBeTruthy();
    // pinned above the tab bar, outside the scrolling page
    expect(within(screen.getByTestId("menu-scroll")).queryByTestId("swipe-undo")).toBeNull();

    planModule.replaceSlot.mockResolvedValueOnce(weekWith("r-soup", "plan-1"));
    await fireEvent.press(within(snack).getByText("Undo"));
    expect(planModule.replaceSlot).toHaveBeenLastCalledWith("plan-1", 2, "dinner", "r-soup");
    expect(await screen.findByText("Lentil soup")).toBeTruthy();
    expect(screen.queryByTestId("swipe-undo")).toBeNull();
  });

  it("takes the undo away after 6 seconds", async () => {
    jest.useFakeTimers({ advanceTimers: true });
    try {
      await show(dinnerWeek());
      await screen.findByText("Lentil soup");
      planModule.replaceSlot.mockResolvedValueOnce(weekWith("r-pasta"));
      await swipeDown();
      await screen.findByText("Pasta primavera");
      await act(async () => jest.advanceTimersByTime(5900));
      expect(screen.getByTestId("swipe-undo")).toBeTruthy();
      await act(async () => jest.advanceTimersByTime(200));
      expect(screen.queryByTestId("swipe-undo")).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });

  it("says the old dish cannot come back when the undo is not_eligible", async () => {
    await show(dinnerWeek());
    await screen.findByText("Lentil soup");
    planModule.replaceSlot.mockResolvedValueOnce(weekWith("r-pasta"));
    await swipeDown();
    await screen.findByText("Pasta primavera");
    planModule.replaceSlot.mockRejectedValueOnce(new ApiError("not_eligible", 400));
    await fireEvent.press(within(screen.getByTestId("swipe-undo")).getByText("Undo"));
    expect(await screen.findByText(/previous dish no longer fits/)).toBeTruthy();
    expect(screen.getByText("Pasta primavera")).toBeTruthy();
  });

  it("keeps the dish and shows the error when the replace fails", async () => {
    await show(dinnerWeek());
    await screen.findByText("Lentil soup");
    planModule.replaceSlot.mockRejectedValueOnce(new ApiError("internal", 500));
    await swipeDown();
    expect(await screen.findByText("Couldn't replace the dish")).toBeTruthy();
    expect(screen.getByText("Lentil soup")).toBeTruthy();
    expect(screen.queryByTestId("swipe-undo")).toBeNull();
  });

  it("does not call the server for a leftover or an empty slot and shows a hint", async () => {
    await show(dinnerWeek());
    await screen.findByText("Lentil soup");
    await fireEvent.press(screen.getByTestId("week-day-3"));
    await swipeDown();
    expect(planModule.replaceSlot).not.toHaveBeenCalled();
    expect(screen.getByText("Leftovers change together with their cooked dish")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("week-day-5"));
    await swipeDown();
    expect(planModule.replaceSlot).not.toHaveBeenCalled();
    expect(screen.getByText("It's empty here — make the menu again")).toBeTruthy();
  });

  it("is unavailable offline", async () => {
    mockOnline = false;
    await show(dinnerWeek());
    await screen.findByText("Lentil soup");
    await swipeDown();
    expect(planModule.replaceSlot).not.toHaveBeenCalled();
    expect(screen.getByText("You can't replace a dish offline")).toBeTruthy();
  });

  it("ignores a short pull", async () => {
    await show(dinnerWeek());
    await screen.findByText("Lentil soup");
    await swipeDown(30);
    expect(planModule.replaceSlot).not.toHaveBeenCalled();
    expect(screen.queryByTestId("swipe-toast")).toBeNull();
  });

  it("replaces a quick meal too", async () => {
    const quickWeek = (recipeId: string) => makePlan({
      mealTypes: ["breakfast", "dinner"],
      days: { 2: [{ meal: "breakfast", kind: "quick", recipeId }, { meal: "dinner", kind: "empty" }] },
    });
    await show(quickWeek("r-oats"));
    await screen.findByTestId("week-strip");
    await fireEvent.press(screen.getByTestId("week-day-2"));
    await screen.findByText("Oatmeal with apple");
    planModule.replaceSlot.mockResolvedValueOnce(quickWeek("r-salad"));
    await swipeDown();
    expect(planModule.replaceSlot).toHaveBeenCalledWith("plan-1", 2, "breakfast");
    expect(await screen.findByText("Greek salad")).toBeTruthy();
  });

  it("brings the plate back when the replace returns the same dish", async () => {
    await show(dinnerWeek());
    await screen.findByText("Lentil soup");
    planModule.replaceSlot.mockResolvedValueOnce(weekWith("r-soup"));
    await swipeDown();
    await screen.findByTestId("swipe-undo");
    expect(screen.getByTestId("hero-plate")).toHaveStyle({ opacity: 1 });
  });

  it("only lets the pull down start on the centre plate, so the sides still scroll the page", async () => {
    await show(dinnerWeek());
    await screen.findByText("Lentil soup");
    const down = gesturesOf(screen.getByTestId("plate-stage")).find((g) => g.type === "pan" && "activeOffsetY" in (g.config ?? {}));
    // The default stage is 390 wide: the 236 plate leaves 77 pt either side, and 32 pt above and below.
    expect(down?.config?.hitSlop).toEqual({ left: -77, right: -77, top: -32, bottom: -32 });
  });

  it("blocks the page scroll with the vertical pan too", async () => {
    await show(dinnerWeek());
    await screen.findByText("Lentil soup");
    const pans = gesturesOf(screen.getByTestId("plate-stage")).filter((g) => g.type === "pan");
    expect(pans.every((g) => "block" in (g.config ?? {}))).toBe(true);
  });
});
