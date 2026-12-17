jest.mock("../../lib/supabase", () => require("../testing/mocks").supabaseModule);
jest.mock("@react-native-async-storage/async-storage", () => require("../testing/mocks").asyncStorageModule);
jest.mock("@react-native-community/netinfo", () => require("../testing/mocks").netInfoModule);

import { FunctionsFetchError, FunctionsHttpError } from "@supabase/supabase-js";

import { ApiError } from "../errors";
import { clearQueue, flush, pendingOps, startNetworkWatch } from "../offlineQueue";
import { emitChange, httpErrorContext, mockState, mockSupabase, resetMocks, setConnected } from "../testing/mocks";
import {
  type DayPickDto,
  getMyHouseholdId,
  getTodayItems,
  setTodayChecked,
  subscribeToday,
  todayGet,
  todayPick,
  todayReroll,
} from "./today";

const pick: DayPickDto = {
  pickedOn: "2026-12-17", createdAt: "2026-12-17T16:00:00Z", meal: "dinner", maxMinutes: 40, occasion: null,
  recipeId: "chicken_rice", servings: 4, seen: ["chicken_rice"],
  shopping: { items: [], totalCzk: 0 }, warnings: [], relaxed: [],
};

let stop: () => void;
beforeEach(async () => {
  resetMocks();
  stop = startNetworkWatch();
  setConnected(true);
  await clearQueue();
});
afterEach(() => {
  stop();
  jest.useRealTimers();
});

describe("today actions", () => {
  it("today_pick sends only the given answers and returns the pick", async () => {
    mockSupabase.functions.invoke.mockResolvedValue({ data: { pick }, error: null });
    await expect(todayPick({ meal: "dinner", maxMinutes: 40 })).resolves.toEqual(pick);
    expect(mockSupabase.functions.invoke).toHaveBeenLastCalledWith("plan", {
      body: { action: "today_pick", meal: "dinner", maxMinutes: 40 },
    });
    await todayPick({ meal: "breakfast", maxMinutes: null, occasion: "breakfast_in_bed" });
    expect(mockSupabase.functions.invoke).toHaveBeenLastCalledWith("plan", {
      body: { action: "today_pick", meal: "breakfast", occasion: "breakfast_in_bed" },
    });
  });

  it("today_reroll sends the recipe id only for an undo", async () => {
    mockSupabase.functions.invoke.mockResolvedValue({ data: { pick }, error: null });
    await todayReroll();
    expect(mockSupabase.functions.invoke).toHaveBeenLastCalledWith("plan", { body: { action: "today_reroll" } });
    await todayReroll("goulash");
    expect(mockSupabase.functions.invoke).toHaveBeenLastCalledWith("plan", { body: { action: "today_reroll", recipeId: "goulash" } });
  });

  it("today_get maps 404 not_found to null and passes other errors on", async () => {
    mockSupabase.functions.invoke.mockResolvedValueOnce({ data: { pick }, error: null });
    await expect(todayGet()).resolves.toEqual(pick);
    expect(mockSupabase.functions.invoke).toHaveBeenLastCalledWith("plan", { body: { action: "today_get" } });
    mockSupabase.functions.invoke.mockResolvedValueOnce({
      data: null, error: new FunctionsHttpError(httpErrorContext(404, { error: "not_found" })),
    });
    await expect(todayGet()).resolves.toBeNull();
    mockSupabase.functions.invoke.mockResolvedValueOnce({
      data: null, error: new FunctionsHttpError(httpErrorContext(500, { error: "internal" })),
    });
    await expect(todayGet()).rejects.toMatchObject({ code: "internal", status: 500 });
  });

  it("maps 409 no_recipes (nothing passes the allergens and kid mode) to ApiError('no_recipes')", async () => {
    mockSupabase.functions.invoke.mockResolvedValue({
      data: null, error: new FunctionsHttpError(httpErrorContext(409, { error: "no_recipes" })),
    });
    await expect(todayPick({ meal: "breakfast" })).rejects.toMatchObject({ code: "no_recipes", status: 409 });
  });

  it("maps an undo of an ineligible recipe to ApiError('not_eligible')", async () => {
    mockSupabase.functions.invoke.mockResolvedValue({
      data: null, error: new FunctionsHttpError(httpErrorContext(400, { error: "not_eligible" })),
    });
    const err = await todayReroll("goulash").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ code: "not_eligible", status: 400 });
  });

  it("throws offline without a request, network on a fetch failure, internal without a pick", async () => {
    setConnected(false);
    await expect(todayPick({ meal: "lunch" })).rejects.toMatchObject({ code: "offline" });
    await expect(todayGet()).rejects.toMatchObject({ code: "offline" });
    expect(mockSupabase.functions.invoke).not.toHaveBeenCalled();
    setConnected(true);
    mockSupabase.functions.invoke.mockResolvedValueOnce({ data: null, error: new FunctionsFetchError(new TypeError("Network request failed")) });
    await expect(todayReroll()).rejects.toMatchObject({ code: "network" });
    mockSupabase.functions.invoke.mockResolvedValueOnce({ data: { plan: {} }, error: null });
    await expect(todayReroll()).rejects.toMatchObject({ code: "internal" });
  });
});

