jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);
jest.mock("expo-localization", () => ({ getLocales: () => [{ languageTag: "en-US", languageCode: "en" }] }));
jest.mock("../../lib/supabase", () => require("../../data/testing/mocks").supabaseModule);
jest.mock("../../data/api/plan", () => require("./testing/mocks").planModule);
jest.mock("../../data/api/catalog", () => require("./testing/mocks").catalogModule);

import { act, waitFor } from "@testing-library/react-native";

import { catalogModule, planModule } from "./testing/mocks";
import { RECIPES, dinnerWeek } from "./testing/fixtures";
import { renderMenuHook } from "./testing/render";
import { resetWeekSelection, useWeek } from "./useWeek";

beforeEach(() => {
  jest.clearAllMocks();
  resetWeekSelection();
  catalogModule.getRecipes.mockResolvedValue(RECIPES);
});

it("loads the plan, attaches recipes and selects today", async () => {
  planModule.getPlan.mockResolvedValue(dinnerWeek());
  const { result } = await renderMenuHook(() => useWeek());
  await waitFor(() => expect(result.current.slots[2]?.recipe?.name).toBe("Lentil soup"));
  expect(result.current.plan?.id).toBe("plan-1");
  expect(result.current.selected).toEqual({ day: 2, meal: "dinner" });
  expect(result.current.current?.recipe?.id).toBe("r-soup");
  expect(catalogModule.getRecipes).toHaveBeenCalledWith(
    expect.arrayContaining(["r-goulash", "r-soup", "r-pasta", "r-salad"]),
    "en",
  );
});

it("next/prev move through slots in order and stop at the ends", async () => {
  planModule.getPlan.mockResolvedValue(dinnerWeek());
  const { result } = await renderMenuHook(() => useWeek());
  await waitFor(() => expect(result.current.plan).not.toBeNull());

  await act(() => result.current.next());
  expect(result.current.selected).toEqual({ day: 3, meal: "dinner" });
  await act(() => result.current.prev());
  await act(() => result.current.prev());
  expect(result.current.selected).toEqual({ day: 1, meal: "dinner" });

  await act(() => result.current.select({ day: 0, meal: "dinner" }));
  await act(() => result.current.prev());
  expect(result.current.selected).toEqual({ day: 0, meal: "dinner" });

  await act(() => result.current.select({ day: 6, meal: "dinner" }));
  await act(() => result.current.next());
  expect(result.current.selected).toEqual({ day: 6, meal: "dinner" });
  expect(result.current.index).toBe(6);
});

it("returns plan null (and no slots) when there is no plan", async () => {
  planModule.getPlan.mockResolvedValue(null);
  const { result } = await renderMenuHook(() => useWeek());
  await waitFor(() => expect(result.current.isLoading).toBe(false));
  expect(result.current.plan).toBeNull();
  expect(result.current.slots).toEqual([]);
  expect(result.current.current).toBeNull();
});
