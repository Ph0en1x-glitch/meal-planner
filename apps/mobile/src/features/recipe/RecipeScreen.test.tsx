jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);
jest.mock("expo-localization", () => ({ getLocales: () => [{ languageTag: "en-US", languageCode: "en" }] }));
jest.mock("react-native-safe-area-context", () => require("react-native-safe-area-context/jest/mock").default);
jest.mock("react-native-worklets", () => require("../menu/testing/reanimatedMock").workletsModule);
jest.mock("react-native-reanimated", () => require("./testing/mocks").reanimatedModule);
jest.mock("expo-haptics", () => require("../menu/testing/mocks").hapticsModule);
jest.mock("expo-router", () => require("./testing/mocks").expoRouterModule);
jest.mock("../../lib/supabase", () => require("../../data/testing/mocks").supabaseModule);
jest.mock("../../data/api/plan", () => require("../menu/testing/mocks").planModule);
jest.mock("../../data/api/catalog", () => require("../menu/testing/mocks").catalogModule);
jest.mock("../../data/api/pantry", () => require("../menu/testing/mocks").pantryModule);
jest.mock("../../data/api/profile", () => require("./testing/mocks").profileModule);
let mockOnline = true;
jest.mock("../../data/offlineQueue", () => ({ useOnline: () => mockOnline, isOnline: () => mockOnline }));

import { act, fireEvent, screen, waitFor, within } from "@testing-library/react-native";
import { useState } from "react";
import { Pressable } from "react-native";

import type { Recipe } from "../../data/api/catalog";
import { ApiError } from "../../data/errors";
import { i18n } from "../../i18n";
import { launchFlight, resetFlight } from "../../lib/flight";
import { catalogModule, pantryModule, planModule } from "../menu/testing/mocks";
import { dinnerWeek, recipe, RECIPES } from "../menu/testing/fixtures";
import { renderMenu } from "../menu/testing/render";
import { resetWeekSelection } from "../menu/useWeek";
import { RecipeHero } from "./RecipeHeader";
import { RecipeScreen } from "./RecipeScreen";
import { profileModule, routeParams, routerMock } from "./testing/mocks";

const SOUP: Record<"en" | "ru" | "cs", Recipe> = {
  en: recipe("r-soup", "Lentil soup", {
    servings: 4,
    minutes: 40,
    kidFriendly: true,
    steps: ["Rinse the lentils.", "Simmer for 30 minutes."],
    macros: { protein: 24.4, fat: 13.6, carbs: 46.2, kcal: 409.6 },
    ingredients: [
      { productId: "lentils", quantity: 300, unit: "g", name: "Red lentils" },
      { productId: "eggs", quantity: 3, unit: "pcs", name: "Eggs" },
      { productId: "sour_cream", quantity: 200, unit: "g", name: "Sour cream" },
    ],
  }),
  ru: recipe("r-soup", "Чечевичный суп", {
    servings: 4,
    minutes: 40,
    kidFriendly: true,
    steps: ["Промойте чечевицу.", "Варите 30 минут."],
    macros: { protein: 24.4, fat: 13.6, carbs: 46.2, kcal: 409.6 },
    ingredients: [
      { productId: "lentils", quantity: 300, unit: "g", name: "Чечевица красная" },
      { productId: "eggs", quantity: 3, unit: "pcs", name: "Яйца" },
      { productId: "sour_cream", quantity: 200, unit: "g", name: "Сметана" },
    ],
  }),
  cs: recipe("r-soup", "Čočková polévka", {
    servings: 4,
    minutes: 40,
    macros: { protein: 24.4, fat: 13.6, carbs: 46.2, kcal: 409.6 },
  }),
};

