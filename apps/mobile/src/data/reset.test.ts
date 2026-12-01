jest.mock("../lib/supabase", () => require("./testing/mocks").supabaseModule);
jest.mock("@react-native-async-storage/async-storage", () => require("./testing/mocks").asyncStorageModule);
jest.mock("@react-native-community/netinfo", () => require("./testing/mocks").netInfoModule);

import { enqueue, pendingOps, startNetworkWatch } from "./offlineQueue";
import { cacheKey, queryClientFor } from "./queryClient";
import { resetHouseholdData } from "./reset";
import { mockState, resetMocks, setConnected } from "./testing/mocks";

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
