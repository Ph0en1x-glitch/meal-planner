import { afterAll, describe, expect, it } from "vitest";
import { asUser, createUser, db } from "./pg";

const sql = db();
const first = (rows: readonly Record<string, any>[]) => rows[0]!;
afterAll(() => sql.end());

type Accept = { status: "joined"; household_id: string } | { status: "invite_not_found" | "invite_expired" };
/** accept_invite returns a status object; failures are statuses (not raised) so the throttle row persists. */
const accept = async (user: string, code: string): Promise<Accept> =>
  first(await asUser(sql, user, (tx) => tx`select accept_invite(${code}) as r`)).r;
const joined = async (user: string, code: string): Promise<string> => {
  const r = await accept(user, code);
  if (r.status !== "joined") throw new Error(r.status);
  return r.household_id;
};
const invite = async (user: string): Promise<string> =>
  first(await asUser(sql, user, (tx) => tx`select create_invite()`)).create_invite;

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
    const famH = await joined(joiner, code);
    expect(await sql`select 1 from households where id = ${oldH}`).toEqual([]);
    expect(await sql`select 1 from household_profile where household_id = ${oldH}`).toEqual([]);
    expect(await asUser(sql, joiner, (tx) => tx`select id, mode from households`)).toEqual([{ id: famH, mode: "family" }]);
    expect(await asUser(sql, owner, (tx) => tx`select count(*)::int as n from household_members`)).toEqual([{ n: 2 }]);
  });

  it("accepting an invite to one's own household is a no-op", async () => {
    const owner = await createUser(sql);
    const { create_invite: code } = first(await asUser(sql, owner, (tx) => tx`select create_invite()`));
    const { my_household_id: h } = first(await asUser(sql, owner, (tx) => tx`select my_household_id()`));
    expect(await accept(owner, code)).toEqual({ status: "joined", household_id: h });
    expect(await asUser(sql, owner, (tx) => tx`select mode from households`)).toEqual([{ mode: "solo" }]);
  });

  it("rejects unknown and expired invites without changing membership", async () => {
    const owner = await createUser(sql), u = await createUser(sql);
    const before = await asUser(sql, u, (tx) => tx`select my_household_id() as h`);
    expect(await accept(u, "ZZZZZZZZ")).toEqual({ status: "invite_not_found" });
    const { create_invite: code } = first(await asUser(sql, owner, (tx) => tx`select create_invite()`));
    await sql`update household_invites set expires_at = now() - interval '1 second' where code = ${code}`;
    expect(await accept(u, code)).toEqual({ status: "invite_expired" });
    expect(await asUser(sql, u, (tx) => tx`select my_household_id() as h`)).toEqual(before);
  });

  it("leave_household puts the user in a new solo household", async () => {
    const owner = await createUser(sql), joiner = await createUser(sql);
    const { create_invite: code } = first(await asUser(sql, owner, (tx) => tx`select create_invite()`));
    const famH = await joined(joiner, code);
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
    await expect(asUser(sql, u, (tx) => tx`update households set mode = 'family'`)).rejects.toThrow(/permission denied/);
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

  it("cannot update another household", async () => {
    const a = await createUser(sql), b = await createUser(sql);
    const hb = first(await asUser(sql, b, (tx) => tx`select id from households`)).id;
    expect(await asUser(sql, a, (tx) => tx`update households set name = 'x' where id = ${hb} returning 1`)).toEqual([]);
  });

  it("does not let clients execute create_solo_household", async () => {
    const u = await createUser(sql);
    await expect(asUser(sql, u, (tx) => tx`select create_solo_household(${u})`)).rejects.toThrow(/permission denied/);
  });

  it("raises not_authenticated for an authenticated role without a subject", async () => {
    for (const q of ["create_invite()", "accept_invite('ABCDEFGH')", "leave_household()", "revoke_invites()"]) {
      await expect(
        sql.begin(async (tx) => {
          await tx`select set_config('request.jwt.claims', ${JSON.stringify({ role: "authenticated" })}, true)`;
          await tx.unsafe("set local role authenticated");
          await tx.unsafe(`select ${q}`);
        }),
      ).rejects.toThrow("not_authenticated");
    }
  });

  it("normalizes invite codes", async () => {
    const owner = await createUser(sql), u = await createUser(sql);
    const { create_invite: code } = first(await asUser(sql, owner, (tx) => tx`select create_invite()`));
    const typed = ` ${String(code).toLowerCase()} `;
    const h = await joined(u, typed);
    expect(first(await asUser(sql, owner, (tx) => tx`select my_household_id() as h`)).h).toBe(h);
  });

  it("removes a deleted user's solo household and profile but keeps a family with other members", async () => {
    const owner = await createUser(sql), joiner = await createUser(sql), solo = await createUser(sql);
    const soloH = first(await asUser(sql, solo, (tx) => tx`select id from households`)).id;
    const { create_invite: code } = first(await asUser(sql, owner, (tx) => tx`select create_invite()`));
    const famH = await joined(joiner, code);
    await sql`delete from auth.users where id = ${solo}`;
    expect(await sql`select 1 from households where id = ${soloH}`).toEqual([]);
    expect(await sql`select 1 from household_profile where household_id = ${soloH}`).toEqual([]);
    await sql`delete from auth.users where id = ${joiner}`;
    expect(await sql`select id from households where id = ${famH}`).toEqual([{ id: famH }]);
    await sql`delete from auth.users where id = ${owner}`;
    expect(await sql`select 1 from households where id = ${famH}`).toEqual([]);
  });

  it("a join racing with the last member leaving never strands the joiner", async () => {
    const owner = await createUser(sql), joiner = await createUser(sql);
    const { create_invite: code } = first(await asUser(sql, owner, (tx) => tx`select create_invite()`));
    const held = await holdLeave(owner);
    let outcome: string;
    try {
      // C joins through the invite while A holds the household lock.
      const c = accept(joiner, code).then((r) => r.status, (e: Error) => e.message);
      await waitBlocked("accept_invite");
      held.release();
      await held.done;
      outcome = await c;
    } finally {
      held.release();
    }
    expect(["joined", "invite_not_found"]).toContain(outcome);
    expect(await sql`select 1 from household_members where user_id = ${joiner}`).toHaveLength(1);
    expect(await sql`select 1 from household_members where user_id = ${owner}`).toHaveLength(1);
    expect(await emptyHouseholds()).toEqual([]);
  });

  it("a user deletion racing with a leave never leaves an empty household", async () => {
    const owner = await createUser(sql), joiner = await createUser(sql);
    const { create_invite: code } = first(await asUser(sql, owner, (tx) => tx`select create_invite()`));
    const famH = await joined(joiner, code);
    const held = await holdLeave(owner);
    try {
      const d = sql`delete from auth.users where id = ${joiner}`.then(() => "deleted");
      await waitBlocked("delete from auth.users");
      held.release();
      await held.done;
      await d;
    } finally {
      held.release();
    }
    expect(await sql`select 1 from households where id = ${famH}`).toEqual([]);
    expect(await emptyHouseholds()).toEqual([]);
  });

  it("requires a full account to create or accept invites", async () => {
    const owner = await createUser(sql), anon = await createUser(sql, { isAnonymous: true });
    const code = await invite(owner);
    await expect(asUser(sql, anon, (tx) => tx`select create_invite()`, { isAnonymous: true })).rejects.toThrow(
      "account_required",
    );
    await expect(asUser(sql, anon, (tx) => tx`select accept_invite(${code})`, { isAnonymous: true })).rejects.toThrow(
      "account_required",
    );
    expect(await sql`select count(*)::int as n from household_members where household_id = (
      select household_id from household_members where user_id = ${owner})`).toEqual([{ n: 1 }]);
  });

  it("records failed invite attempts and blocks after 10 in an hour, even for a valid code", async () => {
    const owner = await createUser(sql), u = await createUser(sql);
    const code = await invite(owner);
    const expired = await invite(owner);
    await sql`update household_invites set expires_at = now() - interval '1 second' where code = ${expired}`;
    for (let i = 0; i < 9; i++) expect(await accept(u, `ZZZZZZZ${i}`)).toEqual({ status: "invite_not_found" });
    expect(await accept(u, expired)).toEqual({ status: "invite_expired" });
    expect(await sql`select count(*)::int as n from invite_attempts where user_id = ${u}`).toEqual([{ n: 10 }]);
    await expect(accept(u, code)).rejects.toThrow("too_many_attempts");
    expect(await sql`select 1 from household_members m join household_invites i using (household_id)
      where m.user_id = ${u} and i.code = ${code}`).toEqual([]);
  });

  it("does not count failed attempts older than an hour", async () => {
    const owner = await createUser(sql), u = await createUser(sql);
    const code = await invite(owner);
    await sql`insert into invite_attempts (user_id, at)
      select ${u}, now() - interval '61 minutes' from generate_series(1, 10)`;
    await sql`insert into invite_attempts (user_id) select ${u} from generate_series(1, 9)`;
    expect((await accept(u, code)).status).toBe("joined");
  });

  it("does not count successful accepts as failed attempts", async () => {
    const owner = await createUser(sql), u = await createUser(sql);
    const code = await invite(owner);
    await joined(u, code);
    expect(await sql`select count(*)::int as n from invite_attempts where user_id = ${u}`).toEqual([{ n: 0 }]);
  });

  it("revoke_invites deletes the household's invites so their codes stop working", async () => {
    const owner = await createUser(sql), other = await createUser(sql), u = await createUser(sql);
    const [c1, c2] = [await invite(owner), await invite(owner)];
    const keep = await invite(other);
    expect(first(await asUser(sql, owner, (tx) => tx`select revoke_invites() as n`)).n).toBe(2);
    expect(await accept(u, c1)).toEqual({ status: "invite_not_found" });
    expect(await accept(u, c2)).toEqual({ status: "invite_not_found" });
    expect(await sql`select 1 from household_invites where code = ${keep}`).toHaveLength(1);
    expect(first(await asUser(sql, owner, (tx) => tx`select revoke_invites() as n`)).n).toBe(0);
  });

  it("locks down revoke_invites and invite_attempts", async () => {
    const u = await createUser(sql);
    await expect(asUser(sql, null, (tx) => tx`select revoke_invites()`)).rejects.toThrow(/permission denied/);
    await expect(asUser(sql, u, (tx) => tx`select * from invite_attempts`)).rejects.toThrow(/permission denied/);
    await expect(asUser(sql, u, (tx) => tx`delete from invite_attempts`)).rejects.toThrow(/permission denied/);
    const [f] = await sql<{ definer: boolean; config: string[]; pub: boolean; anon: boolean; auth: boolean }[]>`
      select prosecdef as definer, proconfig as config,
        has_function_privilege('public', p.oid, 'execute') as pub,
        has_function_privilege('anon', p.oid, 'execute') as anon,
        has_function_privilege('authenticated', p.oid, 'execute') as auth
      from pg_proc p where oid = 'public.revoke_invites()'::regprocedure`;
    expect(f).toEqual({ definer: true, config: ['search_path=""'], pub: false, anon: false, auth: true });
    const [t] = await sql<{ rls: boolean; anon: boolean; auth: boolean }[]>`
      select relrowsecurity as rls,
        has_table_privilege('anon', c.oid, 'select,insert,update,delete,truncate,references,trigger') as anon,
        has_table_privilege('authenticated', c.oid, 'select,insert,update,delete,truncate,references,trigger') as auth
      from pg_class c where oid = 'public.invite_attempts'::regclass`;
    expect(t).toEqual({ rls: true, anon: false, auth: false });
  });

  it("keeps a deleted creator's invites with created_by set to null", async () => {
    const owner = await createUser(sql), joiner = await createUser(sql);
    await joined(joiner, await invite(owner));
    const code = await invite(joiner);
    await sql`delete from auth.users where id = ${joiner}`;
    expect(await sql`select created_by from household_invites where code = ${code}`).toEqual([{ created_by: null }]);
    await expect(sql`update household_invites set created_by = gen_random_uuid() where code = ${code}`).rejects.toThrow(
      /household_invites_created_by_fkey/,
    );
  });
});

/** Runs leave_household as `user` in a transaction that stays open until `release()`. */
async function holdLeave(user: string) {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  let signal!: () => void;
  let fail!: (e: unknown) => void;
  const ready = new Promise<void>((res, rej) => ((signal = res), (fail = rej)));
  const done = sql.begin(async (tx) => {
    await tx`select set_config('request.jwt.claims', ${JSON.stringify({ sub: user, role: "authenticated" })}, true)`;
    await tx.unsafe("set local role authenticated");
    await tx`select leave_household()`;
    signal();
    await gate;
  });
  done.catch(fail);
  await ready;
  return { release, done };
}

async function waitBlocked(fragment: string) {
  for (let i = 0; i < 150; i++) {
    const [w] = await sql`select count(*)::int as n from pg_stat_activity
      where wait_event_type = 'Lock' and query like ${"%" + fragment + "%"} and pid <> pg_backend_pid()`;
    if (w!.n > 0) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error(`statement "${fragment}" never blocked on a lock`);
}

const emptyHouseholds = () =>
  sql`select 1 from households h where not exists (select 1 from household_members m where m.household_id = h.id)`;
