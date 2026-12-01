import type { Catalog, LocalizedText, MealType, Occasion, Product, Recipe, RecipeIngredient } from "@meal-planner/core";
import type { TransactionSql } from "postgres";

export type Tx = TransactionSql;

/** Groups rows by key in one pass, keeping their order within each group. */
function groupBy<T, V>(rows: readonly T[], key: (r: T) => string, value: (r: T) => V): Map<string, V[]> {
  const groups = new Map<string, V[]>();
  for (const r of rows) {
    const k = key(r);
    const g = groups.get(k);
    if (g) g.push(value(r));
    else groups.set(k, [value(r)]);
  }
  return groups;
}

/**
 * The catalog as the planner needs it. Recipe `steps` are not loaded (`steps: []`): planning never uses
 * them, and the app reads steps directly from `recipes`. Retired recipes (dropped from the content but still
 * referenced by old plans) are skipped, with their ingredients.
 */
export async function loadCatalog(tx: Tx): Promise<Catalog> {
  const [productRows, packRows, componentRows, groupRows, groupProductRows, recipeRows, ingredientRows] = await Promise.all([
    tx<{ id: string; name: LocalizedText; unit: Product["unit"]; department: string; protein: string; fat: string; carbs: string; kcal: string }[]>`
      select id, name, unit, department, protein, fat, carbs, kcal from products order by id`,
    tx<{ product_id: string; size: number; price_czk: string }[]>`
      select product_id, size, price_czk from product_packs where source = 'estimate' order by size`,
    tx<{ product_id: string; component_id: string }[]>`
      select product_id, component_id from product_components order by component_id`,
    tx<{ id: string; name: LocalizedText }[]>`select id, name from allergy_groups order by id`,
    tx<{ group_id: string; product_id: string }[]>`
      select group_id, product_id from allergy_group_products order by product_id`,
    tx<{ id: string; name: LocalizedText; minutes: number; servings: number; kid_friendly: boolean; occasions: Occasion[];
      meal_types: MealType[] }[]>`
      select id, name, minutes, servings, kid_friendly, occasions, meal_types from recipes where not retired order by id`,
    tx<{ recipe_id: string; product_id: string; quantity: string }[]>`
      select ri.recipe_id, ri.product_id, ri.quantity from recipe_ingredients ri
      join recipes r on r.id = ri.recipe_id where not r.retired order by ri.product_id`,
  ]);

  const packs = groupBy(packRows, (r) => r.product_id, (r) => ({ size: r.size, priceCzk: Number(r.price_czk) }));
  const components = groupBy(componentRows, (r) => r.product_id, (r) => r.component_id);
  const groupProducts = groupBy(groupProductRows, (r) => r.group_id, (r) => r.product_id);
  const ingredients = groupBy(
    ingredientRows, (r) => r.recipe_id, (r): RecipeIngredient => ({ productId: r.product_id, quantity: Number(r.quantity) }),
  );

  const products = new Map<string, Product>();
  for (const r of productRows) {
    products.set(r.id, {
      id: r.id, name: r.name, unit: r.unit, department: r.department,
      macros: { protein: Number(r.protein), fat: Number(r.fat), carbs: Number(r.carbs), kcal: Number(r.kcal) },
      packs: packs.get(r.id) ?? [], components: components.get(r.id) ?? [],
    });
  }

  const allergyGroups = groupRows.map((g) => ({ id: g.id, name: g.name, productIds: groupProducts.get(g.id) ?? [] }));

  const recipes: Recipe[] = recipeRows.map((r) => ({
    id: r.id, name: r.name, steps: [], minutes: r.minutes, servings: r.servings,
    kidFriendly: r.kid_friendly, occasions: r.occasions, mealTypes: r.meal_types, ingredients: ingredients.get(r.id) ?? [],
  }));

  return { products, recipes, allergyGroups };
}
