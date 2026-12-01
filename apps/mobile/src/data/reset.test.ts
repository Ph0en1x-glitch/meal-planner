jest.mock("../lib/supabase", () => require("./testing/mocks").supabaseModule);
jest.mock("@react-native-async-storage/async-storage", () => require("./testing/mocks").asyncStorageModule);
jest.mock("@react-native-community/netinfo", () => require("./testing/mocks").netInfoModule);

import { enqueue, pendingOps, startNetworkWatch } from "./offlineQueue";
import { activeQueryClient, cacheKey, queryClientFor } from "./queryClient";
import { resetHouseholdData } from "./reset";
import { mockState, resetMocks, setConnected } from "./testing/mocks";

// The app's clients use a 7-day gcTime: clear them so no GC timer keeps jest alive.
afterEach(() => activeQueryClient()?.client.clear());

it("clears the queue, the in-memory cache and the user's persisted cache", async () => {
  resetMocks();
  const stop = startNetworkWatch();
  setConnected(false);
  await enqueue({ kind: "removePantry", productId: "milk" });
  const client = queryClientFor("u1");
  client.setQueryData(["pantry"], [{ productId: "milk" }]);
  mockState.storage.set(cacheKey("u1"), "{}");
  mockState.storage.set(cacheKey("u2"), "{}");

  await resetHouseholdData();

  expect(pendingOps()).toEqual([]);
  expect(client.getQueryCache().getAll()).toHaveLength(0);
  expect(mockState.storage.has(cacheKey("u1"))).toBe(false);
  expect(mockState.storage.has(cacheKey("u2"))).toBe(true);
  stop();
});

it("refetches mounted queries and bumps the household epoch", async () => {
  resetMocks();
  const { getHouseholdEpoch } = require("./householdEpoch") as typeof import("./householdEpoch");
  const client = queryClientFor("u1");
  let calls = 0;
  const { QueryObserver } = require("@tanstack/react-query") as typeof import("@tanstack/react-query");
  const observer = new QueryObserver(client, { queryKey: ["family", "members"], queryFn: async () => ++calls });
  const unsubscribe = observer.subscribe(() => {});
  await new Promise((r) => setTimeout(r, 0));
  expect(calls).toBe(1);
  client.setQueryData(["pantry"], [{ productId: "milk" }]); // no observer: dropped
  const before = getHouseholdEpoch();

  await resetHouseholdData();
  await new Promise((r) => setTimeout(r, 0));

  expect(getHouseholdEpoch()).toBe(before + 1);
  expect(calls).toBe(2);
  expect(client.getQueryData(["pantry"])).toBeUndefined();
  unsubscribe();
});
