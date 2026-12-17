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
export {
  generateWeek, NotEligibleError, replaceWeekSlot, type WeekInput, type WeekPlan, type WeekSlot, type WeekWarning,
} from "./week";
export {
  layoutWeek, MEAL_ORDER, OCCASIONS, type LayoutSlot, type SlotKind, type WeekLayout, type WeekOccasion,
} from "./week-layout";
export { validateCatalog, type CatalogIssue } from "./validate";
export {
  suggestDish, type DishSuggestion, type SuggestInput, type TodayMeal, type TodayRelaxation, type TodayWarning,
} from "./today";
