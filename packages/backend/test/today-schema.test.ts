import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { seedCatalog } from "./fixtures";
import { asUser, createUser, db } from "./pg";

const sql = db();
afterAll(() => sql.end());
beforeAll(() => seedCatalog(sql));

/** Two members of one household, plus the household id. */
async function family() {
  const owner = await createUser(sql), joiner = await createUser(sql);
  const [inv] = await asUser(sql, owner, (tx) => tx<{ c: string }[]>`select create_invite() as c`);
  const [acc] = await asUser(sql, joiner, (tx) => tx<{ h: string }[]>`select accept_invite(${inv!.c}) ->> 'household_id' as h`);
  return { owner, joiner, householdId: acc!.h };
}

/** A pick with one item (t_rice), written as the owner role like the function does. */
async function pickFor(householdId: string) {
  await sql`insert into day_picks (household_id, picked_on, meal, recipe_id, servings, seen_recipe_ids, total_czk)
    values (${householdId}, '2026-12-17', 'dinner', 't_recipe_b', 2, '{t_recipe_b}', 40)`;
  const [item] = await sql<{ id: string }[]>`
    insert into day_pick_items (pick_household_id, product_id, department, needed, packs, cost_czk)
    values (${householdId}, 't_rice', 'dry', 150, '[]', 40) returning id`;
  return item!.id;
}

