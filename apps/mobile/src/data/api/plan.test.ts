jest.mock("../../lib/supabase", () => require("../testing/mocks").supabaseModule);
jest.mock("@react-native-async-storage/async-storage", () => require("../testing/mocks").asyncStorageModule);
jest.mock("@react-native-community/netinfo", () => require("../testing/mocks").netInfoModule);

import { FunctionsFetchError, FunctionsHttpError } from "@supabase/supabase-js";

import { ApiError } from "../errors";
import { startNetworkWatch } from "../offlineQueue";
import { httpErrorContext, mockSupabase, resetMocks, setConnected } from "../testing/mocks";
import { generatePlan, getPlan, replaceSlot } from "./plan";

const plan = { id: "p1", days: [] };
let stop: () => void;

beforeEach(() => {
  resetMocks();
  stop = startNetworkWatch();
  setConnected(true);
});
afterEach(() => stop());

it("calls the plan function with the action body and returns the plan", async () => {
  mockSupabase.functions.invoke.mockResolvedValue({ data: { plan }, error: null });
  await expect(generatePlan([{ day: 1, meal: "dinner", occasion: "guests" }])).resolves.toEqual(plan);
  expect(mockSupabase.functions.invoke).toHaveBeenCalledWith("plan", {
    body: { action: "generate", occasions: [{ day: 1, meal: "dinner", occasion: "guests" }] },
  });
  await getPlan({ date: "2026-12-03" });
  expect(mockSupabase.functions.invoke).toHaveBeenLastCalledWith("plan", { body: { action: "get", date: "2026-12-03" } });
});

it("maps 404 not_found on get to null", async () => {
  mockSupabase.functions.invoke.mockResolvedValue({
    data: null,
    error: new FunctionsHttpError(httpErrorContext(404, { error: "not_found" })),
  });
  await expect(getPlan()).resolves.toBeNull();
});

it("maps 409 plan_outdated to ApiError('plan_outdated')", async () => {
  mockSupabase.functions.invoke.mockResolvedValue({
    data: null,
    error: new FunctionsHttpError(httpErrorContext(409, { error: "plan_outdated" })),
  });
  const err = await replaceSlot("p1", 2, "dinner").catch((e: unknown) => e);
  expect(err).toBeInstanceOf(ApiError);
  expect(err).toMatchObject({ code: "plan_outdated", status: 409 });
});

it("throws ApiError('offline') without fetching when offline", async () => {
  setConnected(false);
  await expect(generatePlan()).rejects.toMatchObject({ code: "offline" });
  await expect(getPlan()).rejects.toMatchObject({ code: "offline" });
  expect(mockSupabase.functions.invoke).not.toHaveBeenCalled();
});

it("maps a fetch failure to ApiError('network')", async () => {
  mockSupabase.functions.invoke.mockResolvedValue({ data: null, error: new FunctionsFetchError(new TypeError("Network request failed")) });
  await expect(getPlan()).rejects.toMatchObject({ code: "network" });
});

it("sends replace with an explicit recipeId only when one is given", async () => {
  mockSupabase.functions.invoke.mockResolvedValue({ data: { plan }, error: null });
  await replaceSlot("p1", 2, "dinner");
  expect(mockSupabase.functions.invoke).toHaveBeenLastCalledWith("plan", { body: { action: "replace", planId: "p1", day: 2, meal: "dinner" } });
  await replaceSlot("p1", 2, "dinner", "r-soup");
  expect(mockSupabase.functions.invoke).toHaveBeenLastCalledWith("plan", {
    body: { action: "replace", planId: "p1", day: 2, meal: "dinner", recipeId: "r-soup" },
  });
});

it("maps 400 not_eligible on replace with a recipeId to ApiError('not_eligible')", async () => {
  mockSupabase.functions.invoke.mockResolvedValue({
    data: null,
    error: new FunctionsHttpError(httpErrorContext(400, { error: "not_eligible" })),
  });
  await expect(replaceSlot("p1", 2, "dinner", "r-old")).rejects.toMatchObject({ code: "not_eligible", status: 400 });
});
