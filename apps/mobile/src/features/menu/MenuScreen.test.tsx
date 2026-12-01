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

import { fireEvent, screen, within } from "@testing-library/react-native";

import { tokens } from "../../theme";
import { MenuScreen } from "./MenuScreen";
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
    await fireEvent.press(screen.getByTestId("plate-hero"));
    expect(routerMock.push).toHaveBeenCalledWith("/recipe/2/dinner");
  });

  it("shows the recipe's per-serving protein and kcal on the hero chips", async () => {
    catalogModule.getRecipes.mockResolvedValue(
      RECIPES.map((r) => (r.id === "r-soup" ? { ...r, macros: { protein: 24.4, fat: 14, carbs: 46, kcal: 409.6 } } : r)),
    );
    await show(dinnerWeek());
    await screen.findByText("Lentil soup");
    const chips = screen.getByTestId("macro-chips");
    expect(within(chips).getByText("P 24 g")).toBeTruthy();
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
