import type { Macros, MacroPreference, Product, ProductId, Recipe } from "./types";

const MACRO_KEYS = ["protein", "fat", "carbs", "kcal"] as const;

export function macrosPerServing(recipe: Recipe, products: Map<ProductId, Product>): Macros {
  if (!Number.isFinite(recipe.servings) || recipe.servings <= 0) {
    throw new Error(`Invalid recipe servings for ${recipe.id}: ${recipe.servings}`);
  }
  const total: Macros = { protein: 0, fat: 0, carbs: 0, kcal: 0 };
  for (const { productId, quantity } of recipe.ingredients) {
    const product = products.get(productId);
    if (!product) throw new Error(`Unknown product in recipe ${recipe.id}: ${productId}`);
    if (!Number.isFinite(quantity) || quantity < 0) {
      throw new Error(`Invalid quantity in recipe ${recipe.id} for product ${productId}: ${quantity}`);
    }
    for (const key of MACRO_KEYS) {
      if (!Number.isFinite(product.macros[key])) {
        throw new Error(`Invalid ${key} in product ${productId} (recipe ${recipe.id}): ${product.macros[key]}`);
      }
    }
    total.protein += (quantity * product.macros.protein) / 100;
    total.fat += (quantity * product.macros.fat) / 100;
    total.carbs += (quantity * product.macros.carbs) / 100;
    total.kcal += (quantity * product.macros.kcal) / 100;
  }
  const n = recipe.servings;
  return { protein: total.protein / n, fat: total.fat / n, carbs: total.carbs / n, kcal: total.kcal / n };
}

const TARGETS: Record<MacroPreference, { p: number; f: number; c: number }> = {
  balanced: { p: 0.25, f: 0.3, c: 0.45 },
  high_protein: { p: 0.35, f: 0.3, c: 0.35 },
  low_fat: { p: 0.3, f: 0.2, c: 0.5 },
  low_carb: { p: 0.3, f: 0.45, c: 0.25 },
};

/** 1 - half the L1 distance between the macro energy shares and the preference target. */
export function macroFit(m: Macros, pref: MacroPreference): number {
  const p = m.protein * 4, f = m.fat * 9, c = m.carbs * 4;
  const sum = p + f + c;
  if (sum <= 0) return 0;
  const t = TARGETS[pref];
  const score = 1 - (Math.abs(p / sum - t.p) + Math.abs(f / sum - t.f) + Math.abs(c / sum - t.c)) / 2;
  return Math.min(1, Math.max(0, score));
}
