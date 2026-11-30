import { describe, expect, it } from "vitest";
import { macroFit, macrosPerServing } from "../src/macros";
import { catalog, recipe } from "./fixtures";

describe("macrosPerServing", () => {
  it("sums ingredient macros per serving", () => {
    expect(macrosPerServing(recipe([["chicken", 400]], { servings: 2 }), catalog.products).protein).toBe(46);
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
