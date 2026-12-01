export type Locale = "ru" | "cs" | "en";
export type LocalizedText = Record<Locale, string>;
export type BaseUnit = "g" | "ml" | "pcs";
export type ProductId = string;
export type RecipeId = string;
/** Per 100 base units. */
export interface Macros { protein: number; fat: number; carbs: number; kcal: number }
/** size in base unit. */
export interface PackOption { size: number; priceCzk: number }
export interface Product {
  id: ProductId; name: LocalizedText; unit: BaseUnit; department: string;
  macros: Macros; packs: PackOption[];
  /** What a composite product contains. */
  components: ProductId[];
}
export interface AllergyGroup { id: string; name: LocalizedText; productIds: ProductId[] }
/** Quantity is for recipe.servings. */
export interface RecipeIngredient { productId: ProductId; quantity: number }
export type Occasion = "birthday" | "guests" | "holiday" | "kids_party" | "romantic_dinner"
  | "movie_night" | "picnic" | "breakfast_in_bed";
export type MealType = "breakfast" | "lunch" | "dinner" | "snack" | "dessert";
export interface Recipe {
  id: RecipeId; name: LocalizedText; steps: LocalizedText[]; minutes: number;
  servings: number; ingredients: RecipeIngredient[]; kidFriendly: boolean; occasions: Occasion[];
  /** Absent or empty means unknown: eligible in every slot (old fixtures and data). */
  mealTypes?: MealType[];
}
export type AgeGroup = "under3" | "3-7" | "8-12" | "13+";
export type MacroPreference = "balanced" | "high_protein" | "low_fat" | "low_carb";
export interface HouseholdProfile {
  adults: number; children: AgeGroup[]; blockedProductIds: ProductId[];
  blockedGroupIds: string[]; favoriteProductIds: ProductId[]; dislikedProductIds: ProductId[];
  favoriteRecipeIds: RecipeId[]; macroPreference: MacroPreference; kidMode: boolean;
  weeklyBudgetCzk: number; cooksPerWeek: number;
  /** Meals planned every day; absent means ["dinner"]. */
  mealTypes?: MealType[];
}
export interface PantryItem { productId: ProductId; quantity: number }
export interface Catalog {
  products: Map<ProductId, Product>; recipes: Recipe[]; allergyGroups: AllergyGroup[];
}
