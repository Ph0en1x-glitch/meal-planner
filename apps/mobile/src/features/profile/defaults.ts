import type { HouseholdProfileRow } from "../../data/types";

/** The profile fields the settings forms edit (everything updatable except favourite recipes). */
export type ProfileValues = Omit<HouseholdProfileRow, "household_id" | "favorite_recipe_ids">;

/** Server defaults for a new profile (migrations 0002 and 0007), shown until the user changes a field. */
export const PROFILE_DEFAULTS: ProfileValues = {
  adults: 1,
  children: [],
  blocked_product_ids: [],
  blocked_group_ids: [],
  favorite_product_ids: [],
  disliked_product_ids: [],
  store_ids: [],
  macro_preference: "balanced",
  kid_mode: false,
  weekly_budget_czk: 1500,
  cooks_per_week: 4,
  meal_types: ["dinner"],
};

export type ProfileSection = "household" | "meals" | "allergies" | "tastes" | "budget";

/** Onboarding order, one section per step. */
export const PROFILE_SECTIONS: readonly ProfileSection[] = ["household", "meals", "allergies", "tastes", "budget"];

/** Which fields each section writes (skipping a step drops these so server defaults apply). */
export const SECTION_FIELDS: Record<ProfileSection, readonly (keyof ProfileValues)[]> = {
  household: ["adults", "children"],
  meals: ["meal_types", "cooks_per_week"],
  allergies: ["blocked_group_ids", "blocked_product_ids"],
  tastes: ["favorite_product_ids", "disliked_product_ids", "macro_preference", "kid_mode"],
  budget: ["weekly_budget_czk", "store_ids"],
};

/** The allergen group that triggers the coeliac notice (docs/backend.md, App obligations). */
export const GLUTEN_GROUP_ID = "gluten";