beforeEach(() => {
  jest.clearAllMocks();
  resetWeekSelection();
  mockOnline = true;
  routeParams.day = "2";
  routeParams.meal = "dinner";
  catalogModule.getRecipes.mockImplementation(async (_ids: string[], lang: "en" | "ru" | "cs") =>
    RECIPES.map((r) => (r.id === "r-soup" ? SOUP[lang] ?? SOUP.en : r)),
  );
  pantryModule.getPantry.mockResolvedValue([
    { productId: "sour_cream", quantity: 200, product: { name: { ru: "Сметана", cs: "Smetana", en: "Sour cream" }, unit: "g", department: "dairy" } },
  ]);
  profileModule.getProfile.mockResolvedValue({ favorite_recipe_ids: ["r-other"] });
  planModule.getPlan.mockResolvedValue(dinnerWeek()); // day 2 dinner: cook of r-soup for 2 servings
});

afterEach(async () => {
  jest.useRealTimers();
  resetFlight();
  await i18n.changeLanguage("en");
});

/** The recipe screen, remounted (with the current route params) on a press of "remount". */
function Remountable() {
  const [n, setN] = useState(0);
  return (
    <>
      <Pressable testID="remount" onPress={() => setN(n + 1)} />
      <RecipeScreen key={n} />
    </>
  );
}

const show = async (lang: "en" | "ru" | "cs" = "en") => {
  await renderMenu(<RecipeScreen />, { lang });
  await screen.findByText(SOUP[lang].name);
};

describe("recipe", () => {
  it("shows the name, the four macro chips and the info chips", async () => {
    await show();
    const chips = screen.getByTestId("recipe-macros");
    for (const text of ["Protein 24 g", "Fat 14 g", "Carbs 46 g", "410 kcal"]) expect(within(chips).getByText(text)).toBeTruthy();
    expect(screen.getByText("40 min")).toBeTruthy();
    expect(screen.getByText("2 servings")).toBeTruthy();
    expect(screen.getByText("Kid-friendly")).toBeTruthy();
  });

  it("spells the macro names out (ru Белки/Жиры/Углеводы/ккал)", async () => {
    await show("ru");
    const chips = screen.getByTestId("recipe-macros");
    for (const text of ["Белки 24 г", "Жиры 14 г", "Углеводы 46 г", "410 ккал"]) expect(within(chips).getByText(text)).toBeTruthy();
  });

  it("spells the macro names out in Czech", async () => {
    await show("cs");
    const chips = screen.getByTestId("recipe-macros");
    for (const text of ["Bílkoviny 24 g", "Tuky 14 g", "Sacharidy 46 g", "410 kcal"]) expect(within(chips).getByText(text)).toBeTruthy();
  });

  it("scales ingredients to the slot's servings and marks what is at home", async () => {
    await show();
    // servings 2 of 4: 300 g → 150 g, 3 pcs → 1.5 pcs, 200 g → 100 g
    expect(within(screen.getByTestId("ingredient-lentils")).getByText("150 g")).toBeTruthy();
    expect(within(screen.getByTestId("ingredient-eggs")).getByText("1.5 pcs")).toBeTruthy();
    const cream = screen.getByTestId("ingredient-sour_cream");
    expect(within(cream).getByText("100 g")).toBeTruthy();
    expect(within(cream).getByText("at home")).toBeTruthy();
    expect(within(screen.getByTestId("ingredient-lentils")).queryByText("at home")).toBeNull();
  });

  it("shows the steps on the Steps tab and on Cook", async () => {
    await show();
    expect(screen.queryByText("Simmer for 30 minutes.")).toBeNull();
    await fireEvent.press(screen.getByText("Steps · 2"));
    expect(screen.getByText("Simmer for 30 minutes.")).toBeTruthy();
    await fireEvent.press(screen.getByText("Ingredients"));
    expect(screen.queryByText("Simmer for 30 minutes.")).toBeNull();
    await fireEvent.press(screen.getByTestId("recipe-cook"));
    expect(screen.getByText("Rinse the lentils.")).toBeTruthy();
  });

  it("goes back with the back button", async () => {
    await show();
    await fireEvent.press(screen.getByTestId("header-back"));
    expect(routerMock.back).toHaveBeenCalled();
  });
});

