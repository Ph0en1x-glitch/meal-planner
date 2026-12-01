jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);
jest.mock("expo-localization", () => ({ getLocales: () => [{ languageTag: "en-US", languageCode: "en" }] }));
jest.mock("react-native-safe-area-context", () => require("react-native-safe-area-context/jest/mock").default);

import { fireEvent, screen } from "@testing-library/react-native";

import { NewMenuSheet } from "./NewMenuSheet";
import { renderMenu } from "./testing/render";

const setup = async (mealTypes: ("breakfast" | "lunch" | "snack" | "dinner")[] = ["breakfast", "dinner"]) => {
  const onConfirm = jest.fn();
  await renderMenu(<NewMenuSheet visible mealTypes={mealTypes} onConfirm={onConfirm} onClose={jest.fn()} />);
  return onConfirm;
};

it("confirms without occasions", async () => {
  const onConfirm = await setup();
  await fireEvent.press(screen.getByTestId("new-menu-confirm"));
  expect(onConfirm).toHaveBeenCalledWith([]);
});

it("passes the chosen occasions (day + meal + occasion)", async () => {
  const onConfirm = await setup();
  await fireEvent.press(screen.getByTestId("occasion-day-1"));
  await fireEvent.press(screen.getByTestId("occasion-meal-dinner"));
  await fireEvent.press(screen.getByTestId("occasion-romantic_dinner"));
  await fireEvent.press(screen.getByTestId("occasion-add"));
  await fireEvent.press(screen.getByTestId("occasion-day-3"));
  await fireEvent.press(screen.getByTestId("occasion-meal-breakfast"));
  await fireEvent.press(screen.getByTestId("occasion-breakfast_in_bed"));
  await fireEvent.press(screen.getByTestId("occasion-add"));
  await fireEvent.press(screen.getByTestId("new-menu-confirm"));
  expect(onConfirm).toHaveBeenCalledWith([
    { day: 1, meal: "dinner", occasion: "romantic_dinner" },
    { day: 3, meal: "breakfast", occasion: "breakfast_in_bed" },
  ]);
});

it("offers breakfast_in_bed only on breakfast and never offers snacks", async () => {
  await setup(["breakfast", "snack", "dinner"]);
  expect(screen.queryByTestId("occasion-meal-snack")).toBeNull();
  await fireEvent.press(screen.getByTestId("occasion-meal-breakfast"));
  expect(screen.getByTestId("occasion-breakfast_in_bed")).toBeTruthy();
  expect(screen.queryByTestId("occasion-birthday")).toBeNull();
  await fireEvent.press(screen.getByTestId("occasion-meal-dinner"));
  expect(screen.queryByTestId("occasion-breakfast_in_bed")).toBeNull();
  expect(screen.getByTestId("occasion-birthday")).toBeTruthy();
});

it("keeps one occasion per slot (a second pick on the same slot replaces the first)", async () => {
  const onConfirm = await setup();
  await fireEvent.press(screen.getByTestId("occasion-meal-dinner"));
  await fireEvent.press(screen.getByTestId("occasion-guests"));
  await fireEvent.press(screen.getByTestId("occasion-add"));
  await fireEvent.press(screen.getByTestId("occasion-birthday"));
  await fireEvent.press(screen.getByTestId("occasion-add"));
  await fireEvent.press(screen.getByTestId("new-menu-confirm"));
  expect(onConfirm).toHaveBeenCalledWith([{ day: 0, meal: "dinner", occasion: "birthday" }]);
});
