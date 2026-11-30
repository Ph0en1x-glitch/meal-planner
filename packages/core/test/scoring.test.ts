import { describe, expect, it } from "vitest";
import { scoreRecipe } from "../src/scoring";
import { macroFit, macrosPerServing } from "../src/macros";
import { baseProfile, chickenRice, products, recipe } from "./fixtures";

const ctx = (profile = baseProfile(), pantry: { productId: string; quantity: number }[] = []) =>
  ({ profile, pantry, products });
const base = scoreRecipe(chickenRice, ctx());
const fit = 2 * macroFit(macrosPerServing(chickenRice, products), baseProfile().macroPreference);

describe("scoreRecipe", () => {
  it("baseline is 2 x macroFit", () => expect(base).toBeCloseTo(fit, 10));
  it("favorite product raises score by 1", () =>
    expect(scoreRecipe(chickenRice, ctx({ ...baseProfile(), favoriteProductIds: ["chicken"] }))).toBeCloseTo(base + 1, 10));
  it("favorite recipe adds 2", () =>
    expect(scoreRecipe(chickenRice, ctx({ ...baseProfile(), favoriteRecipeIds: ["chicken_rice"] }))).toBeCloseTo(base + 2, 10));
  it("disliked product subtracts 2", () =>
    expect(scoreRecipe(chickenRice, ctx({ ...baseProfile(), dislikedProductIds: ["rice"] }))).toBeCloseTo(base - 2, 10));
  it("counts distinct products only", () => {
    const dup = recipe([["chicken", 100], ["chicken", 100], ["rice", 100]], { id: "dup" });
    const b = scoreRecipe(dup, ctx());
    expect(scoreRecipe(dup, ctx({ ...baseProfile(), favoriteProductIds: ["chicken"] }))).toBeCloseTo(b + 1, 10);
    expect(scoreRecipe(dup, ctx({ ...baseProfile(), dislikedProductIds: ["chicken"] }))).toBeCloseTo(b - 2, 10);
  });
  it("pantry share: one of two ingredients covered adds 0.75", () =>
    expect(scoreRecipe(chickenRice, ctx(baseProfile(), [{ productId: "rice", quantity: 1 }]))).toBeCloseTo(base + 0.75, 10));
  it("pantry fully covering adds 1.5", () =>
    expect(scoreRecipe(chickenRice, ctx(baseProfile(), [
      { productId: "rice", quantity: 5 }, { productId: "chicken", quantity: 5 }]))).toBeCloseTo(base + 1.5, 10));
  it("pantry quantity 0 does not count", () =>
    expect(scoreRecipe(chickenRice, ctx(baseProfile(), [{ productId: "rice", quantity: 0 }]))).toBeCloseTo(base, 10));
  it("recipe with no ingredients gets 0 pantry share", () => {
    const empty = recipe([], { id: "empty" });
    expect(scoreRecipe(empty, ctx(baseProfile(), [{ productId: "rice", quantity: 5 }]))).toBeCloseTo(
      2 * macroFit(macrosPerServing(empty, products), baseProfile().macroPreference), 10);
  });
});
