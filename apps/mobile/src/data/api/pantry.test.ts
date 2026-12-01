jest.mock("../../lib/supabase", () => require("../testing/mocks").supabaseModule);
jest.mock("@react-native-async-storage/async-storage", () => require("../testing/mocks").asyncStorageModule);
jest.mock("@react-native-community/netinfo", () => require("../testing/mocks").netInfoModule);

import { startNetworkWatch } from "../offlineQueue";
import { mockState, resetMocks, setConnected } from "../testing/mocks";
import { setPantryQuantity } from "./pantry";

let stop: () => void;
beforeEach(() => {
  resetMocks();
  stop = startNetworkWatch();
  setConnected(true);
});
afterEach(() => stop());

it("inserts, and on 23505 updates the quantity filtered by product_id", async () => {
  mockState.results.push(
    { data: null, error: { code: "23505", message: "duplicate key" }, status: 409 },
    { data: [{ product_id: "milk" }], error: null, status: 200 },
  );
  await expect(setPantryQuantity("milk", 500)).resolves.toEqual({ queued: false });
  expect(mockState.calls).toEqual([
    { table: "pantry_items", ops: [["insert", [{ product_id: "milk", quantity: 500 }]]] },
    {
      table: "pantry_items",
      ops: [["update", [{ quantity: 500 }]], ["eq", ["product_id", "milk"]], ["select", ["product_id"]]],
    },
  ]);
  expect(mockState.storage.get("mp.offlineQueue.v2") ?? "[]").toBe("[]");
});

it("does not update when the insert succeeds", async () => {
  mockState.results.push({ data: null, error: null, status: 201 });
  await setPantryQuantity("eggs", 6);
  expect(mockState.calls).toHaveLength(1);
});
