import { supabase } from "../../lib/supabase";
import { fromPostgrest } from "../errors";
import { CATALOG_STALE_TIME, queryKeys } from "../queryClient";
import type { Lang } from "../../auth/auth";
import type { Localized, Unit } from "../types";

export interface RecipeIngredient { productId: string; quantity: number; unit: Unit; name: string }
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
}
export interface ProductHit { id: string; name: string; unit: Unit; department: string }
export interface AllergyGroup { id: string; name: string }
export interface Store { id: string; name: string; kind: "store" | "delivery" }

type RecipeRow = {
  id: string; name: Localized; steps: Localized[]; minutes: number; servings: number; kid_friendly: boolean;
  photo_path: string | null; retired: boolean;
  recipe_ingredients: { product_id: string; quantity: number; products: { name: Localized; unit: Unit } | null }[];
};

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
        "recipe_ingredients(product_id, quantity, products(name, unit))",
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
