jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);
jest.mock("expo-localization", () => ({ getLocales: () => [{ languageTag: "en-US", languageCode: "en" }] }));
jest.mock("react-native-safe-area-context", () => require("react-native-safe-area-context/jest/mock").default);
jest.mock("react-native-worklets", () => require("../menu/testing/reanimatedMock").workletsModule);
jest.mock("react-native-reanimated", () => require("../recipe/testing/mocks").reanimatedModule);
jest.mock("expo-haptics", () => require("../menu/testing/mocks").hapticsModule);
jest.mock("expo-router", () => require("../recipe/testing/mocks").expoRouterModule);
jest.mock("../../lib/supabase", () => require("../../data/testing/mocks").supabaseModule);
jest.mock("../../data/api/today", () => require("./testing/mocks").todayModule);
jest.mock("../../data/api/catalog", () => require("../menu/testing/mocks").catalogModule);
jest.mock("../../data/api/pantry", () => require("../menu/testing/mocks").pantryModule);
jest.mock("../../data/api/profile", () => require("../recipe/testing/mocks").profileModule);
let mockOnline = true;
jest.mock("../../data/offlineQueue", () => ({ useOnline: () => mockOnline, isOnline: () => mockOnline }));

import { fireEvent, screen, waitFor } from "@testing-library/react-native";

import { ApiError } from "../../data/errors";
import { catalogModule, pantryModule } from "../menu/testing/mocks";
import { renderMenu } from "../menu/testing/render";
import { profileModule, routerMock } from "../recipe/testing/mocks";
import { makePick, TODAY_RECIPES } from "./testing/fixtures";
import { todayModule } from "./testing/mocks";
import { TodayRecipeScreen } from "./TodayRecipeScreen";
import { resetTodayUndo } from "./useTodayPick";

// The undo store's 6 s timer must not outlive the test file.
afterEach(() => resetTodayUndo());

beforeEach(() => {
  jest.clearAllMocks();
  mockOnline = true;
  resetTodayUndo();
  catalogModule.getRecipes.mockImplementation(async (ids: string[]) => TODAY_RECIPES.filter((r) => ids.includes(r.id)));
  pantryModule.getPantry.mockResolvedValue([]);
  profileModule.getProfile.mockResolvedValue({ favorite_recipe_ids: [] });
  todayModule.todayGet.mockResolvedValue(makePick());
});

it("shows the dish of the day's recipe for the pick's servings, with the today price", async () => {
  await renderMenu(<TodayRecipeScreen />);
  expect(await screen.findByText("Chicken with rice")).toBeTruthy();
  expect(screen.getByText("3 servings")).toBeTruthy();
  // 300 g of a 1000 g pack for 42 Kč + 600 g of 1000 g for 238 Kč, over 4 recipe servings.
  expect(screen.getByText("39 Kč/serving")).toBeTruthy();
  // ingredients scaled to the pick's 3 servings (recipe is for 4): 300 g → 225 g
  expect(screen.getByTestId("ingredient-rice")).toHaveTextContent(/225/);
  // the week's replace button is not here
  expect(screen.queryByTestId("recipe-replace")).toBeNull();
});

it("«Another dish» rerolls the dish of the day and offers «Undo»", async () => {
  await renderMenu(<TodayRecipeScreen />);
  await screen.findByText("Chicken with rice");
  todayModule.todayReroll.mockResolvedValueOnce(makePick({ recipeId: "r-soup" }));
  await fireEvent.press(screen.getByTestId("today-recipe-reroll"));
  expect(todayModule.todayReroll).toHaveBeenCalledWith();
  expect(await screen.findByText("Lentil soup")).toBeTruthy();
  todayModule.todayReroll.mockResolvedValueOnce(makePick());
  await fireEvent.press(await screen.findByTestId("today-undo"));
  expect(todayModule.todayReroll).toHaveBeenLastCalledWith("r-rice");
  expect(await screen.findByText("Chicken with rice")).toBeTruthy();
});

it("offline the reroll is off and says why", async () => {
  mockOnline = false;
  await renderMenu(<TodayRecipeScreen />);
  await screen.findByText("Chicken with rice");
  expect(screen.getByTestId("today-recipe-reroll")).toBeDisabled();
  expect(screen.getByTestId("today-message")).toHaveTextContent(/No connection/);
});

it("a reroll error is shown and the dish stays", async () => {
  await renderMenu(<TodayRecipeScreen />);
  await screen.findByText("Chicken with rice");
  todayModule.todayReroll.mockRejectedValueOnce(new ApiError("internal", 500));
  await fireEvent.press(screen.getByTestId("today-recipe-reroll"));
  await waitFor(() => expect(screen.getByTestId("today-message")).toHaveTextContent("Couldn't pick a dish. Please try again."));
  expect(screen.getByText("Chicken with rice")).toBeTruthy();
});

it("has the favourite heart; a failed save shows its error in the message", async () => {
  profileModule.getProfile.mockResolvedValue({ favorite_recipe_ids: [] });
  profileModule.updateProfile.mockRejectedValueOnce(new ApiError("internal", 500));
  await renderMenu(<TodayRecipeScreen />);
  await screen.findByText("Chicken with rice");
  await waitFor(() => expect(screen.getByTestId("recipe-favorite")).toBeEnabled());
  await fireEvent.press(screen.getByTestId("recipe-favorite"));
  expect(profileModule.updateProfile).toHaveBeenCalledWith({ favorite_recipe_ids: ["r-rice"] });
  await waitFor(() => expect(screen.getByTestId("today-message")).toHaveTextContent("Couldn't save your favourite"));
});

it("without a dish of the day says so and goes back", async () => {
  todayModule.todayGet.mockResolvedValue(null);
  await renderMenu(<TodayRecipeScreen />);
  expect(await screen.findByText("Dish not found")).toBeTruthy();
  await fireEvent.press(screen.getByTestId("header-back"));
  expect(routerMock.back).toHaveBeenCalled();
});
