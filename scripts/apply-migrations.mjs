// Applies pending supabase/migrations/*.sql to the remote project, tracked in app_private.schema_migrations
// with a sha256 checksum per file. Fails if an already applied file was edited (migrations are append-only).
// Usage: node scripts/apply-migrations.mjs [--seed]
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { planMigrations, sha256 } from "./lib/checks.mjs";
import { REF, ROOT, runSql } from "./lib/supabase.mjs";

const dir = join(ROOT, "supabase/migrations");
const seed = process.argv.includes("--seed");

await runSql(`create schema if not exists app_private;
revoke all on schema app_private from public, anon, authenticated;
create table if not exists app_private.schema_migrations (
  name text primary key,
  applied_at timestamptz default now()
);
alter table app_private.schema_migrations add column if not exists checksum text;`);

const quote = (v) => `'${String(v).replace(/'/g, "''")}'`;
const names = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
for (const name of names) {
  if (!/^[\w.-]+\.sql$/.test(name)) throw new Error(`unsafe migration file name: ${name}`);
}
const bodies = new Map(names.map((n) => [n, readFileSync(join(dir, n), "utf8")]));
const files = names.map((name) => ({ name, checksum: sha256(bodies.get(name)) }));
const checksumOf = new Map(files.map((f) => [f.name, f.checksum]));

const rows = await runSql("select name, checksum from app_private.schema_migrations order by name");
const plan = planMigrations(files, rows);
console.log(`project ${REF}: ${files.length} migrations, ${rows.length} already applied, ${plan.pending.length} pending`);
if (plan.missing.length) console.warn(`warning: applied but not in supabase/migrations: ${plan.missing.join(", ")}`);
if (plan.mismatched.length) {
  console.error(`FAILED: applied migrations were edited locally (checksum differs): ${plan.mismatched.join(", ")}\n` +
    "Never edit an applied migration; restore it and add a new forward migration instead.");
  process.exit(1);
}
for (const name of plan.backfill) {
  // First run after checksums were introduced: record the local file's checksum for rows applied before.
  await runSql(`update app_private.schema_migrations set checksum = ${quote(checksumOf.get(name))}
    where name = ${quote(name)} and checksum is null`);
  console.log(`checksum recorded for ${name}`);
}

for (const name of plan.pending) {
  try {
    await runSql(`begin;\n${bodies.get(name)}\n;\ninsert into app_private.schema_migrations(name, checksum) ` +
      `values (${quote(name)}, ${quote(checksumOf.get(name))});\ncommit;`);
  } catch (e) {
    console.error(`FAILED ${name}\n${e.message}`);
    // The endpoint uses a different backend per request, so the failed batch is already rolled back;
    // this is a defensive no-op in case a session were ever reused.
    await runSql("rollback;").catch((r) => console.error(`(best-effort rollback failed: ${r.message})`));
    process.exit(1);
  }
  console.log(`applied ${name}`);
}

if (seed) {
  await runSql(readFileSync(join(ROOT, "supabase/seed/dev_seed.sql"), "utf8"));
  const [c] = await runSql(`select
    (select count(*) from public.products where id like 'dev\\_%') as products,
    (select count(*) from public.recipes where id like 'dev\\_%') as recipes`);
  console.log(`seed: dev_seed.sql applied (${c.products} dev products, ${c.recipes} dev recipes)`);
}
