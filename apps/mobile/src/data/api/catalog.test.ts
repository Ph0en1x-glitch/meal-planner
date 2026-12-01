jest.mock("../../lib/supabase", () => require("../testing/mocks").supabaseModule);
jest.mock("@react-native-async-storage/async-storage", () => require("../testing/mocks").asyncStorageModule);
jest.mock("@react-native-community/netinfo", () => require("../testing/mocks").netInfoModule);

import { mockState, resetMocks } from "../testing/mocks";
import { getProducts, getRecipes } from "./catalog";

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

describe("getRecipes", () => {
  const L = (s: string) => ({ ru: `${s}-ru`, cs: `${s}-cs`, en: `${s}-en` });
  const row = (ingredients: unknown[]) => ({
    id: "syrniki", name: L("Syrniki"), steps: [L("Mix"), L("Fry")], minutes: 25, servings: 4, kid_friendly: true,
    photo_path: "syrniki.webp", retired: false, recipe_ingredients: ingredients,
  });
  const product = (name: string, unit: string, protein: number, fat: number, carbs: number, kcal: number) => ({
    name: L(name), unit, protein, fat, carbs, kcal,
  });

  it("selects product nutrition and returns per-serving macros (per 100 base units; pcs per 100 pieces)", async () => {
    mockState.results.push({
      data: [row([
        // 500 g quark: per 100 g P 18, F 5, C 3, 125 kcal
        { product_id: "tvaroh", quantity: 500, products: product("Tvaroh", "g", 18, 5, 3, 125) },
        // 2 eggs: per 100 pieces P 650, F 550, C 40, 7800 kcal (values come back as numeric strings)
        { product_id: "eggs", quantity: 2, products: product("Eggs", "pcs", "650" as unknown as number, 550, 40, 7800) },
      ])],
      error: null,
      status: 200,
    });
    const [r] = await getRecipes(["syrniki"], "cs");
    expect(r).toMatchObject({ name: "Syrniki-cs", steps: ["Mix-cs", "Fry-cs"], servings: 4 });
    expect(r!.ingredients).toEqual([
      { productId: "tvaroh", quantity: 500, unit: "g", name: "Tvaroh-cs" },
      { productId: "eggs", quantity: 2, unit: "pcs", name: "Eggs-cs" },
    ]);
    // protein (90 + 13) / 4, fat (25 + 11) / 4, carbs (15 + 0.8) / 4, kcal (625 + 156) / 4
    expect(r!.macros!.protein).toBeCloseTo(25.75);
    expect(r!.macros!.fat).toBeCloseTo(9);
    expect(r!.macros!.carbs).toBeCloseTo(3.95);
    expect(r!.macros!.kcal).toBeCloseTo(195.25);
    const select = mockState.calls[0]!.ops[0]![1][0] as string;
    expect(select).toContain("products(name, unit, protein, fat, carbs, kcal)");
  });

  it("returns null macros when a product's nutrition is missing", async () => {
    mockState.results.push({
      data: [row([{ product_id: "ghost", quantity: 100, products: null }])],
      error: null,
      status: 200,
    });
    const [r] = await getRecipes(["syrniki"], "en");
    expect(r!.macros).toBeNull();
  });

  it("returns null macros (not zeros) for a recipe without ingredients", async () => {
    mockState.results.push({ data: [row([])], error: null, status: 200 });
    const [r] = await getRecipes(["syrniki"], "en");
    expect(r!.macros).toBeNull();
  });
});
