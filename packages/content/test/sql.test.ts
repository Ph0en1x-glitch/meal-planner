// Applies the import SQL to the local Postgres harness (packages/backend/test/pg.ts, all migrations).
// Run by vitest.db.config.ts; the tests share one database and run in order.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { validateCatalog, type LocalizedText } from "@meal-planner/core";
import type { Sql } from "postgres";
import { loadCatalog } from "../../backend/src/catalog";
import { createUser, db } from "../../backend/test/pg";
import { loadContent } from "../src/load";
import { buildImportSql } from "../src/sql";
import type { Content } from "../src/types";

const sql = db();
afterAll(() => sql.end());

const c = loadContent(fileURLToPath(new URL("../../../content", import.meta.url)));
const seed = readFileSync(new URL("../../../supabase/seed/dev_seed.sql", import.meta.url), "utf8");

/** Runs the chunks in order; returns the rows of each chunk's final summary select. */
async function importAll(content: Content, opts?: { purgeDevPlans?: boolean }) {
  const results: { step: string; n: number; ids: string[] | null }[][] = [];
  // Chunks carry their own begin/commit, so they need one reserved connection (postgres.js rule).
  const conn = await sql.reserve();
  try {
    for (const chunk of buildImportSql(content, opts)) {
      const res = (await conn.unsafe(chunk)) as unknown as unknown[];
    // postgres.js returns one result per statement for a multi-statement query; the summary is just before commit.
      const summary = res.filter(Array.isArray).filter((r) => r.length > 0).at(-1) as
        { step: string; n: number; ids: string[] | null }[] | undefined;
      results.push(summary ?? []);
    }
  } catch (e) {
    await conn.unsafe("rollback"); // leave the reserved connection usable for later tests
    throw e;
  } finally {
    conn.release();
  }
  return results;
}

async function snapshot(s: Sql) {
  const q = (text: string) => s.unsafe(text);
  return {
    products: await q("select * from products order by id"),
    packs: await q("select * from product_packs order by product_id, size, source"),
    components: await q("select * from product_components order by product_id, component_id"),
    groups: await q("select * from allergy_groups order by id"),
    members: await q("select * from allergy_group_products order by group_id, product_id"),
    recipes: await q("select * from recipes order by id"),
    ingredients: await q("select * from recipe_ingredients order by recipe_id, product_id"),
  };
}

const referencedDevRecipe = "dev_chicken_rice";

/** A new user's household (created by the signup trigger). */
async function newHousehold(): Promise<string> {
  const user = await createUser(sql);
  return (await sql<{ household_id: string }[]>`
    select household_id from household_members where user_id = ${user}`)[0]!.household_id;
}

async function planIn(household: string): Promise<string> {
  return (await sql<{ id: string }[]>`
    insert into plans (household_id, created_on, starts_on, weekly_budget_czk, total_czk, over_budget_czk)
    values (${household}, '2026-11-30', '2026-11-30', 1500, 100, 0) returning id`)[0]!.id;
}

