import { afterAll, describe, expect, it } from "vitest";
import type { Sql } from "postgres";
import { asUser, createUser, db } from "./pg";

const sql = db();
afterAll(() => sql.end());

const loc = (s: string) => ({ ru: s, cs: s, en: s });

describe("catalog schema", () => {
  it("lets anon and authenticated read the catalog", async () => {
    const uid = await createUser(sql);
    await sql`insert into products values ('p1', ${sql.json(loc("Mléko"))}, 'ml', 'dairy', 3, 1.5, 4.8, 46)`;
    expect(await asUser(sql, null, (tx) => tx`select id from products`)).toHaveLength(1);
    expect(await asUser(sql, uid, (tx) => tx`select id from stores`)).toHaveLength(9);
  });

  it("forbids client writes to the catalog", async () => {
    const uid = await createUser(sql);
    await expect(
      asUser(sql, uid, (tx) => tx`insert into stores values ('x','X','store')`),
    ).rejects.toThrow(/permission denied/);
  });

  it.each<[string, (s: Sql) => PromiseLike<unknown>]>([
    ["missing locale key", (s) => s`insert into products values ('b1', ${s.json({ ru: "a", cs: "b" })}, 'g', 'd', 0,0,0,0)`],
    ["empty locale value", (s) => s`insert into products values ('b2', ${s.json({ ru: "", cs: "b", en: "c" })}, 'g', 'd', 0,0,0,0)`],
    ["unknown unit", (s) => s`insert into products values ('b3', ${s.json(loc("x"))}, 'kg', 'd', 0,0,0,0)`],
    ["non-positive pack", (s) => s`insert into product_packs values ('p1', 0, 10, 'estimate')`],
    ["unknown occasion", (s) => s`insert into recipes values ('r1', ${s.json(loc("x"))}, '[]', 10, 2, false, '{party}')`],
  ])("rejects bad catalog data: %s", async (_n, run) => {
    await expect(run(sql)).rejects.toThrow(/violates/);
  });
});
