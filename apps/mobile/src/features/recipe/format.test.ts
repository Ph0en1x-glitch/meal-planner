import { pricePerServing, scaleQuantity } from "./format";

describe("scaleQuantity", () => {
  it("scales by slot servings over recipe servings", () => {
    expect(scaleQuantity(500, "g", 2, 4)).toBe(250);
    expect(scaleQuantity(200, "ml", 6, 4)).toBe(300);
  });

  it("rounds g and ml to 5", () => {
    expect(scaleQuantity(80, "g", 3, 4)).toBe(60);
    expect(scaleQuantity(130, "g", 3, 4)).toBe(100); // 97.5
    expect(scaleQuantity(110, "ml", 3, 4)).toBe(85); // 82.5
  });

  it("keeps small g and ml amounts to the gram instead of rounding them away", () => {
    expect(scaleQuantity(5, "g", 2, 4)).toBe(3); // 2.5
    expect(scaleQuantity(1, "g", 1, 4)).toBe(1); // 0.25, never 0
  });

  it("rounds pcs to 0.5, at least 0.5", () => {
    expect(scaleQuantity(3, "pcs", 2, 4)).toBe(1.5);
    expect(scaleQuantity(2, "pcs", 3, 4)).toBe(1.5);
    expect(scaleQuantity(1, "pcs", 1, 4)).toBe(0.5);
    expect(scaleQuantity(5, "pcs", 3, 4)).toBe(4); // 3.75
  });

  it("uses the recipe's own amounts when servings are unknown", () => {
    expect(scaleQuantity(500, "g", null, 4)).toBe(500);
    expect(scaleQuantity(500, "g", 2, 0)).toBe(500);
  });

  it("leaves zero as zero", () => {
    expect(scaleQuantity(0, "g", 2, 4)).toBe(0);
  });
});

describe("pricePerServing", () => {
  const items = [
    { productId: "tvaroh", needed: 500, packs: [{ size: 250, count: 2, priceCzk: 29 }], costCzk: 58 },
    { productId: "eggs", needed: 10, packs: [{ size: 10, count: 1, priceCzk: 49 }], costCzk: 49 },
  ];

  it("prices each ingredient at its shopping-list pack price, per serving", () => {
    // 500 g × 58/500 + 2 pcs × 4.9 = 58 + 9.8 = 67.8, over 4 servings
    expect(pricePerServing([{ productId: "tvaroh", quantity: 500 }, { productId: "eggs", quantity: 2 }], 4, items)).toBeCloseTo(16.95);
  });

  it("is null when an ingredient has no price (e.g. it is at home, so not on the list)", () => {
    expect(pricePerServing([{ productId: "tvaroh", quantity: 500 }, { productId: "salt", quantity: 5 }], 4, items)).toBeNull();
    expect(pricePerServing([], 4, items)).toBeNull();
  });
});