describe("replace", () => {
  it("on a cook calls replaceSlot and shows the new recipe", async () => {
    const next = dinnerWeek();
    next.days[2]!.slots[0]!.recipeId = "r-pasta";
    next.days[3]!.slots[0]!.recipeId = "r-pasta";
    planModule.replaceSlot.mockResolvedValue(next);
    await show();
    await fireEvent.press(screen.getByTestId("recipe-replace"));
    expect(planModule.replaceSlot).toHaveBeenCalledWith("plan-1", 2, "dinner");
    expect(await screen.findByText("Pasta primavera")).toBeTruthy();
  });

  it("updates the leftover with its cook", async () => {
    const next = dinnerWeek();
    next.days[2]!.slots[0]!.recipeId = "r-pasta";
    next.days[3]!.slots[0]!.recipeId = "r-pasta";
    planModule.replaceSlot.mockResolvedValue(next);
    await renderMenu(<Remountable />);
    await screen.findByText("Lentil soup");
    await fireEvent.press(screen.getByTestId("recipe-replace"));
    await screen.findByText("Pasta primavera");
    // The server now has the new plan: a refetch on remount must not bring the old week back.
    planModule.getPlan.mockResolvedValue(next);
    routeParams.day = "3";
    await fireEvent.press(screen.getByTestId("remount"));
    expect(await screen.findByText("Pasta primavera")).toBeTruthy();
    expect(screen.getByText("Leftovers change together with the cook")).toBeTruthy();
  });

  it("explains not_replaceable", async () => {
    planModule.replaceSlot.mockRejectedValue(new ApiError("not_replaceable", 409));
    await show();
    await fireEvent.press(screen.getByTestId("recipe-replace"));
    expect(await screen.findByText("This dish can't be swapped")).toBeTruthy();
  });

  it("treats a network error as offline", async () => {
    planModule.replaceSlot.mockRejectedValue(new ApiError("network", 0));
    await show();
    await fireEvent.press(screen.getByTestId("recipe-replace"));
    expect(await screen.findByText("You're offline: dishes can be swapped once you're back online")).toBeTruthy();
    expect(screen.getByText("Lentil soup")).toBeTruthy();
  });

  it("is disabled on a leftover with the changes-with-the-cook text", async () => {
    routeParams.day = "3";
    await show();
    expect(screen.getByTestId("recipe-replace")).toBeDisabled();
    expect(screen.getByText("Leftovers change together with the cook")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("recipe-replace"));
    expect(planModule.replaceSlot).not.toHaveBeenCalled();
  });

  it("offers to regenerate on plan_outdated", async () => {
    planModule.replaceSlot.mockRejectedValue(new ApiError("plan_outdated", 409));
    planModule.generatePlan.mockResolvedValue(dinnerWeek());
    await show();
    await fireEvent.press(screen.getByTestId("recipe-replace"));
    const dialog = await screen.findByTestId("outdated-dialog");
    expect(within(dialog).getByText("This menu is out of date")).toBeTruthy();
    const fresh = dinnerWeek();
    fresh.id = "plan-2";
    fresh.days[2]!.slots[0]!.recipeId = "r-salad";
    planModule.generatePlan.mockResolvedValue(fresh);
    await fireEvent.press(within(dialog).getByTestId("outdated-regenerate"));
    expect(planModule.generatePlan).toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByTestId("outdated-dialog")).toBeNull());
    expect(await screen.findByText("Greek salad")).toBeTruthy();
  });

  it("shows an error for another refusal", async () => {
    planModule.replaceSlot.mockRejectedValue(new ApiError("internal", 500));
    await show();
    await fireEvent.press(screen.getByTestId("recipe-replace"));
    expect(await screen.findByText("Couldn't swap the dish. Try again.")).toBeTruthy();
  });

  it("is disabled offline with a message", async () => {
    mockOnline = false;
    await show();
    expect(screen.getByTestId("recipe-replace")).toBeDisabled();
    expect(screen.getByText("You're offline: dishes can be swapped once you're back online")).toBeTruthy();
  });
});

