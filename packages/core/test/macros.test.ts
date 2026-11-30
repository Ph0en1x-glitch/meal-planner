import { describe, expect, it } from "vitest";
import { macroFit, macrosPerServing } from "../src/macros";
import type { Macros } from "../src/types";
import { catalog, prod, recipe, withProducts } from "./fixtures";

describe("macrosPerServing", () => {
  it("sums ingredient macros per serving", () => {
    expect(macrosPerServing(recipe([["chicken", 400]], { servings: 2 }), catalog.products).protein).toBe(46);
  });
  it("sums kcal across ingredients", () => {
    // chicken 200g = 220, rice 100g = 350 -> 570 / 2 servings
    expect(macrosPerServing(recipe([["chicken", 200], ["rice", 100]], { servings: 2 }), catalog.products).kcal).toBe(285);
  });
  it("throws on invalid recipe servings", () => {
    for (const s of [0, -1, NaN]) {
      expect(() => macrosPerServing(recipe([["chicken", 100]], { servings: s }), catalog.products)).toThrow(/servings/);
    }
  });
  it.each([Number.NaN, -1, Number.POSITIVE_INFINITY])("throws naming recipe and product on quantity %s", (q) => {
    expect(() => macrosPerServing(recipe([["chicken", q]], { id: "bad_chicken" }), catalog.products))
      .toThrow(/bad_chicken.*chicken/);
  });
  it.each(["protein", "fat", "carbs", "kcal"] as const)("throws naming recipe and product on an undefined or NaN %s", (key) => {
    for (const value of [undefined, Number.NaN]) {
      const odd = prod("odd");
      odd.macros = { ...odd.macros, [key]: value } as unknown as Macros;
      const cat = withProducts(catalog, [odd]);
      expect(() => macrosPerServing(recipe([["odd", 100]], { id: "odd_dish" }), cat.products))
        .toThrow(new RegExp(`${key}.*odd.*odd_dish|odd_dish.*odd.*${key}`));
    }
  });
  it("throws naming a missing product", () => {
    expect(() => macrosPerServing(recipe([["ghost", 100]]), catalog.products)).toThrow(/ghost/);
  });
});

describe("macroFit", () => {
  it("prefers protein-rich for high_protein", () => {
    expect(macroFit({ protein: 40, fat: 10, carbs: 20, kcal: 330 }, "high_protein"))
      .toBeGreaterThan(macroFit({ protein: 10, fat: 10, carbs: 60, kcal: 370 }, "high_protein"));
  });
  it("is 1 on an exact match", () => {
    expect(macroFit({ protein: 25 / 4, fat: 30 / 9, carbs: 45 / 4, kcal: 0 }, "balanced")).toBeCloseTo(1, 5);
  });
  it("returns 0 when there is no energy", () => {
    expect(macroFit({ protein: 0, fat: 0, carbs: 0, kcal: 0 }, "balanced")).toBe(0);
  });
});
