// Applies pending supabase/migrations/*.sql to the remote project, tracked in app_private.schema_migrations.
// Usage: node scripts/apply-migrations.mjs [--seed]
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { REF, ROOT, runSql } from "./lib/supabase.mjs";

const dir = join(ROOT, "supabase/migrations");
const seed = process.argv.includes("--seed");

await runSql(`create schema if not exists app_private;
revoke all on schema app_private from public, anon, authenticated;
create table if not exists app_private.schema_migrations (
  name text primary key,
  applied_at timestamptz default now()
);`);

const rows = await runSql("select name from app_private.schema_migrations order by name");
const applied = new Set(rows.map((r) => r.name));
const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
const pending = files.filter((f) => !applied.has(f));
console.log(`project ${REF}: ${files.length} migrations, ${applied.size} already applied, ${pending.length} pending`);

for (const name of pending) {
  if (!/^[\w.-]+\.sql$/.test(name)) throw new Error(`unsafe migration file name: ${name}`);
  const body = readFileSync(join(dir, name), "utf8");
  await runSql(`begin;\n${body}\n;\ninsert into app_private.schema_migrations(name) values ('${name}');\ncommit;`);
  console.log(`applied ${name}`);
}

if (seed) {
  await runSql(readFileSync(join(ROOT, "supabase/seed/dev_seed.sql"), "utf8"));
  const [c] = await runSql(`select
    (select count(*) from public.products where id like 'dev\\_%') as products,
    (select count(*) from public.recipes where id like 'dev\\_%') as recipes`);
  console.log(`seed: dev_seed.sql applied (${c.products} dev products, ${c.recipes} dev recipes)`);
}
