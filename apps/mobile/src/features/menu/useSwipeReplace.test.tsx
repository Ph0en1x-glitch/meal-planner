jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);
jest.mock("expo-localization", () => ({ getLocales: () => [{ languageTag: "en-US", languageCode: "en" }] }));
jest.mock("../../lib/supabase", () => require("../../data/testing/mocks").supabaseModule);
jest.mock("../../data/api/plan", () => require("./testing/mocks").planModule);
jest.mock("../../data/offlineQueue", () => ({ useOnline: () => true, isOnline: () => true }));

import { act } from "@testing-library/react-native";

import { queryKeys } from "../../data/queryClient";
import { dinnerWeek } from "./testing/fixtures";
import { planModule } from "./testing/mocks";
import { renderMenuHook } from "./testing/render";
import { MESSAGE_MS, UNDO_MS, useSwipeReplace } from "./useSwipeReplace";
import { flattenSlots } from "./week";

it("starts no toast timer when it is unmounted before the replace answers", async () => {
  let resolve: (p: unknown) => void = () => {};
  planModule.replaceSlot.mockReturnValueOnce(new Promise((r) => { resolve = r; }));
  const plan = dinnerWeek();
  const { result, unmount } = await renderMenuHook(useSwipeReplace, {
    seed: (qc) => qc.setQueryData(queryKeys.plan(), plan),
  });
  const slot = flattenSlots(plan, new Map()).find((s) => s.day === 2 && s.meal === "dinner")!;
  const timers = jest.spyOn(globalThis, "setTimeout");
  let pending: Promise<string | null> = Promise.resolve(null);
  await act(async () => {
    pending = result.current.replace(slot);
  });
  unmount();
  await act(async () => {
    resolve(plan);
    await pending;
  });
  expect(timers.mock.calls.filter(([, ms]) => ms === UNDO_MS || ms === MESSAGE_MS)).toEqual([]);
  expect(planModule.replaceSlot).toHaveBeenCalledWith("plan-1", 2, "dinner");
  timers.mockRestore();
});