describe("day_picks schema (0011)", () => {
  it("has RLS on and lets clients only select, plus update day_pick_items.checked", async () => {
    const privs = ["select", "insert", "update", "delete", "truncate", "references", "trigger"] as const;
    for (const t of ["day_picks", "day_pick_items", "day_pick_history"]) {
      const [r] = await sql<{ rls: boolean }[]>`select relrowsecurity as rls from pg_class where oid = ${`public.${t}`}::regclass`;
      expect(r!.rls, t).toBe(true);
      for (const p of privs) {
        const [g] = await sql<{ anon: boolean; auth: boolean }[]>`select
          has_table_privilege('anon', ${`public.${t}`}, ${p}) as anon,
          has_table_privilege('authenticated', ${`public.${t}`}, ${p}) as auth`;
        expect(g, `${t} ${p}`).toEqual({ anon: false, auth: p === "select" });
      }
    }
    const cols = await sql<{ table_name: string; column_name: string }[]>`
      select table_name, column_name from information_schema.column_privileges
      where grantee in ('anon', 'authenticated') and privilege_type in ('INSERT', 'UPDATE')
        and table_name in ('day_picks', 'day_pick_items', 'day_pick_history')`;
    expect(cols).toEqual([{ table_name: "day_pick_items", column_name: "checked" }]);
    for (const role of ["anon", "authenticated"]) {
      for (const p of ["usage", "select", "update"]) {
        const [g] = await sql<{ ok: boolean }[]>`select has_sequence_privilege(${role}, 'public.day_pick_items_id_seq', ${p}) as ok`;
        expect(g!.ok, `${role} ${p}`).toBe(false);
      }
    }
  });

  it("shows a household only its own pick and items", async () => {
    const a = await family(), b = await family();
    await pickFor(a.householdId);
    await pickFor(b.householdId);
    for (const u of [a.owner, a.joiner]) {
      const picks = await asUser(sql, u, (tx) => tx`select household_id from day_picks`);
      expect(picks).toEqual([{ household_id: a.householdId }]);
      const items = await asUser(sql, u, (tx) => tx`select pick_household_id from day_pick_items`);
      expect(items).toEqual([{ pick_household_id: a.householdId }]);
    }
    expect(await asUser(sql, null, (tx) => tx`select 1 from day_picks`).catch((e) => String(e))).toMatch(/permission denied/);
  });

  it("lets a member tick an item; another household cannot", async () => {
    const a = await family(), b = await family();
    const id = await pickFor(a.householdId);
    expect(await asUser(sql, b.owner, (tx) => tx`update day_pick_items set checked = true where id = ${id} returning 1`)).toEqual([]);
    const upd = (u: string, v: boolean) =>
      asUser(sql, u, (tx) => tx`update day_pick_items set checked = ${v} where id = ${id} returning checked, checked_by`);
    expect(await upd(a.joiner, true)).toEqual([{ checked: true, checked_by: a.joiner }]);
    expect(await upd(a.owner, false)).toEqual([{ checked: false, checked_by: null }]);
  });

  it("denies clients any other write, checked_by included", async () => {
    const a = await family();
    const id = await pickFor(a.householdId);
    const denied = [
      (tx: any) => tx`update day_pick_items set checked_by = ${a.owner} where id = ${id}`,
      (tx: any) => tx`update day_pick_items set needed = 1 where id = ${id}`,
      (tx: any) => tx`update day_picks set recipe_id = 't_recipe_c'`,
      (tx: any) => tx`delete from day_pick_items where id = ${id}`,
      (tx: any) => tx`delete from day_picks`,
      (tx: any) => tx`insert into day_pick_items (pick_household_id, product_id, department, needed, packs, cost_czk)
        values (${a.householdId}, 't_milk', 'dry', 1, '[]', 1)`,
    ];
    for (const q of denied) await expect(asUser(sql, a.owner, q)).rejects.toThrow(/permission denied/);
  });

  it("sets checked_by from the caller on insert, so it cannot be forged", async () => {
    const a = await family();
    await pickFor(a.householdId);
    const claims = JSON.stringify({ sub: a.owner, role: "authenticated" });
    const [row] = await sql.begin(async (tx) => {
      await tx`select set_config('request.jwt.claims', ${claims}, true)`;
      return tx`insert into day_pick_items (pick_household_id, product_id, department, needed, packs, cost_czk, checked, checked_by)
        values (${a.householdId}, 't_milk', 'dry', 1, '[]', 1, true, ${a.joiner}) returning checked_by`;
    });
    expect(row!.checked_by).toBe(a.owner);
  });

  it("shows a household only its own pick history and denies client writes to it", async () => {
    const a = await family(), b = await family();
    for (const h of [a.householdId, b.householdId]) {
      await sql`insert into day_pick_history values (${h}, '2026-12-16', 't_recipe_b')`;
    }
    expect(await asUser(sql, a.joiner, (tx) => tx`select household_id from day_pick_history`))
      .toEqual([{ household_id: a.householdId }]);
    await expect(asUser(sql, a.owner, (tx) => tx`insert into day_pick_history values (${a.householdId}, '2026-12-15', 't_recipe_c')`))
      .rejects.toThrow(/permission denied/);
    await expect(asUser(sql, a.owner, (tx) => tx`delete from day_pick_history`)).rejects.toThrow(/permission denied/);
    await expect(asUser(sql, a.owner, (tx) => tx`update day_pick_history set recipe_id = 't_recipe_c'`))
      .rejects.toThrow(/permission denied/);
  });

  it("checks meal, max_minutes and occasion, and cascades items when the pick goes", async () => {
    const a = await family();
    const ins = (meal: string, maxMinutes: number | null, occasion: string | null) =>
      sql`insert into day_picks (household_id, picked_on, meal, max_minutes, occasion, recipe_id, servings, total_czk)
        values (${a.householdId}, '2026-12-17', ${meal}, ${maxMinutes}, ${occasion}, 't_recipe_b', 2, 0)`;
    await expect(ins("snack", null, null)).rejects.toThrow(/day_picks_meal_check/);
    await expect(ins("dinner", 30, null)).rejects.toThrow(/day_picks_max_minutes_check/);
    await expect(ins("dinner", null, "party")).rejects.toThrow(/day_picks_occasion_check/);
    await pickFor(a.householdId);
    await sql`delete from day_picks where household_id = ${a.householdId}`;
    expect(await sql`select 1 from day_pick_items where pick_household_id = ${a.householdId}`).toEqual([]);
  });

  it("publishes both tables to Realtime", async () => {
    const rows = await sql<{ t: string }[]>`select tablename as t from pg_publication_tables
      where pubname = 'supabase_realtime' and tablename like 'day_pick%' order by 1`;
    expect(rows.map((r) => r.t)).toEqual(["day_pick_items", "day_picks"]);
  });
});
