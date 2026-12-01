/** Server DTOs, re-declared from docs/backend.md ("The plan function") and the migrations. */

export type MealType = "breakfast" | "lunch" | "snack" | "dinner";
export const MEAL_TYPES: readonly MealType[] = ["breakfast", "lunch", "snack", "dinner"];

export type Occasion =
  | "birthday" | "guests" | "holiday" | "kids_party" | "romantic_dinner" | "movie_night" | "picnic" | "breakfast_in_bed";

export type SlotKind = "cook" | "leftover" | "quick" | "empty";

export type PlanWarning = "not_enough_recipes" | "repeats_allowed" | "missing_price" | "not_enough_cooks";

export interface WeekSlotDto {
  day: number;
  date: string;
  meal: MealType;
  kind: SlotKind;
  recipeId: string | null;
  servings: number | null;
  cookOf: { day: number; meal: MealType } | null;
  occasion: Occasion | null;
}

export interface ChosenPack { size: number; count: number; priceCzk: number }

export interface PlanShoppingItem {
  productId: string;
  department: string;
  needed: number;
  packs: ChosenPack[];
  costCzk: number;
  checked: boolean;
}

export interface PlanDto {
  id: string;
  createdOn: string;
  startsOn: string;
  mealTypes: MealType[];
  minCooks: number;
  days: { day: number; date: string; slots: WeekSlotDto[] }[];
  shopping: {
    items: PlanShoppingItem[];
    totalCzk: number;
    leftovers: { productId: string; quantity: number }[];
    warnings: "missing_price"[];
  };
  overBudgetCzk: number;
  warnings: PlanWarning[];
}

export type PlanOccasion = { day: number; meal: MealType; occasion: Occasion };

/** jsonb `{ru, cs, en}` columns (products.name, recipes.name, allergy_groups.name). */
export type Localized = { ru: string; cs: string; en: string };
export type Unit = "g" | "ml" | "pcs";

export type ChildAge = "under3" | "3-7" | "8-12" | "13+";
export type MacroPreference = "balanced" | "high_protein" | "low_fat" | "low_carb";

/** public.household_profile (0002 + 0007). */
export interface HouseholdProfileRow {
  household_id: string;
  adults: number;
  children: ChildAge[];
  blocked_product_ids: string[];
  blocked_group_ids: string[];
  favorite_product_ids: string[];
  disliked_product_ids: string[];
  favorite_recipe_ids: string[];
  store_ids: string[];
  macro_preference: MacroPreference;
  kid_mode: boolean;
  weekly_budget_czk: number;
  cooks_per_week: number;
  meal_types: MealType[];
}

/** Columns clients may update (docs/backend.md, "Tables the app reads and writes"). */
export const PROFILE_UPDATABLE = [
  "adults", "children", "blocked_product_ids", "blocked_group_ids", "favorite_product_ids", "disliked_product_ids",
  "favorite_recipe_ids", "store_ids", "macro_preference", "kid_mode", "weekly_budget_czk", "cooks_per_week", "meal_types",
] as const satisfies readonly (keyof HouseholdProfileRow)[];
