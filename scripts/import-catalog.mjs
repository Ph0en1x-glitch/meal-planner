// Imports content/ into the live Supabase catalog through the Management API. Idempotent: re-running changes nothing.
// Run: npm run catalog:import [-- --purge-dev-plans]   (vite-node resolves the TypeScript workspace sources)
// --purge-dev-plans first deletes plans and pantry rows that reference dev_ rows. Dev only: it deletes user data.
import { buildImportSql } from "../packages/content/src/sql.ts";
import { loadContent, validateContent } from "../packages/content/src/load.ts";
import { join } from "node:path";
import { REF, ROOT, runSql } from "./lib/supabase.mjs";

const purgeDevPlans = process.argv.includes("--purge-dev-plans");
const c = loadContent(join(ROOT, "content"));
const errors = validateContent(c).filter((i) => i.level === "error");
if (errors.length) {
  for (const e of errors.slice(0, 50)) console.error(`${e.code} ${e.id}: ${e.message}`);
  console.error(`REFUSED: content has ${errors.length} validation error(s); nothing was imported.`);
  process.exit(1);
}

const chunks = buildImportSql(c, { purgeDevPlans });
console.log(`project ${REF}: importing ${c.products.length} products, ${c.allergyGroups.length} allergy groups, ` +
  `${c.recipes.length} recipes in ${chunks.length} transactions${purgeDevPlans ? " (with --purge-dev-plans)" : ""}`);

let changed = 0;
for (const chunk of chunks) {
  const label = /^-- catalog import: (\S+)/.exec(chunk)?.[1] ?? "?";
  let rows;
  try {
    rows = await runSql(chunk);
  } catch (e) {
    // Each chunk is one transaction, so a failed chunk changed nothing; earlier chunks stay applied.
    console.error(`FAILED ${label}\n${e.message}`);
    process.exit(1);
  }
  const parts = [];
  for (const r of rows ?? []) {
    if (r.ids) parts.push(`${r.step}=${r.n}${r.n ? ` [${r.ids.join(", ")}]` : ""}`);
    else {
      parts.push(`${r.step}=${r.n}`);
      changed += Number(r.n);
    }
  }
  console.log(`${label}: ${parts.join(", ")}`);
}

const [counts] = await runSql(`select
  (select count(*)::int from public.products) as products,
  (select count(*)::int from public.product_packs) as packs,
  (select count(*)::int from public.allergy_groups) as allergy_groups,
  (select count(*)::int from public.recipes) as recipes,
  (select count(*)::int from public.recipe_ingredients) as ingredients,
  (select coalesce(array_agg(id order by id), '{}') from public.products where id like 'dev\\_%') as dev_products,
  (select coalesce(array_agg(id order by id), '{}') from public.recipes where id like 'dev\\_%') as dev_recipes`);
console.log(`rows changed: ${changed}`);
console.log(`catalog: ${counts.products} products, ${counts.packs} packs, ${counts.allergy_groups} allergy groups, ` +
  `${counts.recipes} recipes, ${counts.ingredients} ingredients`);
console.log(`remaining dev_ products: ${counts.dev_products.length ? counts.dev_products.join(", ") : "none"}`);
console.log(`remaining dev_ recipes: ${counts.dev_recipes.length ? counts.dev_recipes.join(", ") : "none"}`);