describe("catalog import (local Postgres)", () => {
  let household: string;
  let devIngredients: string[];

  beforeAll(async () => {
    // Dev seed plus a user whose plan references one dev recipe, a shopping item and a pantry item on dev products.
    await sql.unsafe(seed);
    const exists = await sql`select 1 from recipes where id = ${referencedDevRecipe}`;
    expect(exists).toHaveLength(1);
    devIngredients = (await sql<{ product_id: string }[]>`
      select product_id from recipe_ingredients where recipe_id = ${referencedDevRecipe} order by product_id`)
      .map((r) => r.product_id);
    household = await newHousehold();
    const plan = await planIn(household);
    await sql`insert into plan_slots (plan_id, position, day, meal, kind, recipe_id, ingredients)
      values (${plan}, 0, 0, 'dinner', 'cook', ${referencedDevRecipe}, '[]')`;
    await sql`insert into shopping_list_items (plan_id, household_id, product_id, department, needed, packs, cost_czk)
      values (${plan}, ${household}, 'dev_salmon', 'fish', 200, '[]', 120)`;
    await sql`insert into pantry_items (household_id, product_id, quantity) values (${household}, 'dev_lentils', 500)`;
  });

  it("imports every recipe with meal types and cuisine", async () => {
    const conn = await sql.reserve();
    for (const chunk of buildImportSql(c)) await conn.unsafe(chunk);
    conn.release();
    expect((await sql`select count(*)::int n from recipes where starts_with(id, 'r_')`)[0]!.n).toBe(c.recipes.length);
    expect((await sql`select count(*)::int n from products where not starts_with(id, 'dev_')`)[0]!.n).toBe(c.products.length);
    expect((await sql`select count(*)::int n from allergy_groups`)[0]!.n).toBe(c.allergyGroups.length);
    expect((await sql`select meal_types, cuisine from recipes where id = ${c.recipes[0]!.id}`)[0])
      .toEqual({ meal_types: c.recipes[0]!.mealTypes, cuisine: c.recipes[0]!.cuisine });
  });

  it("is idempotent: same snapshot and zero changes on re-import", async () => {
    const before = await snapshot(sql);
    const results = await importAll(c);
    expect(await snapshot(sql)).toEqual(before);
    expect(results.length).toBe(buildImportSql(c).length);
    for (const rows of results) {
      expect(rows.length).toBeGreaterThan(0);
      for (const r of rows.filter((x) => !x.step.startsWith("skipped"))) expect([r.step, r.n]).toEqual([r.step, 0]);
    }
  });

  it("keeps referenced dev_ rows, removes unreferenced ones and reports the skipped ids", async () => {
    expect(await sql`select id from recipes where starts_with(id, 'dev_')`).toEqual([{ id: referencedDevRecipe }]);
    const keptProducts = [...new Set([...devIngredients, "dev_salmon", "dev_lentils"])].sort();
    expect((await sql`select id from products where starts_with(id, 'dev_') order by id`).map((r) => r.id)).toEqual(keptProducts);
    // kept products keep their packs, so the planner still prices them
    expect((await sql`select count(*)::int n from products p where starts_with(id, 'dev_')
      and not exists (select 1 from product_packs k where k.product_id = p.id)`)[0]!.n).toBe(0);
    const cleanup = (await importAll(c)).at(-1)!;
    expect(cleanup).toContainEqual({ step: "skipped recipes", n: 1, ids: [referencedDevRecipe] });
    expect(cleanup).toContainEqual({ step: "skipped products", n: keptProducts.length, ids: keptProducts });
  });

  it("loadCatalog over the imported DB passes validateCatalog", async () => {
    const catalog = await sql.begin((tx) => loadCatalog(tx));
    const steps = new Map((await sql<{ id: string; steps: LocalizedText[] }[]>`select id, steps from recipes`)
      .map((r) => [r.id, r.steps]));
    for (const r of catalog.recipes) r.steps = steps.get(r.id)!;
    expect(validateCatalog(catalog).filter((i) => i.level === "error")).toEqual([]);
    const p = c.catalog.products.get(c.products[0]!.id)!;
    expect(catalog.products.get(p.id)).toEqual({
      ...p, packs: [...p.packs].sort((a, b) => a.size - b.size), components: [...p.components].sort(),
    });
  });

  it("applies content edits and removals, and quotes values safely", async () => {
    const edited = structuredClone({ ...c, catalog: undefined }) as unknown as Content;
    const tricky = "O'Brien $j$ $$ \\ \"quoted\" ; drop table products; --";
    edited.products[0]!.name = { ...edited.products[0]!.name, en: tricky };
    const removed = edited.recipes.pop()!;
    edited.allergyGroups = edited.allergyGroups.filter((g) => g.id !== "lupin");
    edited.catalog = {
      products: new Map([...c.catalog.products].map(([id, p]) =>
        [id, id === edited.products[0]!.id ? { ...p, name: edited.products[0]!.name } : p])),
      recipes: edited.recipes, allergyGroups: edited.allergyGroups,
    };
    // A real (non-dev_) recipe dropped from content while a plan still uses it, and one nobody uses.
    const removedUnused = edited.recipes.pop()!;
    const plan = await planIn(await newHousehold());
    await sql`insert into plan_slots (plan_id, position, day, meal, kind, recipe_id, ingredients) values (${plan}, 0, 0, 'dinner', 'cook', ${removed.id}, '[]')`;

    const cleanup = (await importAll(edited)).at(-1)!;
    expect((await sql`select name->>'en' en from products where id = ${edited.products[0]!.id}`)[0]!.en).toBe(tricky);
    expect(await sql`select id from recipes where id = ${removedUnused.id}`).toEqual([]);
    expect(await sql`select id from allergy_groups where id = 'lupin'`).toEqual([]);
    // the referenced one survives with its ingredients and is reported as skipped
    expect(await sql`select id from recipes where id = ${removed.id}`).toEqual([{ id: removed.id }]);
    expect((await sql`select count(*)::int n from recipe_ingredients where recipe_id = ${removed.id}`)[0]!.n)
      .toBe(removed.ingredients.length);
    expect(cleanup.find((r) => r.step === "skipped recipes")!.ids).toEqual([referencedDevRecipe, removed.id].sort());
    expect((await sql`select retired from recipes where id = ${removed.id}`)[0]).toEqual({ retired: true });

    // restore (the plan goes first so later tests see only the dev_ plan)
    await sql`delete from plans where id = ${plan}`;
    await importAll(c);
    expect((await sql`select count(*)::int n from recipes where starts_with(id, 'r_')`)[0]!.n).toBe(c.recipes.length);
    expect((await sql`select retired from recipes where id = ${removed.id}`)[0]).toEqual({ retired: false });
    expect((await sql`select name from products where id = ${c.products[0]!.id}`)[0]!.name).toEqual(c.products[0]!.name);
  });

  it("imports photo_path from the manifest: ok -> {id}.webp, missing or absent -> null, other rows untouched", async () => {
    const [a, b, d] = c.recipes.slice(0, 3).map((r) => r.id) as [string, string, string];
    // a non-catalog row (kept because a plan uses it) with a photo_path the import must leave alone
    await sql`insert into recipes (id, name, steps, minutes, servings, photo_path)
      values ('r_t_photo_stale', ${sql.json({ ru: "x", cs: "x", en: "x" })}, '[]', 10, 2, 'r_t_photo_stale.webp')`;
    const plan = await planIn(await newHousehold());
    await sql`insert into plan_slots (plan_id, position, day, meal, kind, recipe_id, ingredients)
      values (${plan}, 0, 0, 'dinner', 'cook', 'r_t_photo_stale', '[]')`;
    // baseline without photos (the real manifest now covers every recipe)
    const base: Content = { ...c, photos: {} };
    const withPhotos: Content = {
      ...base,
      photos: { [a]: { status: "ok", photoPath: `${a}.webp` }, [b]: { status: "missing" } },
    };
    try {
      await importAll(base);
      const results = await importAll(withPhotos);
      expect(results.flat().find((r) => r.step === "recipes upserted")!.n).toBe(1);
      const photo = async (id: string) => (await sql`select photo_path from recipes where id = ${id}`)[0]!.photo_path;
      expect(await photo(a)).toBe(`${a}.webp`);
      expect(await photo(b)).toBeNull();
      expect(await photo(d)).toBeNull();
      expect(await photo("r_t_photo_stale")).toBe("r_t_photo_stale.webp");
      // re-import changes nothing
      for (const rows of await importAll(withPhotos)) {
        for (const r of rows.filter((x) => !x.step.startsWith("skipped"))) expect([r.step, r.n]).toEqual([r.step, 0]);
      }
      // dropping the entry clears it again
      await importAll(base);
      expect(await photo(a)).toBeNull();
      expect(await photo("r_t_photo_stale")).toBe("r_t_photo_stale.webp");
    } finally {
      await sql`delete from plans where id = ${plan}`;
      await sql`delete from recipes where id = 'r_t_photo_stale'`;
    }
  });

  it("keeps a stale non-dev_ product used by a kept recipe, with its components recursively", async () => {
    // Stale chain outside content: t_stale_base -> t_stale_mid -> t_stale_leaf (components), used by a
    // stale recipe a plan still references. Plus an unused stale product with a component: both go.
    const name = (en: string) => sql.json({ ru: en, cs: en, en });
    for (const id of ["t_stale_base", "t_stale_mid", "t_stale_leaf", "t_gone", "t_gone_part"]) {
      await sql`insert into products (id, name, unit, department, protein, fat, carbs, kcal)
        values (${id}, ${name(id)}, 'g', 'dry', 1, 1, 1, 17)`;
      await sql`insert into product_packs (product_id, size, price_czk) values (${id}, 100, 10)`;
    }
    await sql`insert into product_components (product_id, component_id) values
      ('t_stale_base', 't_stale_mid'), ('t_stale_mid', 't_stale_leaf'), ('t_gone', 't_gone_part')`;
    await sql`insert into recipes (id, name, steps, minutes, servings)
      values ('r_t_stale', ${name("stale")}, ${sql.json([{ ru: "a", cs: "a", en: "a" }, { ru: "b", cs: "b", en: "b" }])}, 10, 2)`;
    await sql`insert into recipe_ingredients (recipe_id, product_id, quantity) values ('r_t_stale', 't_stale_base', 100)`;
    const plan = await planIn(await newHousehold());
    await sql`insert into plan_slots (plan_id, position, day, meal, kind, recipe_id, ingredients) values (${plan}, 0, 0, 'dinner', 'cook', 'r_t_stale', '[]')`;

    const cleanup = (await importAll(c)).at(-1)!;
    const stale = await sql`select id from products where starts_with(id, 't_') order by id`;
    expect(stale.map((r) => r.id)).toEqual(["t_stale_base", "t_stale_leaf", "t_stale_mid"]);
    expect(await sql`select product_id, component_id from product_components where starts_with(product_id, 't_')
      order by product_id`).toEqual([
      { product_id: "t_stale_base", component_id: "t_stale_mid" },
      { product_id: "t_stale_mid", component_id: "t_stale_leaf" },
    ]);
    expect(cleanup.find((r) => r.step === "skipped recipes")!.ids).toContain("r_t_stale");
    expect(cleanup.find((r) => r.step === "skipped products")!.ids)
      .toEqual(expect.arrayContaining(["t_stale_base", "t_stale_leaf", "t_stale_mid"]));
    expect(cleanup.find((r) => r.step === "skipped products")!.ids).not.toContain("t_gone");

    // once the plan is gone, the next import removes the whole chain
    await sql`delete from plans where id = ${plan}`;
    await importAll(c);
    expect(await sql`select id from products where starts_with(id, 't_')`).toEqual([]);
    expect(await sql`select id from recipes where id = 'r_t_stale'`).toEqual([]);
  });

  it("retires a stale recipe a plan still uses; its stale products keep their allergy groups", async () => {
    const name = (en: string) => sql.json({ ru: en, cs: en, en });
    await sql`insert into products (id, name, unit, department, protein, fat, carbs, kcal)
      values ('t_ret_cheese', ${name("cheese")}, 'g', 'dairy', 25, 30, 1, 370)`;
    await sql`insert into product_packs (product_id, size, price_czk) values ('t_ret_cheese', 100, 30)`;
    await sql`insert into allergy_group_products (group_id, product_id) values ('milk', 't_ret_cheese')`;
    await sql`insert into recipes (id, name, steps, minutes, servings, meal_types)
      values ('r_t_retired', ${name("retired")}, ${sql.json([{ ru: "a", cs: "a", en: "a" }, { ru: "b", cs: "b", en: "b" }])},
        10, 2, '{lunch}')`;
    await sql`insert into recipe_ingredients (recipe_id, product_id, quantity) values ('r_t_retired', 't_ret_cheese', 100)`;
    const plan = await planIn(await newHousehold());
    await sql`insert into plan_slots (plan_id, position, day, meal, kind, recipe_id, ingredients) values (${plan}, 0, 0, 'dinner', 'cook', 'r_t_retired', '[]')`;
    // a content recipe wrongly marked retired comes back
    const live = c.recipes[0]!.id;
    await sql`update recipes set retired = true where id = ${live}`;

    const results = await importAll(c);
    expect((await sql`select retired from recipes where id = 'r_t_retired'`)[0]).toEqual({ retired: true });
    expect((await sql`select retired from recipes where id = ${live}`)[0]).toEqual({ retired: false });
    expect(await sql`select group_id from allergy_group_products where product_id = 't_ret_cheese'`)
      .toEqual([{ group_id: "milk" }]);
    expect(results.flat()).toContainEqual(expect.objectContaining({ step: "stale recipes retired", n: 1 }));
    expect(await sql`select count(*)::int n from recipes where retired and id in
      (select jsonb_array_elements_text(${sql.json(c.recipes.map((r) => r.id))}))`).toEqual([{ n: 0 }]);
    const catalog = await sql.begin((tx) => loadCatalog(tx));
    expect(catalog.recipes.map((r) => r.id)).not.toContain("r_t_retired");
    expect(catalog.recipes.map((r) => r.id)).toContain(live);
    // the stale product is still loaded with its group, so plans that show it stay consistent
    expect(catalog.allergyGroups.find((g) => g.id === "milk")!.productIds).toContain("t_ret_cheese");

    // a second import changes nothing
    for (const rows of await importAll(c)) {
      for (const r of rows.filter((x) => !x.step.startsWith("skipped"))) expect([r.step, r.n]).toEqual([r.step, 0]);
    }

    // once the plan is gone, the next import removes the recipe and the product
    await sql`delete from plans where id = ${plan}`;
    await importAll(c);
    expect(await sql`select id from recipes where id = 'r_t_retired'`).toEqual([]);
    expect(await sql`select id from products where id = 't_ret_cheese'`).toEqual([]);
  });

  it("--purge-dev-plans deletes plans and pantry rows on dev_ rows, then the dev_ rows", async () => {
    const results = await importAll(c, { purgeDevPlans: true });
    expect(results.at(-1)).toContainEqual(expect.objectContaining({ step: "purged plans", n: 1 }));
    expect(results.at(-1)).toContainEqual(expect.objectContaining({ step: "purged pantry items", n: 1 }));
    expect(await sql`select id from recipes where starts_with(id, 'dev_')`).toEqual([]);
    expect(await sql`select id from products where starts_with(id, 'dev_')`).toEqual([]);
    expect(await sql`select id from plans where household_id = ${household}`).toEqual([]);
    expect((await sql`select count(*)::int n from recipes`)[0]!.n).toBe(c.recipes.length);
  });
});
