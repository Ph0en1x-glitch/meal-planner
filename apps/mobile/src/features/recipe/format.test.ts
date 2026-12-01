import { flightStart, hasFlight, launchFlight, takeFlight } from "./flight";
import { formatQuantity, pricePerServing, roundQuantity, scaleQuantity } from "./format";

const t = ((key: string) => ({ "recipe.units.g": "g", "recipe.units.ml": "ml", "recipe.units.pcs": "pcs",
  "recipe.units.kg": "kg", "recipe.units.l": "l" })[key] ?? key) as never;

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
    expect(roundQuantity(0, "g")).toBe(0);
    expect(roundQuantity(0, "pcs")).toBe(0);
  });
});

describe("formatQuantity", () => {
  it("prints the localized unit and the decimal mark of the language", () => {
    expect(formatQuantity(250, "g", t, "en")).toBe("250 g");
    expect(formatQuantity(1.5, "pcs", t, "en")).toBe("1.5 pcs");
    expect(formatQuantity(1.5, "pcs", t, "ru")).toBe("1,5 pcs");
  });

  it("switches to kg and l from 1000", () => {
    expect(formatQuantity(1500, "g", t, "cs")).toBe("1,5 kg");
    expect(formatQuantity(1000, "ml", t, "en")).toBe("1 l");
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

describe("plate flight", () => {
  const rect = { x: 77, y: 300, width: 236, height: 236 };

  it("hands a fresh rect to the matching recipe once", () => {
    launchFlight("r1", rect, 1000);
    expect(hasFlight("r2", 1100)).toBe(false);
    expect(hasFlight("r1", 1100)).toBe(true);
    expect(takeFlight("r1", 1200)).toEqual(rect);
    expect(takeFlight("r1", 1200)).toBeNull();
  });

  it("drops a stale rect", () => {
    launchFlight("r1", rect, 1000);
    expect(takeFlight("r1", 5000)).toBeNull();
  });

  it("computes the start offset and scale between the two plates", () => {
    expect(flightStart(rect, { x: 75, y: 120, width: 240, height: 240 })).toEqual({ dx: 0, dy: 178, scale: 236 / 240 });
  });
});
