jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);
jest.mock("expo-localization", () => ({ getLocales: () => [{ languageTag: "en-US", languageCode: "en" }] }));
jest.mock("../../lib/supabase", () => require("../../data/testing/mocks").supabaseModule);
jest.mock("../../data/api/plan", () => require("./testing/mocks").planModule);
jest.mock("../../data/offlineQueue", () => ({ useOnline: () => true, isOnline: () => true }));

import { act } from "@testing-library/react-native";

beforeEach(() => jest.clearAllMocks());

import { ApiError } from "../../data/errors";
import { bumpHouseholdEpoch } from "../../data/householdEpoch";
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
  await unmount();
  await act(async () => {
    resolve(plan);
    await pending;
  });
  expect(timers.mock.calls.filter(([, ms]) => ms === UNDO_MS || ms === MESSAGE_MS)).toEqual([]);
  expect(planModule.replaceSlot).toHaveBeenCalledWith("plan-1", 2, "dinner");
  timers.mockRestore();
});

const replaced = (plan: ReturnType<typeof dinnerWeek>, recipeId: string) => ({
  ...plan,
  days: plan.days.map((d) => (d.day === 2 ? { ...d, slots: d.slots.map((s) => (s.meal === "dinner" ? { ...s, recipeId } : s)) } : d)),
});

async function replacedWeek() {
  const plan = dinnerWeek();
  const hook = await renderMenuHook(useSwipeReplace, { seed: (qc) => qc.setQueryData(queryKeys.plan(), plan) });
  const slot = flattenSlots(plan, new Map()).find((s) => s.day === 2 && s.meal === "dinner")!;
  planModule.replaceSlot.mockResolvedValueOnce(replaced(plan, "r-pasta"));
  await act(async () => {
    await hook.result.current.replace(slot);
  });
  return { ...hook, plan, previous: slot.recipeId! };
}

it("an undo that fails for the network keeps «Undo» so it can be tried again", async () => {
  const { result, previous, unmount } = await replacedWeek();
  expect(result.current.toast?.kind).toBe("undo");
  planModule.replaceSlot.mockRejectedValueOnce(new ApiError("network", 0));
  await act(async () => {
    await result.current.undo();
  });
  expect(result.current.toast?.kind).toBe("undo");
  planModule.replaceSlot.mockResolvedValueOnce(dinnerWeek());
  await act(async () => {
    await result.current.undo();
  });
  expect(planModule.replaceSlot).toHaveBeenLastCalledWith("plan-1", 2, "dinner", previous);
  expect(planModule.replaceSlot).toHaveBeenCalledTimes(3);
  await unmount();
});

it("drops the undo after a household switch", async () => {
  const { result, unmount } = await replacedWeek();
  await act(async () => bumpHouseholdEpoch());
  expect(result.current.toast).toBeNull();
  await act(async () => {
    await result.current.undo();
  });
  expect(planModule.replaceSlot).toHaveBeenCalledTimes(1);
  await unmount();
});
