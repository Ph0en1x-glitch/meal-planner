import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { validateCatalog, type AllergyGroup, type CatalogIssue, type Product } from "@meal-planner/core";
import type { Content, Cuisine, Department, MealType, ProductRecord, RecipeRecord } from "./types";

const DEPARTMENT_SET = {
  produce: true, dairy: true, meat: true, fish: true, bakery: true, dry: true, canned: true, frozen: true,
  spices: true, sauces: true, sweets: true, drinks: true,
} satisfies Record<Department, true>;
const CUISINE_SET = { international: true, slavic: true, czech: true, ukrainian: true } satisfies Record<Cuisine, true>;
const MEAL_TYPE_SET = { breakfast: true, lunch: true, dinner: true, snack: true, dessert: true } satisfies Record<MealType, true>;
const DEPARTMENTS: readonly string[] = Object.keys(DEPARTMENT_SET);
const CUISINES: readonly string[] = Object.keys(CUISINE_SET);
const MEAL_TYPES: readonly string[] = Object.keys(MEAL_TYPE_SET);

function readArray<T>(file: string): T[] {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") throw new Error(`missing file ${file}`);
    throw new Error(`cannot read ${file}: ${(e as Error).message}`);
  }
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (e) {
    throw new Error(`invalid JSON in ${file}: ${(e as Error).message}`);
  }
  if (!Array.isArray(data)) throw new Error(`${file}: top level must be an array`);
  return data as T[];
}

function readDir<T>(dir: string): T[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f.endsWith(".json")).sort().flatMap((f) => readArray<T>(join(dir, f)));
}

function toProduct(r: ProductRecord): Product {
  // Core stores macros per 100 base units; for pcs that is per 100 pieces.
  const grams = Number(r.pieceGrams);
  const k = r.unit === "pcs" ? (Number.isFinite(grams) && grams > 0 ? grams : 0) : 1;
  // A missing or non-object per100 yields NaN macros, which validateCatalog reports as bad_number.
  const per100 = r.per100 !== null && typeof r.per100 === "object" ? r.per100 : ({} as Partial<ProductRecord["per100"]>);
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : NaN);
  const { protein, fat, carbs, kcal } = per100;
  return {
    id: r.id, name: r.name, unit: r.unit, department: r.department,
    macros: { protein: num(protein) * k, fat: num(fat) * k, carbs: num(carbs) * k, kcal: num(kcal) * k },
    packs: r.packs, components: r.components ?? [],
  };
}

export function loadContent(dir: string): Content {
  const products = readDir<ProductRecord>(join(dir, "products"));
  const recipes = readDir<RecipeRecord>(join(dir, "recipes"));
  const allergyGroups = readArray<AllergyGroup>(join(dir, "allergy-groups.json"));
  return {
    products, recipes, allergyGroups,
    catalog: {
      products: new Map(products.map((p) => [p.id, toProduct(p)])),
      recipes, allergyGroups,
    },
  };
}

/** validateCatalog plus rules that only apply to authored content. Sorted like validateCatalog. */
export function validateContent(c: Content): CatalogIssue[] {
  const issues: CatalogIssue[] = validateCatalog(c.catalog);
  const err = (code: string, id: string, message: string) => issues.push({ level: "error", code, id, message });
  const inRange = (n: number, lo: number, hi: number) => Number.isFinite(n) && n >= lo && n <= hi;

  const seen = new Set<string>();
  for (const p of c.products) {
    if (seen.has(p.id)) err("duplicate_id", p.id, `duplicate product id ${p.id}`);
    seen.add(p.id);
    if (!/^[a-z][a-z0-9_]{1,40}$/.test(p.id) || p.id.startsWith("dev_")) {
      err("bad_id", p.id, "product id must match ^[a-z][a-z0-9_]{1,40}$ and not start with dev_");
    }
    if (!DEPARTMENTS.includes(p.department)) err("bad_department", p.id, `unknown department ${p.department}`);
    if (p.unit === "pcs" && !(Number.isFinite(p.pieceGrams) && p.pieceGrams! > 0)) {
      err("pcs_without_piece_grams", p.id, "pcs product needs pieceGrams > 0");
    }
    // One row per (product, size) in product_packs: a duplicate would fail the import, so fail here.
    const sizes = (Array.isArray(p.packs) ? p.packs : []).map((k) => k?.size);
    for (const size of new Set(sizes.filter((s, i) => sizes.indexOf(s) !== i))) {
      err("duplicate_pack", p.id, `duplicate pack size ${size}`);
    }
  }
  for (const r of c.recipes) {
    if (!/^r_[a-z0-9_]{2,60}$/.test(r.id)) err("bad_id", r.id, "recipe id must match ^r_[a-z0-9_]{2,60}$");
    if (!CUISINES.includes(r.cuisine)) err("bad_cuisine", r.id, `unknown cuisine ${r.cuisine}`);
    // One row per (recipe, product) in recipe_ingredients: a duplicate would fail the import, so fail here.
    const pids = (Array.isArray(r.ingredients) ? r.ingredients : []).map((i) => i?.productId);
    for (const pid of new Set(pids.filter((x, i) => pids.indexOf(x) !== i))) {
      err("duplicate_ingredient", r.id, `ingredient ${pid} is listed more than once`);
    }
    if (!Array.isArray(r.mealTypes) || r.mealTypes.length === 0 || r.mealTypes.some((m) => !MEAL_TYPES.includes(m))) {
      err("bad_meal_type", r.id, "mealTypes must be a non-empty subset of breakfast, lunch, dinner, snack, dessert");
    }
    if (!inRange(r.minutes, 5, 480)) err("bad_range", r.id, `minutes must be 5-480 (got ${r.minutes})`);
    if (!inRange(r.servings, 1, 12)) err("bad_range", r.id, `servings must be 1-12 (got ${r.servings})`);
    if (!Array.isArray(r.steps) || !inRange(r.steps.length, 2, 12)) {
      err("bad_range", r.id, `steps must be 2-12 (got ${r.steps?.length ?? 0})`);
    }
  }

  const level = (i: CatalogIssue) => (i.level === "error" ? 0 : 1);
  const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  return issues.sort((a, b) => level(a) - level(b) || cmp(a.code, b.code) || cmp(a.id, b.id));
}

/**
 * The importer's gate: null when the content may be imported (warnings are allowed), otherwise the lines to print:
 * up to `maxListed` errors as `code id: message`, then a REFUSED summary with the total error count.
 */
export function importRefusal(c: Content, maxListed = 50): string[] | null {
  const errors = validateContent(c).filter((i) => i.level === "error");
  if (errors.length === 0) return null;
  return [
    ...errors.slice(0, maxListed).map((e) => `${e.code} ${e.id}: ${e.message}`),
    `REFUSED: content has ${errors.length} validation error(s); nothing was imported.`,
  ];
}
