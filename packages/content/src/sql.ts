// Generates the idempotent SQL that imports the content catalog into Supabase. Pure: no I/O.
//
// Every value travels inside a JSON document in a dollar-quoted literal (`$tag$[...]$tag$::jsonb`), read back
// with jsonb_to_recordset, so no value is ever spliced into SQL text. The tag is chosen per literal so that it
// does not occur in the JSON. Each chunk is one transaction that ends with a summary select of the rows it
// changed (the Management API returns the rows of the last statement that returns rows).
import type { Content } from "./types";

/** Upper bound for one chunk (bytes of UTF-8 SQL). */
export const MAX_CHUNK_BYTES = 300_000;
/** Data budget per chunk; leaves room for the SQL around the JSON literals. */
const DATA_BUDGET = 240_000;
const RECIPES_PER_CHUNK = 100;

export interface ImportOptions {
  /** Delete plans and pantry rows that reference dev_ rows first, so the dev_ rows can go too. Dev only. */
  purgeDevPlans?: boolean;
}

/** `$tag$json$tag$::jsonb` with a tag that does not occur in the JSON. */
function jsonLiteral(value: unknown): string {
  const json = JSON.stringify(value);
  let tag = "$j$";
  for (let i = 1; json.includes(tag); i++) tag = `$j${i}$`;
  return `${tag}${json}${tag}::jsonb`;
}

/** Records the row count of one data-modifying statement in the chunk's summary. */
function tracked(step: string, dml: string): string {
  if (!/^[a-z ]+$/.test(step)) throw new Error(`bad step name ${step}`);
  return `with x as (\n${dml}\nreturning 1)\ninsert into _import_changes (step, n) select '${step}', count(*) from x;`;
}

function chunk(label: string, statements: string[]): string {
  const text = [
    `-- catalog import: ${label}`,
    "begin;",
    "create temp table _import_changes (pos serial, step text not null, n int not null, ids text[]) on commit drop;",
    ...statements,
    "select step, n, ids from _import_changes order by pos;",
    "commit;",
    "",
  ].join("\n");
  const bytes = Buffer.byteLength(text, "utf8");
  if (bytes > MAX_CHUNK_BYTES) throw new Error(`chunk ${label} is ${bytes} bytes (max ${MAX_CHUNK_BYTES})`);
  return text;
}

/** Greedy batches by JSON size (and an optional count limit), keeping order. */
function batches<T>(items: T[], size: (item: T) => number, maxCount = Infinity): T[][] {
  const out: T[][] = [];
  let cur: T[] = [];
  let bytes = 0;
  for (const item of items) {
    const s = size(item);
    if (s > DATA_BUDGET) throw new Error(`one item is ${s} bytes, over the per-chunk data budget`);
    if (cur.length > 0 && (bytes + s > DATA_BUDGET || cur.length >= maxCount)) {
      out.push(cur);
      cur = [];
      bytes = 0;
    }
    cur.push(item);
    bytes += s;
  }
  if (cur.length > 0) out.push(cur);
  return out;
}

const jsonBytes = (v: unknown) => Buffer.byteLength(JSON.stringify(v), "utf8");

/** Temp table filled from a JSON array of records; dropped at commit. */
function tempFrom(name: string, rows: unknown[], columns: string): string {
  return `create temp table ${name} on commit drop as select * from jsonb_to_recordset(${jsonLiteral(rows)}) as t(${columns});`;
}

function tempIds(name: string, ids: string[]): string {
  return `create temp table ${name} on commit drop as select jsonb_array_elements_text(${jsonLiteral(ids)}) as id;`;
}

