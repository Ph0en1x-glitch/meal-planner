jest.mock("../lib/supabase", () => require("./testing/mocks").supabaseModule);
jest.mock("@react-native-async-storage/async-storage", () => require("./testing/mocks").asyncStorageModule);
jest.mock("@react-native-community/netinfo", () => require("./testing/mocks").netInfoModule);

import { mockState, resetMocks, setConnected } from "./testing/mocks";

type Queue = typeof import("./offlineQueue");
const QUEUE_KEY = "mp.offlineQueue.v2";
const ok = { data: null, error: null, status: 204 };
const okRows = { data: [{ id: 1 }], error: null, status: 200 };
const netFail = { data: null, error: { message: "TypeError: Network request failed", code: "" }, status: 0 };
const denied = { data: null, error: { code: "42501", message: "denied" }, status: 403 };

const check = (productId: string, checked = true) => ({ kind: "setChecked" as const, planId: "p1", productId, checked });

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

function online(q: Queue, connected: boolean) {
  stop = q.startNetworkWatch();
  setConnected(!connected);
  setConnected(connected);
}

it("replays queued ops in order after reconnect", async () => {
  const q = load();
  online(q, false);
  await expect(q.enqueue(check("milk"))).resolves.toEqual({ queued: true });
  await q.enqueue({ kind: "setPantryQuantity", productId: "milk", quantity: 2 });
  await q.enqueue(check("milk", false));
  expect(mockState.calls).toHaveLength(0);

  mockState.results.push(okRows, { ...ok, status: 201 }, okRows);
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
  online(q, false);
  await q.enqueue(check("a"));
  await q.enqueue(check("b"));
  await q.enqueue(check("c"));
  mockState.results.push(okRows, netFail, netFail); // reconnect flush, then our explicit flush retries #2
  setConnected(true);
  await q.flush();
  await flushPromises();
  expect(q.pendingOps()).toEqual([check("b"), check("c")]);
  expect(JSON.parse(mockState.storage.get(QUEUE_KEY) ?? "null")).toHaveLength(2);
});

it("survives a reload: a persisted queue is replayed by a fresh module", async () => {
  let q = load();
  online(q, false);
  await q.enqueue(check("eggs"));
  stop?.();

  jest.resetModules(); // app restart: module state is gone, AsyncStorage stays
  mockState.netListeners.clear();
  q = load();
  online(q, false);
  mockState.results.push(okRows);
  setConnected(true);
  await q.flush();
  await flushPromises();
  expect(mockState.calls).toHaveLength(1);
  expect(q.pendingOps()).toEqual([]);
});

describe("the caller's own op reports its result", () => {
  it("online success resolves { queued: false }", async () => {
    const q = load();
    online(q, true);
    mockState.results.push(okRows);
    await expect(q.enqueue(check("milk"))).resolves.toEqual({ queued: false });
  });

  it("online 4xx rejects with the ApiError and emits a dropped event", async () => {
    const q = load();
    online(q, true);
    const dropped = jest.fn();
    const unsubscribe = q.subscribeDropped(dropped);
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    mockState.results.push(denied);
    await expect(q.enqueue({ kind: "removePantry", productId: "x" })).rejects.toMatchObject({ name: "ApiError", status: 403 });
    expect(dropped).toHaveBeenCalledWith({ kind: "removePantry", productId: "x" }, expect.objectContaining({ status: 403 }));
    expect(q.pendingOps()).toEqual([]);
    unsubscribe();
    warn.mockRestore();
  });

  it("an UPDATE that matches 0 rows (RLS-denied or gone) is ApiError('not_found')", async () => {
    const q = load();
    online(q, true);
    jest.spyOn(console, "warn").mockImplementation(() => {});
    mockState.results.push({ data: [], error: null, status: 200 });
    await expect(q.enqueue(check("milk"))).rejects.toMatchObject({ code: "not_found" });
    expect(q.pendingOps()).toEqual([]);
  });

  it("online network failure resolves { queued: true } and keeps the op", async () => {
    const q = load();
    online(q, true);
    mockState.results.push(netFail);
    await expect(q.enqueue(check("milk"))).resolves.toEqual({ queued: true });
    expect(q.pendingOps()).toEqual([check("milk")]);
  });

  it("offline resolves { queued: true } immediately without a request", async () => {
    const q = load();
    online(q, false);
    await expect(q.enqueue(check("milk"))).resolves.toEqual({ queued: true });
    expect(mockState.calls).toHaveLength(0);
  });
});

it("clearQueue during a running replay drops the queue and keeps ops enqueued afterwards", async () => {
  const q = load();
  online(q, false);
  await q.enqueue(check("a"));
  await q.enqueue(check("b"));
  let release!: () => void;
  mockState.results.push(() => new Promise((r) => (release = () => r(okRows))));
  setConnected(true); // replay starts; op a is in flight
  await flushPromises();
  const cleared = q.clearQueue();
  await flushPromises();
  expect(q.pendingOps()).toEqual([]);
  mockState.results.push(okRows);
  const third = q.enqueue(check("c"));
  release();
  await cleared;
  await expect(third).resolves.toEqual({ queued: false });
  expect(mockState.calls).toHaveLength(2);
  const products = mockState.calls.map((c) => c.ops.filter(([m]) => m === "eq").map(([, a]) => a[1]).join("/"));
  expect(products).toEqual(["p1/a", "p1/c"]); // b was never sent
  expect(q.pendingOps()).toEqual([]);
  expect(JSON.parse(mockState.storage.get(QUEUE_KEY) ?? "null")).toEqual([]);
});

it("an op cleared while its own persist is still pending settles its caller (no hang)", async () => {
  const q = load();
  online(q, true);
  await flushPromises(); // the reconnect replay (empty queue) is over
  const storage = require("@react-native-async-storage/async-storage").default as { setItem: jest.Mock };
  let releaseWrite!: () => void;
  storage.setItem.mockImplementationOnce(
    (k: string, v: string) => new Promise<void>((r) => (releaseWrite = () => r(void mockState.storage.set(k, v)))),
  );
  const pending = q.enqueue(check("milk"));
  await flushPromises(); // the op is queued, its persist is held
  expect(q.pendingOps()).toEqual([check("milk")]);
  const cleared = q.clearQueue();
  await flushPromises();
  releaseWrite();
  await cleared;
  const settled = await Promise.race([
    pending.then(
      () => "resolved",
      (e: { code?: string }) => `rejected:${e.code}`,
    ),
    new Promise((r) => setTimeout(() => r("hung"), 50)),
  ]);
  expect(settled).toBe("rejected:cancelled");
  expect(mockState.calls).toHaveLength(0);
});
