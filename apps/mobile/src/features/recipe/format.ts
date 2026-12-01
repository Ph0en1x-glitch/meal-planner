import type { PlanShoppingItem, Unit } from "../../data/types";
import { roundQuantity } from "../../lib/format";

/** An ingredient amount for the slot: `quantity × servings / recipeServings`, rounded per unit. */
export function scaleQuantity(quantity: number, unit: Unit, servings: number | null | undefined, recipeServings: number): number {
  const k = servings && servings > 0 && recipeServings > 0 ? servings / recipeServings : 1;
  return roundQuantity(quantity * k, unit);
}

type PricedItem = Pick<PlanShoppingItem, "productId" | "packs" | "costCzk">;

/**
 * Crowns per serving at this week's shopping-list prices (each product's cost over the amount bought).
 * Shown only when every ingredient is on this week's list: an ingredient that is not (at home, no
 * price) makes it null and the chip is left out, rather than showing an understated number.
 */
export function pricePerServing(
  ingredients: readonly { productId: string; quantity: number }[],
  servings: number,
  items: readonly PricedItem[],
): number | null {
  if (ingredients.length === 0 || !(servings > 0)) return null;
  const perUnit = new Map<string, number>();
  for (const i of items) {
    const bought = i.packs.reduce((s, p) => s + p.size * p.count, 0);
    if (bought > 0 && i.costCzk > 0) perUnit.set(i.productId, i.costCzk / bought);
  }
  let total = 0;
  for (const ing of ingredients) {
    const price = perUnit.get(ing.productId);
    if (price === undefined) return null;
    total += ing.quantity * price;
  }
  return total / servings;
}
