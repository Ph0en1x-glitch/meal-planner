import type { Catalog, LocalizedText, Occasion, Product, Recipe } from "@meal-planner/core";
import type { TransactionSql } from "postgres";

export type Tx = TransactionSql;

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
    tx<{ id: string; name: LocalizedText; steps: LocalizedText[]; minutes: number; servings: number; kid_friendly: boolean; occasions: Occasion[] }[]>`
      select id, name, steps, minutes, servings, kid_friendly, occasions from recipes order by id`,
    tx<{ recipe_id: string; product_id: string; quantity: string }[]>`
      select recipe_id, product_id, quantity from recipe_ingredients order by product_id`,
  ]);

  const products = new Map<string, Product>();
  for (const r of productRows) {
    products.set(r.id, {
      id: r.id, name: r.name, unit: r.unit, department: r.department,
      macros: { protein: Number(r.protein), fat: Number(r.fat), carbs: Number(r.carbs), kcal: Number(r.kcal) },
      packs: [], components: [],
    });
  }
  for (const r of packRows) products.get(r.product_id)?.packs.push({ size: r.size, priceCzk: Number(r.price_czk) });
  for (const r of componentRows) products.get(r.product_id)?.components.push(r.component_id);

  const allergyGroups = groupRows.map((g) => ({
    id: g.id, name: g.name,
    productIds: groupProductRows.filter((p) => p.group_id === g.id).map((p) => p.product_id),
  }));

  const recipes: Recipe[] = recipeRows.map((r) => ({
    id: r.id, name: r.name, steps: r.steps, minutes: r.minutes, servings: r.servings,
    kidFriendly: r.kid_friendly, occasions: r.occasions,
    ingredients: ingredientRows
      .filter((i) => i.recipe_id === r.id)
      .map((i) => ({ productId: i.product_id, quantity: Number(i.quantity) })),
  }));

  return { products, recipes, allergyGroups };
}
