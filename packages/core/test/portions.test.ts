import { describe, expect, it } from "vitest";
import { householdServings, scaleIngredients } from "../src/portions";
import { baseProfile, products, recipe } from "./fixtures";

describe("householdServings", () => {
  it("sums serving factors", () => {
    expect(householdServings({ ...baseProfile(), adults: 2, children: ["3-7", "8-12"] })).toBe(3.25);
  });
  it("counts teens as adults and toddlers as a quarter", () => {
    expect(householdServings({ ...baseProfile(), adults: 1, children: ["13+", "under3"] })).toBe(2.25);
  });
});

describe("scaleIngredients", () => {
  it("scales by servings ratio", () => {
    expect(scaleIngredients(recipe([["rice", 200]], { servings: 2 }), 3, products)).toEqual([{ productId: "rice", quantity: 300 }]);
  });
  it("rounds pcs up", () => {
    expect(scaleIngredients(recipe([["egg", 3]], { servings: 2 }), 3.25, products)[0]?.quantity).toBe(5);
  });
  it("rounds g to 1 decimal", () => {
    expect(scaleIngredients(recipe([["rice", 100]], { servings: 3 }), 1, products)[0]?.quantity).toBe(33.3);
  });
  it("returns exact 0 (never -0) for 0 servings", () => {
    const out = scaleIngredients(recipe([["egg", 3], ["rice", 100]], { servings: 2 }), 0, products);
    expect(out).toEqual([{ productId: "egg", quantity: 0 }, { productId: "rice", quantity: 0 }]);
    expect(Object.is(out[0]?.quantity, 0)).toBe(true);
  });
  it("throws on invalid recipe servings", () => {
    for (const s of [0, -1, NaN, Infinity]) {
      expect(() => scaleIngredients(recipe([["rice", 1]], { servings: s }), 2, products)).toThrow(/servings/);
    }
  });
  it("throws on invalid servings argument", () => {
    for (const s of [-1, NaN, Infinity]) {
      expect(() => scaleIngredients(recipe([["rice", 1]]), s, products)).toThrow(/servings/);
    }
  });
  it.each([Number.NaN, -1, Number.POSITIVE_INFINITY])("throws naming recipe and product on quantity %s", (q) => {
    const r = recipe([["rice", q]], { id: "bad_rice" });
    expect(() => scaleIngredients(r, 2, products)).toThrow(/bad_rice.*rice/);
  });
  it("throws on unknown product", () => {
    expect(() => scaleIngredients(recipe([["ghost", 1]]), 2, products)).toThrow(/ghost/);
  });
});