describe("today list", () => {
  it("reads the household's items with product names, as list rows keyed by the household", async () => {
    mockState.results.push({
      data: [{
        pick_household_id: "h1", product_id: "rice", department: "dry", needed: "300", packs: [{ size: 1000, count: 1, priceCzk: 42 }], cost_czk: "42",
        checked: true, checked_by: "u2", products: { name: { ru: "Рис", cs: "Rýže", en: "Rice" }, unit: "g" },
      }],
    });
    await expect(getTodayItems()).resolves.toEqual([{
      id: 0, plan_id: "h1", product_id: "rice", department: "dry", needed: 300,
      packs: [{ size: 1000, count: 1, priceCzk: 42 }], cost_czk: 42, checked: true, checked_by: "u2",
      product: { name: { ru: "Рис", cs: "Rýže", en: "Rice" }, unit: "g" },
    }]);
    expect(mockState.calls[0]!.table).toBe("day_pick_items");
    expect(mockState.calls[0]!.ops.map(([m]) => m)).toEqual(["select", "order", "order"]);
  });

  it("maps a read error like the other tables", async () => {
    mockState.results.push({ data: null, error: { message: "Network request failed" }, status: 0 });
    await expect(getTodayItems()).rejects.toMatchObject({ code: "network" });
  });

  it("setTodayChecked writes only `checked`, keyed by (pick_household_id, product_id)", async () => {
    mockState.results.push({ data: [{ product_id: "rice" }] });
    await expect(setTodayChecked("h1", "rice", true)).resolves.toEqual({ queued: false });
    expect(mockState.calls).toEqual([
      {
        table: "day_pick_items",
        ops: [
          ["update", [{ checked: true }]], ["eq", ["pick_household_id", "h1"]], ["eq", ["product_id", "rice"]],
          ["select", ["product_id"]],
        ],
      },
    ]);
  });

  it("getMyHouseholdId asks my_household_id; none is no_household", async () => {
    mockState.rpcResults.push({ data: "h1" });
    await expect(getMyHouseholdId()).resolves.toBe("h1");
    expect(mockSupabase.rpc).toHaveBeenCalledWith("my_household_id");
    mockState.rpcResults.push({ data: null });
    await expect(getMyHouseholdId()).rejects.toMatchObject({ code: "no_household" });
  });

  it("setTodayChecked is queued offline and replayed on reconnect; a gone item is not_found", async () => {
    setConnected(false);
    await expect(setTodayChecked("h1", "rice", true)).resolves.toEqual({ queued: true });
    expect(pendingOps()).toEqual([{ kind: "setTodayChecked", householdId: "h1", productId: "rice", checked: true }]);
    mockState.results.push({ data: [{ product_id: "rice" }] });
    setConnected(true);
    await flush();
    expect(pendingOps()).toEqual([]);
    expect(mockState.calls).toHaveLength(1);

    mockState.results.push({ data: [] });
    await expect(setTodayChecked("h1", "gone", true)).rejects.toMatchObject({ code: "not_found" });
  });
});

describe("subscribeToday", () => {
  it("listens to the household's pick and items, filtered by household, each call on its own channel", () => {
    const off1 = subscribeToday("h1", jest.fn());
    const off2 = subscribeToday("h1", jest.fn());
    const [ch1, ch2] = mockState.channels;
    expect(ch1!.topic).not.toBe(ch2!.topic);
    expect(ch1!.topic.startsWith("today:h1:")).toBe(true);
    const handlers = ch1!.handlers.map((h) => `${h.filter.table}:${h.filter.event}:${h.filter.filter}`).sort();
    expect(handlers).toEqual([
      "day_pick_items:INSERT:pick_household_id=eq.h1",
      "day_pick_items:UPDATE:pick_household_id=eq.h1",
      "day_picks:*:household_id=eq.h1",
    ]);
    off1();
    expect(mockSupabase.removeChannel).toHaveBeenLastCalledWith(ch1);
    off2();
    expect(mockSupabase.removeChannel).toHaveBeenLastCalledWith(ch2);
  });

  it("passes item UPDATEs through and coalesces inserts and pick changes into one resync", () => {
    jest.useFakeTimers();
    const onChange = jest.fn();
    const off = subscribeToday("h1", onChange);
    const ch = mockState.channels[0]!;
    const row = { pick_household_id: "h1", product_id: "rice", checked: true, checked_by: "u2" };
    emitChange(ch, { eventType: "UPDATE", new: row });
    expect(onChange).toHaveBeenLastCalledWith({ type: "UPDATE", row });
    emitChange(ch, { eventType: "UPDATE", new: { household_id: "h1", recipe_id: "goulash" } }); // day_picks (event *)
    emitChange(ch, { eventType: "INSERT", new: { ...row, product_id: "onion" } });
    emitChange(ch, { eventType: "INSERT", new: { ...row, product_id: "milk" } });
    jest.runAllTimers();
    expect(onChange.mock.calls.filter(([c]) => c.type === "RESYNC")).toHaveLength(1);
    off();
  });

  it("reports channel status", () => {
    const onStatus = jest.fn();
    const off = subscribeToday("h1", jest.fn(), onStatus);
    mockState.channels[0]!.statusCb?.("CHANNEL_ERROR");
    mockState.channels[0]!.statusCb?.("SUBSCRIBED");
    expect(onStatus.mock.calls.map(([s]) => s)).toEqual(["CHANNEL_ERROR", "SUBSCRIBED"]);
    off();
  });
});
