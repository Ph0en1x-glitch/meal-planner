import type {
  AllergyGroup, BaseUnit, Catalog, LocalizedText, Macros, PackOption, Recipe,
} from "@meal-planner/core";

export type Department = "produce" | "dairy" | "meat" | "fish" | "bakery" | "dry" | "canned" | "frozen"
  | "spices" | "sauces" | "sweets" | "drinks";
export type Cuisine = "international" | "slavic" | "czech" | "ukrainian";
export type MealType = "breakfast" | "lunch" | "dinner" | "snack" | "dessert";

/** As authored in JSON: macros are per 100 g (or 100 ml); pcs products also give pieceGrams. */
export interface ProductRecord {
  id: string; name: LocalizedText; unit: BaseUnit; department: Department;
  per100: Macros; pieceGrams?: number; packs: PackOption[]; components?: string[];
}
export interface RecipeRecord extends Omit<Recipe, "id"> { id: string; cuisine: Cuisine; mealTypes: MealType[] }
export interface Content {
  products: ProductRecord[]; recipes: RecipeRecord[]; allergyGroups: AllergyGroup[]; catalog: Catalog;
}
