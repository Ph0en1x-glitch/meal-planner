jest.mock("../lib/supabase", () => require("./testing/mocks").supabaseModule);
jest.mock("@react-native-async-storage/async-storage", () => require("./testing/mocks").asyncStorageModule);
jest.mock("@react-native-community/netinfo", () => require("./testing/mocks").netInfoModule);

import { mockState, resetMocks, setConnected } from "./testing/mocks";

type Queue = typeof import("./offlineQueue");
const QUEUE_KEY = "mp.offlineQueue.v1";
const ok = { data: null, error: null, status: 204 };
const netFail = { data: null, error: { message: "TypeError: Network request failed", code: "" }, status: 0 };

function load(): Queue {
  return require("./offlineQueue") as Queue;
}
const flushPromises = () => new Promise((r) => setTimeout(r, 0));

let stop: (() => void) | undefined;
beforeEach(() => {
  jest.resetModules();
  resetMocks();
});
afterEach(() => stop?.());

it("replays queued ops in order after reconnect", async () => {
  const q = load();
  stop = q.startNetworkWatch();
  setConnected(false);
  await q.enqueue({ kind: "setChecked", itemId: 1, checked: true });
  await q.enqueue({ kind: "setPantryQuantity", productId: "milk", quantity: 2 });
  await q.enqueue({ kind: "setChecked", itemId: 1, checked: false });
  expect(mockState.calls).toHaveLength(0);

  mockState.results.push(ok, { ...ok, status: 201 }, ok);
  setConnected(true); // reconnect triggers flush
  await q.flush();
  await flushPromises();
  expect(mockState.calls.map((c) => [c.table, c.ops[0]])).toEqual([
    ["shopping_list_items", ["update", [{ checked: true }]]],
    ["pantry_items", ["insert", [{ product_id: "milk", quantity: 2 }]]],
    ["shopping_list_items", ["update", [{ checked: false }]]],
  ]);
  expect(JSON.parse(mockState.storage.get(QUEUE_KEY) ?? "null")).toEqual([]);
});

it("stops on a network failure and keeps the remaining ops", async () => {
  const q = load();
  stop = q.startNetworkWatch();
  setConnected(false);
  await q.enqueue({ kind: "setChecked", itemId: 1, checked: true });
  await q.enqueue({ kind: "setChecked", itemId: 2, checked: true });
  await q.enqueue({ kind: "setChecked", itemId: 3, checked: true });
  mockState.results.push(ok, netFail, netFail); // reconnect flush, then our explicit flush retries #2
  setConnected(true);
  await q.flush();
  await flushPromises();
  expect(q.pendingOps()).toEqual([
    { kind: "setChecked", itemId: 2, checked: true },
    { kind: "setChecked", itemId: 3, checked: true },
  ]);
  expect(JSON.parse(mockState.storage.get(QUEUE_KEY) ?? "null")).toHaveLength(2);
});

it("drops an op that fails with a 4xx and logs it", async () => {
  const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
  const q = load();
  stop = q.startNetworkWatch();
  setConnected(false);
  await q.enqueue({ kind: "removePantry", productId: "x" });
  await q.enqueue({ kind: "setChecked", itemId: 9, checked: true });
  mockState.results.push({ data: null, error: { code: "42501", message: "denied" }, status: 403 }, ok);
  setConnected(true);
  await q.flush();
  await flushPromises();
  expect(q.pendingOps()).toEqual([]);
  expect(mockState.calls).toHaveLength(2);
  expect(warn).toHaveBeenCalled();
  warn.mockRestore();
});

it("survives a reload: a persisted queue is replayed by a fresh module", async () => {
  let q = load();
  stop = q.startNetworkWatch();
  setConnected(false);
  await q.enqueue({ kind: "setChecked", itemId: 5, checked: true });
  stop();

  jest.resetModules(); // app restart: module state is gone, AsyncStorage stays
  mockState.netListeners.clear();
  q = load();
  stop = q.startNetworkWatch();
  mockState.results.push(ok);
  setConnected(true);
  await q.flush();
  await flushPromises();
  expect(mockState.calls).toEqual([
    { table: "shopping_list_items", ops: [["update", [{ checked: true }]], ["eq", ["id", 5]]] },
  ]);
  expect(q.pendingOps()).toEqual([]);
});