function productChunks(c: Content): string[] {
  const items = c.products.map((rec) => {
    const p = c.catalog.products.get(rec.id);
    if (!p) throw new Error(`product ${rec.id} missing from the catalog`);
    const { protein, fat, carbs, kcal } = p.macros;
    return {
      row: { id: p.id, name: p.name, unit: p.unit, department: p.department, protein, fat, carbs, kcal },
      packs: p.packs.map((k) => ({ product_id: p.id, size: k.size, price_czk: k.priceCzk })),
    };
  });
  const groups = batches(items, (i) => jsonBytes(i.row) + jsonBytes(i.packs));
  return groups.map((g, n) => chunk(`products-${n + 1}`, [
    tempFrom("_p", g.map((i) => i.row),
      "id text, name jsonb, unit text, department text, protein numeric, fat numeric, carbs numeric, kcal numeric"),
    tempFrom("_pk", g.flatMap((i) => i.packs), "product_id text, size integer, price_czk numeric"),
    tracked("products upserted", `insert into public.products as p (id, name, unit, department, protein, fat, carbs, kcal)
  select id, name, unit, department, protein, fat, carbs, kcal from _p
  on conflict (id) do update set name = excluded.name, unit = excluded.unit, department = excluded.department,
    protein = excluded.protein, fat = excluded.fat, carbs = excluded.carbs, kcal = excluded.kcal
  where (p.name, p.unit, p.department, p.protein, p.fat, p.carbs, p.kcal)
    is distinct from (excluded.name, excluded.unit, excluded.department, excluded.protein, excluded.fat, excluded.carbs, excluded.kcal)`),
    tracked("estimate packs deleted", `delete from public.product_packs k using _p
  where k.product_id = _p.id and k.source = 'estimate'
    and not exists (select 1 from _pk where _pk.product_id = k.product_id and _pk.size = k.size)`),
    tracked("estimate packs upserted", `insert into public.product_packs as k (product_id, size, price_czk, source)
  select product_id, size, price_czk, 'estimate' from _pk
  on conflict (product_id, size, source) do update set price_czk = excluded.price_czk
  where k.price_czk is distinct from excluded.price_czk`),
  ]));
}

function componentChunk(c: Content): string {
  const ids = c.products.map((p) => p.id);
  const rows = ids.flatMap((id) => (c.catalog.products.get(id)?.components ?? [])
    .map((component_id) => ({ product_id: id, component_id })));
  return chunk("components", [
    tempIds("_cp", ids),
    tempFrom("_c", rows, "product_id text, component_id text"),
    tracked("components deleted", `delete from public.product_components pc
  where pc.product_id in (select id from _cp)
    and not exists (select 1 from _c where _c.product_id = pc.product_id and _c.component_id = pc.component_id)`),
    tracked("components inserted", `insert into public.product_components (product_id, component_id)
  select product_id, component_id from _c on conflict do nothing`),
  ]);
}

/**
 * Group memberships follow the content for products in the content. Memberships of products outside it (stale
 * products kept for user data) are left alone, so blocking still covers them; they go when the product is deleted.
 */
function allergyGroupChunk(c: Content): string {
  return chunk("allergy_groups", [
    tempIds("_gp", c.products.map((p) => p.id)),
    tempFrom("_g", c.allergyGroups.map((g) => ({ id: g.id, name: g.name })), "id text, name jsonb"),
    tempFrom("_gm", c.allergyGroups.flatMap((g) => g.productIds.map((product_id) => ({ group_id: g.id, product_id }))),
      "group_id text, product_id text"),
    tracked("allergy groups upserted", `insert into public.allergy_groups as g (id, name) select id, name from _g
  on conflict (id) do update set name = excluded.name where g.name is distinct from excluded.name`),
    tracked("allergy group members deleted", `delete from public.allergy_group_products m
  where m.group_id in (select id from _g) and m.product_id in (select id from _gp)
    and not exists (select 1 from _gm where _gm.group_id = m.group_id and _gm.product_id = m.product_id)`),
    tracked("allergy group members inserted", `insert into public.allergy_group_products (group_id, product_id)
  select group_id, product_id from _gm on conflict do nothing`),
  ]);
}

