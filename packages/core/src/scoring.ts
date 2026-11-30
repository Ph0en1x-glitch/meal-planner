import { macroFit, macrosPerServing } from "./macros";
import type { HouseholdProfile, PantryItem, Product, ProductId, Recipe } from "./types";

export function scoreRecipe(recipe: Recipe, ctx: {
  profile: HouseholdProfile; pantry: PantryItem[]; products: Map<ProductId, Product>;
}): number {
  const { profile, pantry, products } = ctx;
  const ids = new Set(recipe.ingredients.map((i) => i.productId));
  const favorites = new Set(profile.favoriteProductIds);
  const disliked = new Set(profile.dislikedProductIds);
  const inPantry = new Set(pantry.filter((p) => p.quantity > 0).map((p) => p.productId));

  let score = 0;
  if (profile.favoriteRecipeIds.includes(recipe.id)) score += 2;
  for (const id of ids) {
    if (favorites.has(id)) score += 1;
    if (disliked.has(id)) score -= 2;
  }
  // Pantry share counts ingredient lines (not distinct products).
  if (recipe.ingredients.length > 0) {
    const covered = recipe.ingredients.filter((i) => inPantry.has(i.productId)).length;
    score += 1.5 * (covered / recipe.ingredients.length);
  }
  return score + 2 * macroFit(macrosPerServing(recipe, products), profile.macroPreference);
}
