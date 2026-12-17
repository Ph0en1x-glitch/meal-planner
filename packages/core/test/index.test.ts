import { describe, expect, it } from "vitest";
import * as api from "../src/index";

describe("public API", () => {
  it("exports exactly the documented runtime functions", () => {
    expect(Object.keys(api).sort()).toEqual([
      "MEAL_ORDER", "NotEligibleError", "OCCASIONS", "buildShoppingList", "eligibleRecipes", "generatePlan", "generateWeek", "householdServings", "isRecent",
      "isRecipeSafe", "layoutWeek", "macroFit", "macrosPerServing", "replaceSlot", "replaceWeekSlot", "resolveBlocked",
      "scaleIngredients", "scoreRecipe", "suggestDish", "validateCatalog",
    ]);
  });

  it("OCCASIONS lists every occasion once", () => {
    expect([...api.OCCASIONS]).toEqual(["birthday", "guests", "holiday", "kids_party", "romantic_dinner", "movie_night",
      "picnic", "breakfast_in_bed"]);
  });
});
