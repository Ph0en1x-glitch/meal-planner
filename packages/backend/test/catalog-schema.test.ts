import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, describe, expect, it } from "vitest";
import type { Sql } from "postgres";
import { asUser, createUser, db } from "./pg";

const sql = db();
afterAll(() => sql.end());

const loc = (s: string) => ({ ru: s, cs: s, en: s });
const uid = () => randomUUID().slice(0, 8);
const TABLES = [
  "products", "product_components", "product_packs", "allergy_groups",
  "allergy_group_products", "recipes", "recipe_ingredients", "stores",
];

async function product(id: string) {
  await sql`insert into products values (${id}, ${sql.json(loc("Mléko"))}, 'ml', 'dairy', 3, 1.5, 4.8, 46)`;
}

describe("catalog schema", () => {
  it("lets anon and authenticated read the catalog", async () => {
    const user = await createUser(sql);
    const id = `p-${uid()}`;
    await product(id);
    expect(await asUser(sql, null, (tx) => tx`select id from products where id = ${id}`)).toHaveLength(1);
    expect(await asUser(sql, user, (tx) => tx`select id from products where id = ${id}`)).toHaveLength(1);
    expect(await asUser(sql, user, (tx) => tx`select id from stores`)).toHaveLength(9);
  });

  it("forbids client writes to the catalog", async () => {
    const user = await createUser(sql);
    await expect(
      asUser(sql, user, (tx) => tx`insert into stores values ('x','X','store')`),
    ).rejects.toThrow(/permission denied/);
    await expect(
      asUser(sql, null, (tx) => tx`insert into stores values ('x','X','store')`),
    ).rejects.toThrow(/permission denied/);
  });

  it("has RLS enabled and no write privileges for clients on every table", async () => {
    const rows = await sql<{ relname: string; relrowsecurity: boolean; anon: boolean; auth: boolean; sel: boolean }[]>`
      select relname, relrowsecurity,
        has_table_privilege('anon', c.oid, 'insert,update,delete,truncate,references,trigger') as anon,
        has_table_privilege('authenticated', c.oid, 'insert,update,delete,truncate,references,trigger') as auth,
        has_table_privilege('anon', c.oid, 'select') and has_table_privilege('authenticated', c.oid, 'select') as sel
      from pg_class c where relnamespace = 'public'::regnamespace and relkind = 'r' and relname = any(${TABLES}) order by relname`;
    expect(rows.map((r) => r.relname)).toEqual([...TABLES].sort());
    for (const r of rows) {
      expect(r, r.relname).toMatchObject({ relrowsecurity: true, anon: false, auth: false, sel: true });
    }
  });

  it("validates recipe steps as an array of localized strings", async () => {
    const ok = `r-${uid()}`;
    await sql`insert into recipes values (${ok}, ${sql.json(loc("x"))}, ${sql.json([loc("a"), loc("b")])}, 10, 2, false, '{birthday}')`;
    await expect(
      sql`insert into recipes values (${`r-${uid()}`}, ${sql.json(loc("x"))}, ${sql.json([loc("a"), { ru: "a" }])}, 10, 2, false, '{}')`,
    ).rejects.toThrow(/recipes_steps_check/);
    await expect(
      sql`insert into recipes values (${`r-${uid()}`}, ${sql.json(loc("x"))}, ${sql.json({ a: 1 })}, 10, 2, false, '{}')`,
    ).rejects.toThrow(/recipes_steps_check/);
  });

  it("rejects a product that is its own component", async () => {
    const id = `p-${uid()}`;
    await product(id);
    await expect(sql`insert into product_components values (${id}, ${id})`).rejects.toThrow(
      /product_components_check/,
    );
  });

  it.each<[string, RegExp, (s: Sql, pid: string) => PromiseLike<unknown>]>([
    ["missing locale key", /products_name_check/, (s) => s`insert into products values (${`b-${uid()}`}, ${s.json({ ru: "a", cs: "b" })}, 'g', 'd', 0,0,0,0)`],
    ["empty locale value", /products_name_check/, (s) => s`insert into products values (${`b-${uid()}`}, ${s.json({ ru: "", cs: "b", en: "c" })}, 'g', 'd', 0,0,0,0)`],
    ["unknown unit", /products_unit_check/, (s) => s`insert into products values (${`b-${uid()}`}, ${s.json(loc("x"))}, 'kg', 'd', 0,0,0,0)`],
    ["non-positive pack", /product_packs_size_check/, (s, pid) => s`insert into product_packs values (${pid}, 0, 10, 'estimate')`],
    ["unknown occasion", /recipes_occasions_check/, (s) => s`insert into recipes values (${`r-${uid()}`}, ${s.json(loc("x"))}, '[]', 10, 2, false, '{party}')`],
  ])("rejects bad catalog data: %s", async (_n, constraint, run) => {
    const pid = `p-${uid()}`;
    await product(pid);
    await expect(run(sql, pid)).rejects.toThrow(constraint);
  });

  it("stores recipe meal types and cuisine, rejecting unknown values", async () => {
    const id = `r-${uid()}`;
    await sql`insert into recipes (id, name, steps, minutes, servings, meal_types, cuisine)
      values (${id}, ${sql.json(loc("x"))}, ${sql.json([loc("a"), loc("b")])}, 10, 2, '{lunch,dinner}', 'czech')`;
    const [row] = await sql`select meal_types, cuisine from recipes where id = ${id}`;
    expect(row).toEqual({ meal_types: ["lunch", "dinner"], cuisine: "czech" });
    const legacy = `r-${uid()}`;
    await sql`insert into recipes values (${legacy}, ${sql.json(loc("x"))}, '[]', 10, 2, false, '{}')`;
    expect((await sql`select meal_types, cuisine from recipes where id = ${legacy}`)[0]).toEqual({ meal_types: [], cuisine: null });
    await expect(
      sql`insert into recipes (id, name, steps, minutes, servings, meal_types)
        values (${`r-${uid()}`}, ${sql.json(loc("x"))}, '[]', 10, 2, '{brunch}')`,
    ).rejects.toThrow(/recipes_meal_types_check/);
    await expect(
      sql`insert into recipes (id, name, steps, minutes, servings, cuisine)
        values (${`r-${uid()}`}, ${sql.json(loc("x"))}, '[]', 10, 2, 'french')`,
    ).rejects.toThrow(/recipes_cuisine_check/);
  });

  it("recipes.photo_path is select-only for clients and matches ^[a-z0-9_]+\\.webp$", async () => {
    const user = await createUser(sql);
    const id = `r-${uid()}`;
    await sql`insert into recipes (id, name, steps, minutes, servings, photo_path)
      values (${id}, ${sql.json(loc("x"))}, '[]', 10, 2, 'r_ok_1.webp')`;
    expect(await asUser(sql, user, (tx) => tx`select photo_path from recipes where id = ${id}`))
      .toEqual([{ photo_path: "r_ok_1.webp" }]);
    expect(await asUser(sql, null, (tx) => tx`select photo_path from recipes where id = ${id}`)).toHaveLength(1);
    await expect(
      asUser(sql, user, (tx) => tx`update recipes set photo_path = 'x.webp' where id = ${id}`),
    ).rejects.toThrow(/permission denied/);
    const [cols] = await sql<{ anon: boolean; auth: boolean }[]>`
      select has_column_privilege('anon', 'public.recipes', 'photo_path', 'insert,update') as anon,
        has_column_privilege('authenticated', 'public.recipes', 'photo_path', 'insert,update') as auth`;
    expect(cols).toEqual({ anon: false, auth: false });
    for (const bad of ["a.png", "A.webp", "a/b.webp", ".webp", "a.webp.png", "a b.webp"]) {
      await expect(
        sql`update recipes set photo_path = ${bad} where id = ${id}`, bad,
      ).rejects.toThrow(/recipes_photo_path_check/);
    }
  });

  describe("0009_photo_buckets_harden", () => {
    const file = readFileSync(new URL("../../../supabase/migrations/0009_photo_buckets_harden.sql", import.meta.url), "utf8");
    const ROLLBACK = new Error("rollback");

    it("skips cleanly when there is no storage schema (the harness)", async () => {
      await sql.unsafe(file);
    });

    it("sets public, mime types and size limits when a storage schema exists", async () => {
      let rows: unknown;
      await sql.begin(async (tx) => {
        await tx.unsafe(`create schema storage;
          create table storage.buckets (id text primary key, name text, public boolean,
            allowed_mime_types text[], file_size_limit bigint);
          insert into storage.buckets (id, name, public)
            values ('recipe-photos', 'recipe-photos', false), ('photo-originals', 'photo-originals', true), ('other', 'other', true)`);
        await tx.unsafe(file);
        rows = await tx.unsafe(`select id, public, allowed_mime_types, file_size_limit::int as lim from storage.buckets order by id`);
        throw ROLLBACK;
      }).catch((e) => { if (e !== ROLLBACK) throw e; });
      expect(rows).toEqual([
        { id: "other", public: true, allowed_mime_types: null, lim: null },
        { id: "photo-originals", public: false, allowed_mime_types: ["image/jpeg", "image/png", "image/webp"], lim: 10485760 },
        { id: "recipe-photos", public: true, allowed_mime_types: ["image/webp"], lim: 1048576 },
      ]);
    });
  });
});