describe("favorite", () => {
  it("toggles the recipe id in favorite_recipe_ids", async () => {
    await show();
    const heart = screen.getByTestId("recipe-favorite");
    expect(heart).not.toBeChecked();
    await fireEvent.press(heart);
    expect(profileModule.updateProfile).toHaveBeenLastCalledWith({ favorite_recipe_ids: ["r-other", "r-soup"] });
    await waitFor(() => expect(screen.getByTestId("recipe-favorite")).toBeChecked());
    await fireEvent.press(screen.getByTestId("recipe-favorite"));
    expect(profileModule.updateProfile).toHaveBeenLastCalledWith({ favorite_recipe_ids: ["r-other"] });
  });

  it("rolls back and says so when saving fails", async () => {
    profileModule.updateProfile.mockRejectedValueOnce(new ApiError("network", 0));
    await show();
    await fireEvent.press(screen.getByTestId("recipe-favorite"));
    expect(await screen.findByText("Couldn't save your favourite")).toBeTruthy();
    expect(screen.getByTestId("recipe-favorite")).not.toBeChecked();
  });
});

describe("language", () => {
  it("switches the name and the steps", async () => {
    await show();
    await fireEvent.press(screen.getByText("Steps · 2"));
    expect(screen.getByText("Rinse the lentils.")).toBeTruthy();
    await act(async () => {
      await i18n.changeLanguage("ru");
    });
    expect(await screen.findByText("Чечевичный суп")).toBeTruthy();
    expect(screen.getByText("Промойте чечевицу.")).toBeTruthy();
    expect(screen.queryByText("Rinse the lentils.")).toBeNull();
  });
});

describe("recipes that fail to load", () => {
  it("says so instead of loading forever", async () => {
    catalogModule.getRecipes.mockRejectedValue(new ApiError("internal", 500));
    await renderMenu(<RecipeScreen />);
    expect(await screen.findByText("Couldn't load the recipe")).toBeTruthy();
    expect(screen.queryByText("Loading…")).toBeNull();
  });

  it("names a recipe missing from the catalog", async () => {
    catalogModule.getRecipes.mockResolvedValue(RECIPES.filter((r) => r.id !== "r-soup"));
    await renderMenu(<RecipeScreen />);
    expect(await screen.findByText("Recipe unavailable")).toBeTruthy();
  });
});

describe("hero plate", () => {
  const rootRef = { current: null };

  it("waits hidden for a pending flight, then fades in after 250 ms without a layout", async () => {
    jest.useFakeTimers();
    launchFlight("r-soup", { x: 77, y: 300, width: 236, height: 236 });
    await renderMenu(<RecipeHero recipe={{ id: "r-soup", photoPath: null }} macros={null} rootRef={rootRef} name="Soup" />);
    expect(screen.getByTestId("recipe-plate", { includeHiddenElements: true })).toHaveProp("accessibilityElementsHidden", true);
    await act(async () => {
      jest.advanceTimersByTime(249);
    });
    expect(screen.getByTestId("recipe-plate", { includeHiddenElements: true })).toHaveProp("accessibilityElementsHidden", true);
    await act(async () => {
      jest.advanceTimersByTime(1);
    });
    expect(screen.getByTestId("recipe-plate", { includeHiddenElements: true })).toHaveProp("accessibilityElementsHidden", false);
  });

  it("shows the plate at once without a flight", async () => {
    await renderMenu(<RecipeHero recipe={{ id: "r-soup", photoPath: null }} macros={null} rootRef={rootRef} name="Soup" />);
    expect(screen.getByTestId("recipe-plate", { includeHiddenElements: true })).toHaveProp("accessibilityElementsHidden", false);
  });
});

describe("empty slot", () => {
  it("shows an empty plate with no actions", async () => {
    routeParams.day = "5";
    await renderMenu(<RecipeScreen />);
    expect(await screen.findByText("Nothing to cook here")).toBeTruthy();
    expect(screen.queryByTestId("recipe-replace")).toBeNull();
  });
});
