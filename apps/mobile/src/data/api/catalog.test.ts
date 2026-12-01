jest.mock("../../lib/supabase", () => require("../testing/mocks").supabaseModule);
jest.mock("@react-native-async-storage/async-storage", () => require("../testing/mocks").asyncStorageModule);
jest.mock("@react-native-community/netinfo", () => require("../testing/mocks").netInfoModule);

import { mockState, resetMocks } from "../testing/mocks";
import { getProducts } from "./catalog";

beforeEach(() => resetMocks());

describe("getProducts", () => {
  it("fetches the distinct ids and localizes the names", async () => {
    mockState.results.push({
      data: [
        { id: "milk", name: { ru: "Молоко", cs: "Mléko", en: "Milk" }, unit: "ml", department: "dairy" },
        { id: "eggs", name: { ru: "Яйца", cs: "Vejce", en: "Eggs" }, unit: "pcs", department: "dairy" },
      ],
      error: null,
      status: 200,
    });
    await expect(getProducts(["milk", "eggs", "milk"], "cs")).resolves.toEqual([
      { id: "milk", name: "Mléko", unit: "ml", department: "dairy" },
      { id: "eggs", name: "Vejce", unit: "pcs", department: "dairy" },
    ]);
    expect(mockState.calls).toEqual([
      { table: "products", ops: [["select", ["id, name, unit, department"]], ["in", ["id", ["milk", "eggs"]]]] },
    ]);
  });

  it("makes no request for no ids", async () => {
    await expect(getProducts([], "en")).resolves.toEqual([]);
    expect(mockState.calls).toHaveLength(0);
  });

  it("throws an ApiError when the request fails", async () => {
    mockState.results.push({ data: null, error: { code: "42501", message: "denied" }, status: 403 });
    await expect(getProducts(["milk"], "en")).rejects.toMatchObject({ name: "ApiError", code: "42501" });
  });
});
