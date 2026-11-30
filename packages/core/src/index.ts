export type * from "./types";
export { resolveBlocked, isRecipeSafe } from "./allergy";
export { householdServings, scaleIngredients } from "./portions";
export { macrosPerServing, macroFit } from "./macros";
export { buildShoppingList, type ChosenPack, type ShoppingItem, type ShoppingResult } from "./shopping";
export { eligibleRecipes, isRecent, type HistoryEntry } from "./eligibility";
export { scoreRecipe } from "./scoring";
export {
  generatePlan, replaceSlot, type PlanInput, type PlanResult, type PlanSlot, type PlanWarning,
} from "./planner";
export { validateCatalog, type CatalogIssue } from "./validate";
