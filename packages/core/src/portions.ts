import type { AgeGroup, HouseholdProfile, Product, ProductId, Recipe, RecipeIngredient } from "./types";

const CHILD_FACTOR: Record<AgeGroup, number> = { under3: 0.25, "3-7": 0.5, "8-12": 0.75, "13+": 1 };

export function householdServings(profile: HouseholdProfile): number {
  return profile.adults + profile.children.reduce((sum, age) => sum + CHILD_FACTOR[age], 0);
}

/** Scales a recipe to `servings`: pcs round up to whole pieces, g/ml to 1 decimal.
 *  The product map supplies each ingredient's base unit. */
export function scaleIngredients(
  recipe: Recipe,
  servings: number,
  products: Map<ProductId, Product>,
): RecipeIngredient[] {
  if (!Number.isFinite(recipe.servings) || recipe.servings <= 0) {
    throw new Error(`Invalid recipe servings for ${recipe.id}: ${recipe.servings}`);
  }
  if (!Number.isFinite(servings) || servings < 0) throw new Error(`Invalid servings: ${servings}`);
  return recipe.ingredients.map(({ productId, quantity }) => {
    const product = products.get(productId);
    if (!product) throw new Error(`Unknown product: ${productId}`);
    if (!Number.isFinite(quantity) || quantity < 0) {
      throw new Error(`Invalid quantity in recipe ${recipe.id} for product ${productId}: ${quantity}`);
    }
    const scaled = (quantity * servings) / recipe.servings;
    // epsilon absorbs float noise (e.g. 3.0000000001 pcs) so it does not round up to 4
    const q = product.unit === "pcs" ? Math.ceil(scaled - 1e-9) : Math.round(scaled * 10) / 10;
    return { productId, quantity: Object.is(q, -0) ? 0 : q };
  });
}
