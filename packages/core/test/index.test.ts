import { describe, expect, it } from "vitest";
import * as api from "../src/index";

describe("public API", () => {
  it("exports exactly the documented runtime functions", () => {
    expect(Object.keys(api).sort()).toEqual([
      "MEAL_ORDER", "buildShoppingList", "eligibleRecipes", "generatePlan", "generateWeek", "householdServings", "isRecent",
      "isRecipeSafe", "layoutWeek", "macroFit", "macrosPerServing", "replaceSlot", "replaceWeekSlot", "resolveBlocked",
      "scaleIngredients", "scoreRecipe", "validateCatalog",
    ]);
  });
});
