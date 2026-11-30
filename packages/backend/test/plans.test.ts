import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PlanResult, ShoppingItem } from "@meal-planner/core";
import { loadPlan, saveReplacement, savePlan } from "../src/plans";
import { seedCatalog } from "./fixtures";
import { asUser, createUser, db } from "./pg";

const sql = db();
afterAll(() => sql.end());
beforeAll(() => seedCatalog(sql));

const item = (productId: string, needed: number): ShoppingItem => ({
  productId, department: "dry", needed, packs: [], costCzk: 1, checked: false,
});
const result = (recipeId: string, items: ShoppingItem[]): PlanResult => ({
  slots: [{ recipeId, ingredients: [] }],
  shopping: { items, totalCzk: items.length, leftovers: [], warnings: [] },
  overBudgetCzk: 0,
  warnings: [],
});
const householdOf = async (uid: string) =>
  (await asUser(sql, uid, (tx) => tx<{ h: string }[]>`select my_household_id() as h`))[0]!.h;

describe("savePlan", () => {
  it("stores the plan under the given household", async () => {
    const uid = await createUser(sql);
    const h = await householdOf(uid);
    const id = await asUser(sql, uid, (tx) => savePlan(tx, h, "2026-11-30", 1000, result("t_recipe_a", [item("t_rice", 1)])));
    expect(await sql`select household_id from plans where id = ${id}`).toEqual([{ household_id: h }]);
  });

  it("fails instead of saving under another household (stale household after a switch)", async () => {
    const uid = await createUser(sql), other = await createUser(sql);
    const stale = await householdOf(other);
    await expect(
      asUser(sql, uid, (tx) => savePlan(tx, stale, "2026-11-30", 1000, result("t_recipe_a", [item("t_rice", 1)]))),
    ).rejects.toThrow(/row-level security/);
    expect(await sql`select 1 from plans where household_id = ${stale}`).toEqual([]);
  });
});

describe("saveReplacement", () => {
  it("keeps a tick only when the product's needed quantity did not grow", async () => {
    const uid = await createUser(sql);
    const h = await householdOf(uid);
    const before = [item("t_rice", 300), item("t_milk", 200), item("t_bread", 100), item("t_wheat", 40)];
    const planId = await asUser(sql, uid, (tx) => savePlan(tx, h, "2026-11-30", 1000, result("t_recipe_a", before)));
    await asUser(sql, uid, (tx) =>
      tx`update shopping_list_items set checked = true where plan_id = ${planId} and product_id <> 't_wheat'`);
    const after = [item("t_rice", 300), item("t_milk", 250), item("t_bread", 50), item("t_wheat", 40), item("t_walnut", 10)];
    await asUser(sql, uid, async (tx) => {
      const stored = (await loadPlan(tx, planId))!;
      await saveReplacement(tx, stored, 0, result("t_recipe_b", after));
    });
    const rows = await sql<{ product_id: string; checked: boolean }[]>`
      select product_id, checked from shopping_list_items where plan_id = ${planId} order by product_id`;
    expect(Object.fromEntries(rows.map((r) => [r.product_id, r.checked]))).toEqual({
      t_bread: true, // shrank
      t_milk: false, // grew: the earlier purchase may not cover it
      t_rice: true, // unchanged
      t_walnut: false, // new
      t_wheat: false, // was not ticked
    });
  });
});
