import { macrosPerServing, type Product as CoreProduct, type Recipe as CoreRecipe } from "@meal-planner/core";

import { supabase } from "../../lib/supabase";
import { fromPostgrest } from "../errors";
import { CATALOG_STALE_TIME, queryKeys } from "../queryClient";
import type { Lang } from "../../auth/auth";
import type { Localized, Unit } from "../types";

export interface RecipeIngredient { productId: string; quantity: number; unit: Unit; name: string }
/** Grams of protein, fat and carbs and kcal. */
export interface Macros { protein: number; fat: number; carbs: number; kcal: number }
export interface Recipe {
  id: string;
  name: string;
  steps: string[];
  minutes: number;
  servings: number;
  kidFriendly: boolean;
  photoPath: string | null;
  retired: boolean;
  ingredients: RecipeIngredient[];
  /** Per serving (core's macrosPerServing); null when a product's nutrition is missing. */
  macros: Macros | null;
}
export interface ProductHit { id: string; name: string; unit: Unit; department: string }
export interface AllergyGroup { id: string; name: string }
export interface Store { id: string; name: string; kind: "store" | "delivery" }

type RecipeRow = {
  id: string; name: Localized; steps: Localized[]; minutes: number; servings: number; kid_friendly: boolean;
  photo_path: string | null; retired: boolean;
  recipe_ingredients: {
    product_id: string;
    quantity: number;
    products: ({ name: Localized; unit: Unit } & Partial<Record<keyof Macros, number | string>>) | null;
  }[];
};

/**
 * Per-serving macros of a recipe row, with core's helper (product macros are per 100 base units:
 * 100 g, 100 ml or 100 pieces). Null without ingredients, or when one has no product or a non-numeric value.
 */
function rowMacros(r: RecipeRow): Macros | null {
  if (r.recipe_ingredients.length === 0) return null;
  const products = new Map<string, CoreProduct>();
  for (const i of r.recipe_ingredients) {
    const p = i.products;
    if (!p) return null;
    const macros = {
      protein: Number(p.protein), fat: Number(p.fat), carbs: Number(p.carbs), kcal: Number(p.kcal),
    };
    if (!Object.values(macros).every(Number.isFinite)) return null;
    products.set(i.product_id, { id: i.product_id, name: p.name, unit: p.unit, department: "", macros, packs: [], components: [] });
  }
  const recipe: CoreRecipe = {
    id: r.id, name: r.name, steps: r.steps, minutes: r.minutes, servings: r.servings, kidFriendly: r.kid_friendly,
    occasions: [], ingredients: r.recipe_ingredients.map((i) => ({ productId: i.product_id, quantity: Number(i.quantity) })),
  };
  try {
    return macrosPerServing(recipe, products);
  } catch {
    return null;
  }
}

/**
 * Recipes by id, localized. Retired recipes are included on purpose: an old plan's slot may point to
 * one (browsing and search must filter `retired` themselves).
 */
export async function getRecipes(ids: readonly string[], lang: Lang): Promise<Recipe[]> {
  if (ids.length === 0) return [];
  const { data, error, status } = await supabase
    .from("recipes")
    .select(
      "id, name, steps, minutes, servings, kid_friendly, photo_path, retired, " +
        "recipe_ingredients(product_id, quantity, products(name, unit, protein, fat, carbs, kcal))",
    )
    .in("id", [...new Set(ids)]);
  if (error) throw fromPostgrest(error, status);
  return ((data ?? []) as unknown as RecipeRow[]).map((r) => ({
    id: r.id,
    name: r.name[lang],
    steps: r.steps.map((s) => s[lang]),
    minutes: r.minutes,
    servings: r.servings,
    kidFriendly: r.kid_friendly,
    photoPath: r.photo_path,
    retired: r.retired,
    ingredients: r.recipe_ingredients.map((i) => ({
      productId: i.product_id,
      quantity: Number(i.quantity),
      unit: i.products?.unit ?? "g",
      name: i.products?.name[lang] ?? i.product_id,
    })),
    macros: rowMacros(r),
  }));
}

/** Escape LIKE wildcards in user input. */
const likeEscape = (q: string) => q.replace(/[\\%_]/g, (c) => `\\${c}`);

/** Products whose name in `lang` contains `q` (case-insensitive), at most 30. */
export async function searchProducts(q: string, lang: Lang): Promise<ProductHit[]> {
  const term = q.trim();
  if (!term) return [];
  const { data, error, status } = await supabase
    .from("products")
    .select("id, name, unit, department")
    .ilike(`name->>${lang}`, `%${likeEscape(term)}%`)
    .limit(30);
  if (error) throw fromPostgrest(error, status);
  return ((data ?? []) as { id: string; name: Localized; unit: Unit; department: string }[])
    .map((p) => ({ id: p.id, name: p.name[lang], unit: p.unit, department: p.department }))
    .sort((a, b) => a.name.localeCompare(b.name, lang));
}

/** Products by id, localized (e.g. to label saved profile ids). Unknown ids are left out. */
export async function getProducts(ids: readonly string[], lang: Lang): Promise<ProductHit[]> {
  if (ids.length === 0) return [];
  const { data, error, status } = await supabase
    .from("products")
    .select("id, name, unit, department")
    .in("id", [...new Set(ids)]);
  if (error) throw fromPostgrest(error, status);
  return ((data ?? []) as { id: string; name: Localized; unit: Unit; department: string }[]).map((p) => ({
    id: p.id,
    name: p.name[lang],
    unit: p.unit,
    department: p.department,
  }));
}

export async function getAllergyGroups(lang: Lang): Promise<AllergyGroup[]> {
  const { data, error, status } = await supabase.from("allergy_groups").select("id, name");
  if (error) throw fromPostgrest(error, status);
  return ((data ?? []) as { id: string; name: Localized }[])
    .map((g) => ({ id: g.id, name: g.name[lang] }))
    .sort((a, b) => a.name.localeCompare(b.name, lang));
}

export async function getStores(): Promise<Store[]> {
  const { data, error, status } = await supabase.from("stores").select("id, name, kind").order("name");
  if (error) throw fromPostgrest(error, status);
  return (data ?? []) as Store[];
}

/** React Query options with the long catalog staleTime. */
export const catalogQueries = {
  recipes: (ids: readonly string[], lang: Lang) => ({
    queryKey: queryKeys.recipes(ids, lang),
    queryFn: () => getRecipes(ids, lang),
    staleTime: CATALOG_STALE_TIME,
  }),
  products: (q: string, lang: Lang) => ({
    queryKey: queryKeys.products(q.trim(), lang),
    queryFn: () => searchProducts(q, lang),
    staleTime: CATALOG_STALE_TIME,
  }),
  productsByIds: (ids: readonly string[], lang: Lang) => ({
    queryKey: ["catalog", "productsByIds", lang, [...new Set(ids)].sort()] as const,
    queryFn: () => getProducts(ids, lang),
    staleTime: CATALOG_STALE_TIME,
  }),
  allergyGroups: (lang: Lang) => ({
    queryKey: queryKeys.allergyGroups(lang),
    queryFn: () => getAllergyGroups(lang),
    staleTime: CATALOG_STALE_TIME,
  }),
  stores: () => ({ queryKey: queryKeys.stores(), queryFn: getStores, staleTime: CATALOG_STALE_TIME }),
};
