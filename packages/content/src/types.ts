import type {
  AllergyGroup, BaseUnit, Catalog, LocalizedText, Macros, MealType, PackOption, Recipe,
} from "@meal-planner/core";

export type Department = "produce" | "dairy" | "meat" | "fish" | "bakery" | "dry" | "canned" | "frozen"
  | "spices" | "sauces" | "sweets" | "drinks";
export type Cuisine = "international" | "slavic" | "czech" | "ukrainian";
export type { MealType };

/** As authored in JSON: macros are per 100 g (or 100 ml); pcs products also give pieceGrams. */
export interface ProductRecord {
  id: string; name: LocalizedText; unit: BaseUnit; department: Department;
  per100: Macros; pieceGrams?: number; packs: PackOption[]; components?: string[];
}
export interface RecipeRecord extends Omit<Recipe, "id"> { id: string; cuisine: Cuisine; mealTypes: MealType[] }
/** One entry of content/photos/manifest.json, keyed by recipe id. */
export type PhotoEntry = {
  status: "ok" | "missing"; model?: string; pass?: 1 | 2 | 3; photoPath?: string; sha256?: string;
};
export interface Content {
  products: ProductRecord[]; recipes: RecipeRecord[]; allergyGroups: AllergyGroup[]; catalog: Catalog;
  /** content/photos/manifest.json (recipe id -> entry); {} when absent. */
  photos: Record<string, PhotoEntry>;
  /** content/photos/prompts.json (recipe id -> English description); {} when absent. */
  photoPrompts: Record<string, string>;
}
