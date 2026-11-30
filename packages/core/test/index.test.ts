import { describe, expect, it } from "vitest";
import * as api from "../src/index";

describe("public API", () => {
  it("exports exactly the documented runtime functions", () => {
    expect(Object.keys(api).sort()).toEqual([
      "buildShoppingList", "eligibleRecipes", "generatePlan", "householdServings", "isRecent",
      "isRecipeSafe", "macroFit", "macrosPerServing", "replaceSlot", "resolveBlocked",
      "scaleIngredients", "scoreRecipe", "validateCatalog",
    ]);
  });
});
