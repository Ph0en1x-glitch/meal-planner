import { readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import postgres from "postgres";
import { afterAll, describe, expect, inject, it } from "vitest";
import { familyWithPlan } from "./fixtures";
import { asUser, createUser, db } from "./pg";

const sql = db();
afterAll(() => sql.end());

describe("plans, shopping list, pantry", () => {
  it("lets members tick items and see each other's ticks", async () => {
    const { owner, joiner, itemId } = await familyWithPlan(sql);
    await asUser(sql, joiner, (tx) => tx`update shopping_list_items set checked = true where id = ${itemId}`);
    expect(await asUser(sql, owner, (tx) => tx`select checked from shopping_list_items where id = ${itemId}`)).toEqual([
      { checked: true },
    ]);
  });

  it("allows updating only the checked column", async () => {
    const { owner, itemId } = await familyWithPlan(sql);
    await expect(
      asUser(sql, owner, (tx) => tx`update shopping_list_items set cost_czk = 0 where id = ${itemId}`),
    ).rejects.toThrow(/permission denied/);
  });

  it("hides plans, items and pantry of other households", async () => {
    const { itemId, planId, householdId, riceId } = await familyWithPlan(sql);
    const stranger = await createUser(sql);
    expect(await asUser(sql, stranger, (tx) => tx`select * from plans where id = ${planId}`)).toEqual([]);
    expect(await asUser(sql, stranger, (tx) => tx`select * from plan_slots where plan_id = ${planId}`)).toEqual([]);
    expect(await asUser(sql, stranger, (tx) => tx`select * from shopping_list_items where id = ${itemId}`)).toEqual([]);
    expect(
      await asUser(sql, stranger, (tx) => tx`update shopping_list_items set checked = true where id = ${itemId} returning 1`),
    ).toEqual([]);
    await expect(
      asUser(sql, stranger, (tx) => tx`insert into pantry_items (household_id, product_id, quantity) values (${householdId}, ${riceId}, 1)`),
    ).rejects.toThrow(/row-level security/);
  });

  it("publishes shopping_list_items for realtime", async () => {
    expect(
      await sql`select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'shopping_list_items'`,
    ).toHaveLength(1);
  });

  it("rejects negative pantry quantities", async () => {
    const { owner, riceId } = await familyWithPlan(sql);
    await expect(
      asUser(sql, owner, (tx) => tx`insert into pantry_items (product_id, quantity) values (${riceId}, -1)`),
    ).rejects.toThrow(/pantry_items_quantity_check/);
  });

  it("defaults household_id to the caller's household and supports pantry CRUD", async () => {
    const { joiner, householdId, riceId } = await familyWithPlan(sql);
    await asUser(sql, joiner, (tx) => tx`insert into pantry_items (product_id, quantity) values (${riceId}, 200)`);
    await asUser(sql, joiner, (tx) => tx`update pantry_items set quantity = 50 where product_id = ${riceId}`);
    expect(await sql`select household_id, quantity::int as q from pantry_items where product_id = ${riceId}`).toEqual([
      { household_id: householdId, q: 50 },
    ]);
    await asUser(sql, joiner, (tx) => tx`delete from pantry_items where product_id = ${riceId}`);
    expect(await sql`select 1 from pantry_items where product_id = ${riceId}`).toEqual([]);
  });

  it("lets members write plans, slots and items of their own household only", async () => {
    const f = await familyWithPlan(sql);
    const stranger = await createUser(sql);
    const insPlan = (hid: string | null) => (tx: any) =>
      tx`insert into plans (household_id, created_on, starts_on, weekly_budget_czk, total_czk, over_budget_czk)
         values (coalesce(${hid}, my_household_id()), current_date, current_date, 1000, 10, 0) returning id`;
    // default household + explicit foreign household
    const [mine] = await asUser(sql, f.owner, (tx) =>
      tx`insert into plans (created_on, starts_on, weekly_budget_czk, total_czk, over_budget_czk) values (current_date, current_date, 1000, 10, 0) returning household_id`);
    expect(mine).toEqual({ household_id: f.householdId });
    await expect(asUser(sql, stranger, insPlan(f.householdId))).rejects.toThrow(/row-level security/);

    // slots under a foreign plan
    await expect(
      asUser(sql, stranger, (tx) => tx`insert into plan_slots (plan_id, position, day, meal, kind, recipe_id, ingredients)
        values (${f.planId}, 1, 1, 'dinner', 'cook', ${f.recipeId}, '[]')`),
    ).rejects.toThrow(/row-level security/);
    await asUser(sql, f.joiner, (tx) => tx`insert into plan_slots (plan_id, position, day, meal, kind, recipe_id, ingredients)
      values (${f.planId}, 1, 1, 'dinner', 'cook', ${f.recipeId}, '[]')`);
    await expect(
      asUser(sql, f.joiner, (tx) => tx`insert into plan_slots (plan_id, position, day, meal, kind, recipe_id, ingredients)
        values (${f.planId}, -1, 0, 'dinner', 'cook', ${f.recipeId}, '[]')`),
    ).rejects.toThrow(/plan_slots_position_check/);

    // items: foreign household id, and own household under a foreign plan
    const other = await familyWithPlan(sql);
    const insItem = (planId: string, householdId: string, productId: string) => (tx: any) =>
      tx`insert into shopping_list_items (plan_id, household_id, product_id, department, needed, packs, cost_czk)
         values (${planId}, ${householdId}, ${productId}, 'dry', 1, '[]', 1)`;
    await expect(asUser(sql, f.owner, insItem(f.planId, other.householdId, other.riceId))).rejects.toThrow(/row-level security/);
    await expect(asUser(sql, f.owner, insItem(other.planId, f.householdId, other.riceId))).rejects.toThrow(/row-level security/);
    await asUser(sql, f.owner, insItem(f.planId, f.householdId, other.riceId));
    await expect(asUser(sql, f.owner, insItem(f.planId, f.householdId, other.riceId))).rejects.toThrow(
      /shopping_list_items_plan_id_product_id_key/,
    );

    // delete: cascades from plan, stranger deletes nothing
    expect(await asUser(sql, stranger, (tx) => tx`delete from plans where id = ${f.planId} returning 1`)).toEqual([]);
    await asUser(sql, f.owner, (tx) => tx`delete from plans where id = ${f.planId}`);
    expect(await sql`select 1 from plan_slots where plan_id = ${f.planId}`).toEqual([]);
    expect(await sql`select 1 from shopping_list_items where plan_id = ${f.planId}`).toEqual([]);
  });

  it("limits plan and slot updates to the columns the handler rewrites", async () => {
    const f = await familyWithPlan(sql);
    await asUser(sql, f.owner, (tx) => tx`update plans set total_czk = 5, over_budget_czk = 1, warnings = '{w}', leftovers = '[1]' where id = ${f.planId}`);
    await asUser(sql, f.owner, (tx) => tx`update plan_slots set occasion = 'picnic', rejected_recipe_ids = '{x}', ingredients = '[]' where plan_id = ${f.planId}`);
    await expect(asUser(sql, f.owner, (tx) => tx`update plans set weekly_budget_czk = 1 where id = ${f.planId}`)).rejects.toThrow(/permission denied/);
    await expect(asUser(sql, f.owner, (tx) => tx`update plans set household_id = gen_random_uuid() where id = ${f.planId}`)).rejects.toThrow(/permission denied/);
    await expect(asUser(sql, f.owner, (tx) => tx`update plan_slots set position = 5 where plan_id = ${f.planId}`)).rejects.toThrow(/permission denied/);
    await expect(asUser(sql, f.owner, (tx) => tx`update plan_slots set plan_id = gen_random_uuid() where plan_id = ${f.planId}`)).rejects.toThrow(/permission denied/);
  });

  it("has RLS on and minimal privileges for the plan tables", async () => {
    const privs = ["select", "insert", "update", "delete", "truncate", "references", "trigger"] as const;
    const granted = { select: true, insert: true, update: false, delete: true, truncate: false, references: false, trigger: false };
    const tables = ["pantry_items", "plan_slots", "plans", "shopping_list_items"];
    for (const t of tables) {
      const [r] = await sql<{ rls: boolean }[]>`select relrowsecurity as rls from pg_class where oid = ${`public.${t}`}::regclass`;
      expect(r!.rls, t).toBe(true);
      for (const p of privs) {
        const [g] = await sql<{ anon: boolean; auth: boolean }[]>`select
          has_table_privilege('anon', ${`public.${t}`}, ${p}) as anon,
          has_table_privilege('authenticated', ${`public.${t}`}, ${p}) as auth`;
        // Table-level only: updates are column grants (checked/quantity/...), never a table-level update.
        expect(g, `${t} ${p}`).toEqual({ anon: false, auth: granted[p] });
      }
    }
  });

  it("grants no client privileges on the shopping list id sequence", async () => {
    for (const role of ["anon", "authenticated"]) {
      for (const p of ["usage", "select", "update"]) {
        const [g] = await sql<{ ok: boolean }[]>`
          select has_sequence_privilege(${role}, 'public.shopping_list_items_id_seq', ${p}) as ok`;
        expect(g!.ok, `${role} ${p}`).toBe(false);
      }
    }
  });

  it("indexes the foreign keys used by deletes and lookups", async () => {
    const rows = await sql<{ tbl: string; cols: string }[]>`
      select i.indrelid::regclass::text as tbl,
        (select string_agg(a.attname, ',' order by k.n) from unnest(i.indkey) with ordinality k(attnum, n)
          join pg_attribute a on a.attrelid = i.indrelid and a.attnum = k.attnum) as cols
      from pg_index i where i.indrelid in ('public.plan_slots'::regclass, 'public.shopping_list_items'::regclass,
        'public.pantry_items'::regclass, 'public.invite_attempts'::regclass)`;
    const leading = rows.map((r) => `${r.tbl}(${r.cols.split(",")[0]})`);
    for (const want of ["plan_slots(recipe_id)", "shopping_list_items(product_id)", "shopping_list_items(household_id)",
      "pantry_items(product_id)", "invite_attempts(user_id)"]) {
      expect(leading).toContain(want);
    }
  });
});

describe("meals per day schema (0007)", () => {
  const ins = (f: { planId: string; recipeId: string }, v: { pos: number; day: number; meal: string; kind: string; cook?: number | null }) =>
    sql`insert into plan_slots (plan_id, position, day, meal, kind, cook_position, recipe_id, ingredients)
      values (${f.planId}, ${v.pos}, ${v.day}, ${v.meal}, ${v.kind}, ${v.cook ?? null}, ${f.recipeId}, '[]')`;

  it("backfills starts_on, day, meal and kind when 0007 is applied over existing rows", async () => {
    const url = new URL(inject("pgUrl"));
    url.pathname = "/backfill_test";
    const admin = postgres(inject("pgUrl"), { max: 1, onnotice: () => {} });
    await admin.unsafe("drop database if exists backfill_test");
    await admin.unsafe("create database backfill_test");
    await admin.end();
    const scratch = postgres(url.toString(), { max: 1, onnotice: () => {} });
    try {
      const dir = resolve(dirname(fileURLToPath(import.meta.url)), "../../../supabase/migrations");
      const files = readdirSync(dir).filter((n) => n.endsWith(".sql")).sort();
      // Roles are cluster-wide and already exist; the rest of the shim is per database.
      const shim = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "supabase-shim.sql"), "utf8");
      await scratch.unsafe(shim.replace(/^create role .*$/gm, ""));
      for (const f of files.filter((n) => n < "0007")) await scratch.unsafe(readFileSync(resolve(dir, f), "utf8"));
      const [h] = await scratch`insert into households (name) values ('h') returning id`;
      await scratch`insert into recipes (id, name, steps, minutes, servings)
        values ('r1', ${scratch.json({ ru: "x", cs: "x", en: "x" })}, '[]', 10, 2)`;
      const [p] = await scratch`insert into plans (household_id, created_on, weekly_budget_czk, total_czk, over_budget_czk)
        values (${h!.id}, '2026-11-02', 1000, 0, 0) returning id`;
      await scratch`insert into plan_slots (plan_id, position, recipe_id, ingredients)
        values (${p!.id}, 3, 'r1', '[]'), (${p!.id}, 5, 'r1', '[]'), (${p!.id}, 0, 'r1', '[]'), (${p!.id}, 6, 'r1', '[]'),
        (${p!.id}, 7, 'r1', '[]'), (${p!.id}, 13, 'r1', '[]'), (${p!.id}, 14, 'r1', '[]'), (${p!.id}, 20, 'r1', '[]')`;
      for (const f of files.filter((n) => n >= "0007")) await scratch.unsafe(readFileSync(resolve(dir, f), "utf8"));
      expect(await scratch`select starts_on::text, meal_types, min_cooks from plans`).toEqual([
        { starts_on: "2026-11-02", meal_types: ["dinner"], min_cooks: 0 },
      ]);
      const rows = await scratch`select position, day, meal, kind, cook_position, servings from plan_slots order by position`;
      expect(rows.map((r) => [r.position, r.day, r.meal])).toEqual([
        [0, 0, "dinner"], [3, 3, "dinner"], [5, 5, "dinner"], [6, 6, "dinner"], [7, 0, "lunch"], [13, 6, "lunch"],
        [14, 0, "breakfast"], [20, 6, "breakfast"],
      ]);
      expect(rows.every((r) => r.kind === "cook" && r.cook_position === null && r.servings === null)).toBe(true);
      expect(await scratch`select 1 from pg_indexes where indexname = 'plan_slots_day_meal_idx'`).toHaveLength(1);
    } finally {
      await scratch.end();
      const a2 = postgres(inject("pgUrl"), { max: 1, onnotice: () => {} });
      await a2.unsafe("drop database if exists backfill_test");
      await a2.end();
    }
  });

  it("checks day, meal, kind and the leftover link", async () => {
    const f = await familyWithPlan(sql);
    await expect(ins(f, { pos: 1, day: 7, meal: "dinner", kind: "cook" })).rejects.toThrow(/plan_slots_day_check/);
    await expect(ins(f, { pos: 1, day: -1, meal: "dinner", kind: "cook" })).rejects.toThrow(/plan_slots_day_check/);
    await expect(ins(f, { pos: 1, day: 1, meal: "brunch", kind: "cook" })).rejects.toThrow(/plan_slots_meal_check/);
    await expect(ins(f, { pos: 1, day: 1, meal: "dinner", kind: "side" })).rejects.toThrow(/plan_slots_kind_check/);
    await expect(ins(f, { pos: 1, day: 1, meal: "dinner", kind: "leftover" })).rejects.toThrow(/plan_slots_leftover_check/);
    await expect(ins(f, { pos: 1, day: 1, meal: "dinner", kind: "cook", cook: 0 })).rejects.toThrow(/plan_slots_leftover_check/);
    await ins(f, { pos: 5, day: 1, meal: "dinner", kind: "leftover", cook: 0 });
    await expect(ins(f, { pos: 6, day: 1, meal: "dinner", kind: "quick" })).rejects.toThrow(/plan_slots_day_meal_idx/);
  });

  it("validates meal_types on household_profile and plans", async () => {
    const f = await familyWithPlan(sql);
    const set = (v: string) => asUser(sql, f.owner, (tx) => tx`update household_profile set meal_types = ${v}::text[]`);
    await set("{breakfast,lunch,snack,dinner}");
    for (const bad of ["{}", "{brunch}", "{dinner,dinner}"]) {
      await expect(set(bad)).rejects.toThrow(/household_profile_meal_types_check/);
    }
    await expect(sql`update plans set meal_types = '{}' where id = ${f.planId}`).rejects.toThrow(/plans_meal_types_check/);
  });

  it("lets a client update meal_types but not the new plan_slots / plans columns", async () => {
    const f = await familyWithPlan(sql);
    await asUser(sql, f.owner, (tx) => tx`update household_profile set meal_types = '{lunch,dinner}'`);
    await expect(
      asUser(sql, f.owner, (tx) => tx`update plan_slots set kind = 'quick' where plan_id = ${f.planId}`),
    ).rejects.toThrow(/permission denied/);
    for (const col of ["day = 1", "meal = 'lunch'", "cook_position = 0", "servings = 2"]) {
      await expect(
        asUser(sql, f.owner, (tx) => tx.unsafe(`update plan_slots set ${col} where plan_id = '${f.planId}'`)),
      ).rejects.toThrow(/permission denied/);
    }
    for (const col of ["starts_on = current_date", "meal_types = '{lunch}'", "min_cooks = 1"]) {
      await expect(
        asUser(sql, f.owner, (tx) => tx.unsafe(`update plans set ${col} where id = '${f.planId}'`)),
      ).rejects.toThrow(/permission denied/);
    }
  });
});
