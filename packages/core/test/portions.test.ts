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
});