function recipeChunks(c: Content): string[] {
  const items = c.recipes.map((r) => ({
    row: {
      id: r.id, name: r.name, steps: r.steps, minutes: r.minutes, servings: r.servings, kid_friendly: r.kidFriendly,
      occasions: r.occasions, meal_types: r.mealTypes, cuisine: r.cuisine,
      photo_path: c.photos[r.id]?.status === "ok" ? c.photos[r.id]!.photoPath ?? null : null,
    },
    ingredients: r.ingredients.map((i) => ({ recipe_id: r.id, product_id: i.productId, quantity: i.quantity })),
  }));
  const groups = batches(items, (i) => jsonBytes(i.row) + jsonBytes(i.ingredients), RECIPES_PER_CHUNK);
  return groups.map((g, n) => chunk(`recipes-${n + 1}`, [
    tempFrom("_r", g.map((i) => i.row), "id text, name jsonb, steps jsonb, minutes integer, servings integer, " +
      "kid_friendly boolean, occasions text[], meal_types text[], cuisine text, photo_path text"),
    tempFrom("_ri", g.flatMap((i) => i.ingredients), "recipe_id text, product_id text, quantity numeric"),
    // Every recipe in the content is live: retired = false (a recipe that comes back is un-retired).
    tracked("recipes upserted", `insert into public.recipes as r
    (id, name, steps, minutes, servings, kid_friendly, occasions, meal_types, cuisine, photo_path, retired)
  select id, name, steps, minutes, servings, kid_friendly, occasions, meal_types, cuisine, photo_path, false from _r
  on conflict (id) do update set name = excluded.name, steps = excluded.steps, minutes = excluded.minutes,
    servings = excluded.servings, kid_friendly = excluded.kid_friendly, occasions = excluded.occasions,
    meal_types = excluded.meal_types, cuisine = excluded.cuisine, photo_path = excluded.photo_path, retired = false
  where (r.name, r.steps, r.minutes, r.servings, r.kid_friendly, r.occasions, r.meal_types, r.cuisine, r.photo_path, r.retired)
    is distinct from (excluded.name, excluded.steps, excluded.minutes, excluded.servings, excluded.kid_friendly,
      excluded.occasions, excluded.meal_types, excluded.cuisine, excluded.photo_path, false)`),
    tracked("ingredients deleted", `delete from public.recipe_ingredients ri using _r
  where ri.recipe_id = _r.id
    and not exists (select 1 from _ri where _ri.recipe_id = ri.recipe_id and _ri.product_id = ri.product_id)`),
    tracked("ingredients upserted", `insert into public.recipe_ingredients as ri (recipe_id, product_id, quantity)
  select recipe_id, product_id, quantity from _ri
  on conflict (recipe_id, product_id) do update set quantity = excluded.quantity
  where ri.quantity is distinct from excluded.quantity`),
  ]));
}

/**
 * Removes dev_ rows and catalog rows that are not in the content, except rows still referenced by user data
 * (plan_slots, shopping_list_items, pantry_items), the recipes that are kept, or the components of kept products.
 * Kept (stale) recipes are marked retired, so the planner no longer picks them. The skipped ids are listed in the
 * summary select.
 */
function cleanupChunk(c: Content, opts: ImportOptions): string {
  const purge = opts.purgeDevPlans
    ? [
      tracked("purged plans", `delete from public.plans p
  where exists (select 1 from public.plan_slots s where s.plan_id = p.id and s.recipe_id like 'dev\\_%')
    or exists (select 1 from public.shopping_list_items i where i.plan_id = p.id and i.product_id like 'dev\\_%')`),
      tracked("purged pantry items", "delete from public.pantry_items where product_id like 'dev\\_%'"),
    ]
    : [];
  return chunk("cleanup", [
    tempIds("_cr", c.recipes.map((r) => r.id)),
    tempIds("_cprod", c.products.map((p) => p.id)),
    tempIds("_cg", c.allergyGroups.map((g) => g.id)),
    ...purge,
    tracked("stale recipes deleted", `delete from public.recipes r
  where r.id not in (select id from _cr)
    and not exists (select 1 from public.plan_slots s where s.recipe_id = r.id)`),
    tracked("stale recipes retired", `update public.recipes r set retired = true
  where r.id not in (select id from _cr) and not r.retired`),
    `create temp table _keep on commit drop as
with recursive k(id) as (
  select p.id from public.products p
  where p.id not in (select id from _cprod)
    and (exists (select 1 from public.shopping_list_items i where i.product_id = p.id)
      or exists (select 1 from public.pantry_items i where i.product_id = p.id)
      or exists (select 1 from public.recipe_ingredients ri where ri.product_id = p.id))
  union
  select pc.component_id from public.product_components pc join k on pc.product_id = k.id
)
select id from k;`,
    tracked("stale products deleted", `delete from public.products p
  where p.id not in (select id from _cprod) and p.id not in (select id from _keep)`),
    tracked("stale allergy groups deleted", "delete from public.allergy_groups g where g.id not in (select id from _cg)"),
    `insert into _import_changes (step, n, ids)
  select 'skipped recipes', count(*), coalesce(array_agg(id order by id), '{}') from public.recipes
  where id not in (select id from _cr);`,
    `insert into _import_changes (step, n, ids)
  select 'skipped products', count(*), coalesce(array_agg(id order by id), '{}') from public.products
  where id not in (select id from _cprod);`,
  ]);
}

/** Ordered chunks: products, components, allergy groups, recipes (≤ 100 per chunk), cleanup. */
export function buildImportSql(c: Content, opts: ImportOptions = {}): string[] {
  return [...productChunks(c), componentChunk(c), allergyGroupChunk(c), ...recipeChunks(c), cleanupChunk(c, opts)];
}
