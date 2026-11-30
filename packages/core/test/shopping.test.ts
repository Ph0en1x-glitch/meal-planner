import { describe, expect, it } from "vitest";
import { buildShoppingList, costForProduct } from "../src/shopping";
import { catalog, prod, withProducts } from "./fixtures";

describe("buildShoppingList", () => {
  it("sums the same product across recipes and subtracts pantry", () => {
    const r = buildShoppingList([{ productId: "rice", quantity: 300 }, { productId: "rice", quantity: 400 }],
      [{ productId: "rice", quantity: 200 }], catalog.products);
    expect(r.items[0]?.needed).toBe(500);
    expect(r.items[0]?.checked).toBe(false);
  });

  it("rounds to whole packs choosing the cheapest covering option", () => {
    const r = buildShoppingList([{ productId: "milk", quantity: 730 }], [], catalog.products);
    expect(r.items[0]?.packs).toEqual([{ size: 1000, count: 1, priceCzk: 25 }]);
    expect(r.totalCzk).toBe(25);
    expect(r.leftovers).toContainEqual({ productId: "milk", quantity: 270 });
  });

  it("drops items fully covered by pantry and keeps the unused pantry as leftovers", () => {
    const r = buildShoppingList([{ productId: "rice", quantity: 100 }], [{ productId: "rice", quantity: 500 }], catalog.products);
    expect(r.items).toEqual([]);
    expect(r.leftovers).toContainEqual({ productId: "rice", quantity: 400 });
  });

  it("does not crash on a product without packs", () => {
    const r = buildShoppingList([{ productId: "noprice", quantity: 50 }], [], withProducts(catalog, [prod("noprice", [], [])]).products);
    expect(r.items[0]).toMatchObject({ packs: [], costCzk: 0 });
    expect(r.warnings).toEqual(["missing_price"]);
    expect(r.totalCzk).toBe(0);
    expect(r.leftovers).toEqual([]);
  });

  it("deduplicates warnings across several priceless products", () => {
    const c = withProducts(catalog, [prod("a", [], []), prod("b", [], [])]);
    const r = buildShoppingList([{ productId: "a", quantity: 1 }, { productId: "b", quantity: 1 }], [], c.products);
    expect(r.warnings).toEqual(["missing_price"]);
  });

  it("combines packs, grouped by size descending, when cheaper", () => {
    // 1500 ml: 1000+500 = 41 beats 2x1000 = 50
    const r = buildShoppingList([{ productId: "milk", quantity: 1500 }], [], catalog.products);
    expect(r.items[0]?.packs).toEqual([
      { size: 1000, count: 1, priceCzk: 25 }, { size: 500, count: 1, priceCzk: 16 },
    ]);
    expect(r.totalCzk).toBe(41);
    expect(r.leftovers).toEqual([]);
  });

  it("ties on cost prefer smaller surplus, then fewer packs", () => {
    const c = withProducts(catalog, [prod("t", [], [{ size: 300, priceCzk: 10 }, { size: 200, priceCzk: 10 }])]);
    const r = buildShoppingList([{ productId: "t", quantity: 150 }], [], c.products);
    expect(r.items[0]?.packs).toEqual([{ size: 200, count: 1, priceCzk: 10 }]);
    const c2 = withProducts(catalog, [prod("u", [], [{ size: 100, priceCzk: 5 }, { size: 200, priceCzk: 10 }])]);
    const r2 = buildShoppingList([{ productId: "u", quantity: 200 }], [], c2.products);
    expect(r2.items[0]?.packs).toEqual([{ size: 200, count: 1, priceCzk: 10 }]);
  });

  it("merges unused pantry and bought surplus into one leftover per product", () => {
    // need 730 milk, pantry 100 -> needed 630, buy 1000 -> surplus 370
    const r = buildShoppingList([{ productId: "milk", quantity: 730 }], [{ productId: "milk", quantity: 100 }], catalog.products);
    expect(r.leftovers.filter((l) => l.productId === "milk")).toEqual([{ productId: "milk", quantity: 370 }]);
  });

  it("passes unrelated pantry through and omits zero leftovers", () => {
    const r = buildShoppingList([{ productId: "milk", quantity: 1000 }], [{ productId: "rice", quantity: 250 }], catalog.products);
    expect(r.leftovers).toEqual([{ productId: "rice", quantity: 250 }]);
  });

  it("handles decimal quantities with ceil target and 1-decimal rounding", () => {
    const r = buildShoppingList([{ productId: "milk", quantity: 100.5 }], [], catalog.products);
    expect(r.items[0]?.needed).toBe(100.5);
    expect(r.items[0]?.packs).toEqual([{ size: 500, count: 1, priceCzk: 16 }]);
    expect(r.leftovers).toContainEqual({ productId: "milk", quantity: 399.5 });
  });

  it("sorts items by department then product id and rounds money", () => {
    const c = withProducts(catalog, [prod("x", [], [{ size: 1, priceCzk: 0.1 }])]);
    const r = buildShoppingList([
      { productId: "tomato", quantity: 100 }, { productId: "milk", quantity: 100 },
      { productId: "cheese", quantity: 100 }, { productId: "x", quantity: 3 },
    ], [], c.products);
    expect(r.items.map((i) => i.productId)).toEqual(["cheese", "milk", "x", "tomato"]);
    expect(r.items.find((i) => i.productId === "x")?.costCzk).toBe(0.3);
  });

  it("throws on unknown products and invalid quantities", () => {
    expect(() => buildShoppingList([{ productId: "ghost", quantity: 1 }], [], catalog.products)).toThrow(/ghost/);
    expect(() => buildShoppingList([], [{ productId: "ghost", quantity: 1 }], catalog.products)).toThrow(/ghost/);
    expect(() => buildShoppingList([{ productId: "rice", quantity: -1 }], [], catalog.products)).toThrow();
    expect(() => buildShoppingList([{ productId: "rice", quantity: NaN }], [], catalog.products)).toThrow();
    expect(() => buildShoppingList([], [{ productId: "rice", quantity: Infinity }], catalog.products)).toThrow();
  });

  it("does not drop a sub-0.05 shortfall to rounding", () => {
    const c = withProducts(catalog, [prod("h", [], [{ size: 100, priceCzk: 10 }, { size: 300, priceCzk: 25 }])]);
    const r = buildShoppingList([{ productId: "h", quantity: 100.04 }], [], c.products);
    expect(r.items[0]?.packs).toEqual([{ size: 100, count: 2, priceCzk: 10 }]);
    expect(r.leftovers).toContainEqual({ productId: "h", quantity: 100 });
    const r2 = buildShoppingList([{ productId: "h", quantity: 100.04 }], [{ productId: "h", quantity: 100 }], c.products);
    expect(r2.items[0]?.packs).toEqual([{ size: 100, count: 1, priceCzk: 10 }]);
  });

  it("reduces by gcd of pack sizes", () => {
    const r = buildShoppingList([{ productId: "milk", quantity: 4500 }], [], catalog.products);
    expect(r.items[0]?.packs).toEqual([
      { size: 1000, count: 4, priceCzk: 25 }, { size: 500, count: 1, priceCzk: 16 },
    ]);
    expect(r.totalCzk).toBe(116);
  });

  it("throws cleanly on absurdly large quantities", () => {
    expect(() => buildShoppingList([{ productId: "milk", quantity: 1e9 }], [], catalog.products)).toThrow(/too large/);
  });
});

describe("costForProduct", () => {
  const milk = catalog.products.get("milk")!;
  it("matches the item cost buildShoppingList assigns", () => {
    for (const [total, pantry] of [[730, 0], [1200, 100], [1600, 0], [499.9, 0]] as const) {
      const r = buildShoppingList([{ productId: "milk", quantity: total }],
        pantry ? [{ productId: "milk", quantity: pantry }] : [], catalog.products);
      expect(costForProduct(milk, total, pantry)).toBe(r.totalCzk);
    }
  });
  it("is 0 when the pantry covers the need", () => expect(costForProduct(milk, 300, 300)).toBe(0));
  it("is 0 for an unpriced product", () => expect(costForProduct(prod("herbs", [], []), 10, 0)).toBe(0));
});
