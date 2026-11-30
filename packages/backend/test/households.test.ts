import { afterAll, describe, expect, it } from "vitest";
import { asUser, createUser, db } from "./pg";

const sql = db();
const first = (rows: readonly Record<string, any>[]) => rows[0]!;
afterAll(() => sql.end());

describe("households", () => {
  it("creates a solo household with default profile on signup (also anonymous)", async () => {
    for (const isAnonymous of [false, true]) {
      const u = await createUser(sql, { isAnonymous });
      const [p] = await asUser(
        sql, u,
        (tx) => tx`select p.*, h.mode from household_profile p join households h on h.id = p.household_id`,
        { isAnonymous },
      );
      expect(p).toMatchObject({
        mode: "solo", adults: 1, children: [], macro_preference: "balanced",
        kid_mode: false, cooks_per_week: 3, blocked_product_ids: [], store_ids: [],
      });
      expect(Number(p!.weekly_budget_czk)).toBe(1500);
    }
  });

  it("isolates households from each other", async () => {
    const a = await createUser(sql), b = await createUser(sql);
    const { id: hb } = first(await asUser(sql, b, (tx) => tx`select id from households`));
    expect(await asUser(sql, a, (tx) => tx`select * from household_profile where household_id = ${hb}`)).toEqual([]);
    const res = await asUser(sql, a, (tx) => tx`update household_profile set adults = 9 where household_id = ${hb} returning 1`);
    expect(res).toEqual([]);
  });

  it("joins a family by invite and drops the old solo household with its data", async () => {
    const owner = await createUser(sql), joiner = await createUser(sql);
    const { id: oldH } = first(await asUser(sql, joiner, (tx) => tx`select id from households`));
    const { create_invite: code } = first(await asUser(sql, owner, (tx) => tx`select create_invite()`));
    expect(code).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$/);
    const { accept_invite: famH } = first(await asUser(sql, joiner, (tx) => tx`select accept_invite(${code})`));
    expect(await sql`select 1 from households where id = ${oldH}`).toEqual([]);
    expect(await sql`select 1 from household_profile where household_id = ${oldH}`).toEqual([]);
    expect(await asUser(sql, joiner, (tx) => tx`select id, mode from households`)).toEqual([{ id: famH, mode: "family" }]);
    expect(await asUser(sql, owner, (tx) => tx`select count(*)::int as n from household_members`)).toEqual([{ n: 2 }]);
  });

  it("accepting an invite to one's own household is a no-op", async () => {
    const owner = await createUser(sql);
    const { create_invite: code } = first(await asUser(sql, owner, (tx) => tx`select create_invite()`));
    const { my_household_id: h } = first(await asUser(sql, owner, (tx) => tx`select my_household_id()`));
    const { accept_invite: r } = first(await asUser(sql, owner, (tx) => tx`select accept_invite(${code})`));
    expect(r).toBe(h);
    expect(await asUser(sql, owner, (tx) => tx`select mode from households`)).toEqual([{ mode: "solo" }]);
  });

  it("rejects unknown and expired invites without changing membership", async () => {
    const owner = await createUser(sql), u = await createUser(sql);
    const before = await asUser(sql, u, (tx) => tx`select my_household_id() as h`);
    await expect(asUser(sql, u, (tx) => tx`select accept_invite('ZZZZZZZZ')`)).rejects.toThrow("invite_not_found");
    const { create_invite: code } = first(await asUser(sql, owner, (tx) => tx`select create_invite()`));
    await sql`update household_invites set expires_at = now() - interval '1 second' where code = ${code}`;
    await expect(asUser(sql, u, (tx) => tx`select accept_invite(${code})`)).rejects.toThrow("invite_expired");
    expect(await asUser(sql, u, (tx) => tx`select my_household_id() as h`)).toEqual(before);
  });

  it("leave_household puts the user in a new solo household", async () => {
    const owner = await createUser(sql), joiner = await createUser(sql);
    const { create_invite: code } = first(await asUser(sql, owner, (tx) => tx`select create_invite()`));
    const { accept_invite: famH } = first(await asUser(sql, joiner, (tx) => tx`select accept_invite(${code})`));
    const { leave_household: newH } = first(await asUser(sql, joiner, (tx) => tx`select leave_household()`));
    expect(newH).not.toBe(famH);
    expect(await asUser(sql, joiner, (tx) => tx`select id, mode from households`)).toEqual([{ id: newH, mode: "solo" }]);
    expect(await asUser(sql, joiner, (tx) => tx`select adults from household_profile`)).toEqual([{ adults: 1 }]);
    expect(await asUser(sql, owner, (tx) => tx`select count(*)::int as n from household_members`)).toEqual([{ n: 1 }]);
    expect(await asUser(sql, owner, (tx) => tx`select id from households`)).toEqual([{ id: famH }]);
  });

  it("leave_household of a sole member drops the old household", async () => {
    const u = await createUser(sql);
    const { id: oldH } = first(await asUser(sql, u, (tx) => tx`select id from households`));
    const { leave_household: newH } = first(await asUser(sql, u, (tx) => tx`select leave_household()`));
    expect(newH).not.toBe(oldH);
    expect(await sql`select 1 from households where id = ${oldH}`).toEqual([]);
  });

  it("does not let clients read invites or call RPCs as anon", async () => {
    const u = await createUser(sql);
    await expect(asUser(sql, u, (tx) => tx`select * from household_invites`)).rejects.toThrow(/permission denied/);
    await expect(asUser(sql, null, (tx) => tx`select create_invite()`)).rejects.toThrow(/permission denied/);
    await expect(asUser(sql, null, (tx) => tx`select accept_invite('ZZZZZZZZ')`)).rejects.toThrow(/permission denied/);
    await expect(asUser(sql, null, (tx) => tx`select leave_household()`)).rejects.toThrow(/permission denied/);
    await expect(asUser(sql, u, (tx) => tx`select handle_new_user()`)).rejects.toThrow(/permission denied/);
  });

  it("restricts what clients may change", async () => {
    const u = await createUser(sql);
    await expect(asUser(sql, u, (tx) => tx`insert into households default values`)).rejects.toThrow(/permission denied/);
    await expect(asUser(sql, u, (tx) => tx`delete from household_members`)).rejects.toThrow(/permission denied/);
    await expect(asUser(sql, u, (tx) => tx`update households set created_at = now()`)).rejects.toThrow(/permission denied/);
    await expect(
      asUser(sql, u, (tx) => tx`update household_profile set household_id = gen_random_uuid()`),
    ).rejects.toThrow(/permission denied/);
    await expect(asUser(sql, u, (tx) => tx`update household_profile set adults = -1`)).rejects.toThrow(
      /household_profile_adults_check/,
    );
    await asUser(sql, u, (tx) => tx`update households set name = 'Our home'`);
    expect(await asUser(sql, u, (tx) => tx`select name from households`)).toEqual([{ name: "Our home" }]);
  });

  it("has RLS on and minimal privileges for the household tables", async () => {
    const rows = await sql<{ relname: string; rls: boolean; anon: boolean; ins_del: boolean; any: boolean }[]>`
      select relname, relrowsecurity as rls,
        has_table_privilege('anon', c.oid, 'select,insert,update,delete,truncate,references,trigger') as anon,
        has_table_privilege('authenticated', c.oid, 'insert,delete,truncate,references,trigger') as ins_del,
        has_table_privilege('authenticated', c.oid, 'select,insert,update,delete,truncate,references,trigger') as any
      from pg_class c where relnamespace = 'public'::regnamespace and relkind = 'r'
        and relname in ('households','household_members','household_profile','household_invites')
      order by relname`;
    expect(rows.map((r) => r.relname)).toEqual(["household_invites", "household_members", "household_profile", "households"]);
    for (const r of rows) {
      expect(r, r.relname).toMatchObject({ rls: true, anon: false, ins_del: false });
      expect(r.any, r.relname).toBe(r.relname !== "household_invites");
    }
  });
});
