import { describe, expect, it } from "vitest";
import { isRecipeSafe, resolveBlocked } from "../src/allergy";
import { baseProfile, catalog, prod, recipe, withProducts } from "./fixtures";

describe("allergy resolution", () => {
  it("blocks products that contain a blocked product transitively", () => {
    const b = resolveBlocked({ ...baseProfile(), blockedProductIds: ["wheat"] }, catalog);
    expect([...b].sort()).toEqual(["bread", "pasta", "toast", "wheat"]);
  });
  it("expands allergy groups", () => {
    const b = resolveBlocked({ ...baseProfile(), blockedGroupIds: ["nuts"] }, catalog);
    expect(b.has("walnut") && b.has("hazelnut")).toBe(true);
  });
  it("terminates on component cycles and blocks the whole cycle", () => {
    const c = withProducts(catalog, [prod("a", ["b"]), prod("b", ["a"])]);
    expect(resolveBlocked({ ...baseProfile(), blockedProductIds: ["a"] }, c).has("b")).toBe(true);
  });
  it("rejects a recipe with a blocked ingredient", () => {
    expect(isRecipeSafe(recipe([["toast", 100]]), new Set(["toast"]))).toBe(false);
    expect(isRecipeSafe(recipe([["rice", 100]]), new Set(["toast"]))).toBe(true);
  });
  it("fixture catalog has the guaranteed shape", () => {
    const free = catalog.recipes.filter((r) =>
      r.ingredients.every((i) => !["wheat", "bread", "pasta", "toast", "chicken", "milk"].includes(i.productId)));
    expect(free.length).toBeGreaterThanOrEqual(1);
    expect(free.length).toBeLessThanOrEqual(6);
    expect(catalog.recipes.length).toBeGreaterThanOrEqual(10);
  });
});
