jest.mock("../../lib/supabase", () => require("../testing/mocks").supabaseModule);
jest.mock("@react-native-async-storage/async-storage", () => require("../testing/mocks").asyncStorageModule);
jest.mock("@react-native-community/netinfo", () => require("../testing/mocks").netInfoModule);

import { startNetworkWatch } from "../offlineQueue";
import { emitChange, mockState, mockSupabase, resetMocks, setConnected } from "../testing/mocks";
import { setChecked, subscribeShopping } from "./shopping";

let stop: () => void;
beforeEach(() => {
  resetMocks();
  stop = startNetworkWatch();
  setConnected(true);
});
afterEach(() => {
  stop();
  jest.useRealTimers();
});

it("setChecked updates by (plan_id, product_id) and asks for the rows back", async () => {
  mockState.results.push({ data: [{ id: 7 }], error: null, status: 200 });
  await expect(setChecked("p1", "milk", true)).resolves.toEqual({ queued: false });
  expect(mockState.calls).toEqual([
    {
      table: "shopping_list_items",
      ops: [["update", [{ checked: true }]], ["eq", ["plan_id", "p1"]], ["eq", ["product_id", "milk"]], ["select", ["id"]]],
    },
  ]);
});

describe("subscribeShopping", () => {
  it("gives each subscription its own topic; unsubscribe removes only that channel", () => {
    const off1 = subscribeShopping("p1", jest.fn());
    const off2 = subscribeShopping("p1", jest.fn());
    const [ch1, ch2] = mockState.channels;
    expect(ch1!.topic).not.toBe(ch2!.topic);
    for (const ch of [ch1!, ch2!]) {
      expect(ch.topic.startsWith("shopping:p1:")).toBe(true);
      // every listener is filtered by the plan; no unfiltered DELETE listener
      expect(ch.handlers.map((h) => h.filter.filter)).toEqual(ch.handlers.map(() => "plan_id=eq.p1"));
      expect(ch.handlers.some((h) => h.filter.event === "DELETE")).toBe(false);
    }
    off1();
    expect(mockSupabase.removeChannel).toHaveBeenCalledTimes(1);
    expect(mockSupabase.removeChannel).toHaveBeenLastCalledWith(ch1);
    off2();
    expect(mockSupabase.removeChannel).toHaveBeenLastCalledWith(ch2);
  });

  it("passes UPDATE rows through and coalesces an INSERT burst into one resync", () => {
    jest.useFakeTimers();
    const onChange = jest.fn();
    const off = subscribeShopping("p1", onChange);
    const ch = mockState.channels[0]!;
    const row = { id: 1, plan_id: "p1", product_id: "milk", checked: true };
    emitChange(ch, { eventType: "UPDATE", new: row });
    expect(onChange).toHaveBeenLastCalledWith({ type: "UPDATE", row });
    emitChange(ch, { eventType: "INSERT", new: { ...row, id: 2 } });
    emitChange(ch, { eventType: "INSERT", new: { ...row, id: 3 } });
    emitChange(ch, { eventType: "INSERT", new: { ...row, id: 4 } });
    jest.runAllTimers();
    expect(onChange.mock.calls.filter(([c]) => c.type === "RESYNC")).toHaveLength(1);
    off();
  });

  it("reports channel status to onStatus", () => {
    const onStatus = jest.fn();
    const off = subscribeShopping("p1", jest.fn(), onStatus);
    mockState.channels[0]!.statusCb?.("CHANNEL_ERROR");
    mockState.channels[0]!.statusCb?.("SUBSCRIBED");
    expect(onStatus.mock.calls.map(([s]) => s)).toEqual(["CHANNEL_ERROR", "SUBSCRIBED"]);
    off();
  });
});
