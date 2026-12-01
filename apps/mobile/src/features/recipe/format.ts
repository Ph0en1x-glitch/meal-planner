import type { TFunction } from "i18next";

import type { PlanShoppingItem, Unit } from "../../data/types";
import type { Language } from "../../i18n";

/**
 * A sensible kitchen amount: g and ml to 5 (to the gram below 10, never rounded away to 0),
 * pcs to 0.5 (at least 0.5).
 */
export function roundQuantity(q: number, unit: Unit): number {
  if (!(q > 0)) return 0;
  if (unit === "pcs") return Math.max(0.5, Math.round(q * 2) / 2);
  if (q < 10) return Math.max(1, Math.round(q));
  return Math.round(q / 5) * 5;
}

/** An ingredient amount for the slot: `quantity × servings / recipeServings`, rounded per unit. */
export function scaleQuantity(quantity: number, unit: Unit, servings: number | null | undefined, recipeServings: number): number {
  const k = servings && servings > 0 && recipeServings > 0 ? servings / recipeServings : 1;
  return roundQuantity(quantity * k, unit);
}

const decimal = (n: number, lang: Language) => {
  const s = String(Math.round(n * 10) / 10);
  return lang === "en" ? s : s.replace(".", ",");
};

/** 150 g → "150 г", 1.5 pcs → "1,5 шт", 1500 g → "1,5 кг", 1000 ml → "1 л". */
export function formatQuantity(n: number, unit: Unit, t: TFunction, lang: Language): string {
  if (unit !== "pcs" && n >= 1000) return `${decimal(n / 1000, lang)} ${t(unit === "g" ? "recipe.units.kg" : "recipe.units.l")}`;
  return `${decimal(n, lang)} ${t(`recipe.units.${unit}`)}`;
}

type PricedItem = Pick<PlanShoppingItem, "productId" | "packs" | "costCzk">;

/**
 * Crowns per serving at the plan's shopping-list prices (each product's cost over the amount bought).
 * Null when an ingredient is not priced there (at home, no price), so the chip is left out rather
 * than showing a wrong number.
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
