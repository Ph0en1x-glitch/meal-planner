jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);
jest.mock("expo-localization", () => ({ getLocales: () => [{ languageTag: "en-US", languageCode: "en" }] }));
jest.mock("react-native-safe-area-context", () => require("react-native-safe-area-context/jest/mock").default);

import { fireEvent, screen } from "@testing-library/react-native";
import { useState } from "react";
import { Pressable } from "react-native";

import { NewMenuSheet, weekdayOfNewDay } from "./NewMenuSheet";
import { renderMenu } from "./testing/render";

const setup = async (mealTypes: ("breakfast" | "lunch" | "snack" | "dinner")[] = ["breakfast", "dinner"]) => {
  const onConfirm = jest.fn();
  await renderMenu(<NewMenuSheet visible mealTypes={mealTypes} onConfirm={onConfirm} onClose={jest.fn()} />);
  return onConfirm;
};

it("starts again from the first day and the default meal after closing", async () => {
  function Harness() {
    const [visible, setVisible] = useState(true);
    return (
      <>
        <Pressable testID="toggle" onPress={() => setVisible((v) => !v)} />
        <NewMenuSheet visible={visible} mealTypes={["breakfast", "dinner"]} onConfirm={jest.fn()} onClose={() => setVisible(false)} />
      </>
    );
  }
  await renderMenu(<Harness />);
  await fireEvent.press(screen.getByTestId("occasion-day-4"));
  await fireEvent.press(screen.getByTestId("occasion-meal-breakfast"));
  expect(screen.getByTestId("occasion-day-4")).toBeChecked();
  expect(screen.getByTestId("occasion-meal-breakfast")).toBeChecked();
  await fireEvent.press(screen.getByTestId("toggle"));
  await fireEvent.press(screen.getByTestId("toggle"));
  expect(screen.getByTestId("occasion-day-0")).toBeChecked();
  expect(screen.getByTestId("occasion-meal-dinner")).toBeChecked();
});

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

it("weekdayOfNewDay counts from tomorrow in Prague near midnight", () => {
  // 23:30 UTC Sun Dec 6 is 00:30 Mon Dec 7 in Prague: the new plan's day 0 is Tue Dec 8 (index 1, Mon = 0).
  expect(weekdayOfNewDay(0, new Date("2026-12-06T23:30:00Z"))).toBe(1);
  expect(weekdayOfNewDay(6, new Date("2026-12-06T23:30:00Z"))).toBe(0);
  // 22:30 UTC is 23:30 Sun in Prague: day 0 is Mon Dec 7.
  expect(weekdayOfNewDay(0, new Date("2026-12-06T22:30:00Z"))).toBe(0);
});
