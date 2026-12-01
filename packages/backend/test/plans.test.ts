import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ShoppingItem, WeekPlan, WeekSlot } from "@meal-planner/core";
import { loadPlan, readPlanDto, saveReplacement, savePlan } from "../src/plans";
import { seedCatalog } from "./fixtures";
import { asUser, createUser, db } from "./pg";

const sql = db();
afterAll(() => sql.end());
beforeAll(() => seedCatalog(sql));

const item = (productId: string, needed: number): ShoppingItem => ({
  productId, department: "dry", needed, packs: [], costCzk: 1, checked: false,
});
const rice = [{ productId: "t_rice", quantity: 300 }];
/** Dinner-only week: cook day 0 (leftover day 1), quick-free, empty days 2..6. */
const week = (recipeId: string, items: ShoppingItem[]): WeekPlan => ({
  slots: [
    { day: 0, meal: "dinner", position: 3, kind: "cook", leftovers: 1, recipeId, servings: 4, ingredients: rice },
    { day: 1, meal: "dinner", position: 7, kind: "leftover", cookPosition: 3, recipeId },
    ...[2, 3, 4, 5, 6].map((day): WeekSlot => ({ day, meal: "dinner", position: day * 4 + 3, kind: "empty" })),
  ],
  shopping: { items, totalCzk: items.length, leftovers: [], warnings: [] },
  overBudgetCzk: 0,
  warnings: ["not_enough_cooks"],
  minCooks: 4,
});
const meta = { createdOn: "2026-11-30", startsOn: "2026-12-01", mealTypes: ["dinner" as const], weeklyBudgetCzk: 1000 };
const householdOf = async (uid: string) =>
  (await asUser(sql, uid, (tx) => tx<{ h: string }[]>`select my_household_id() as h`))[0]!.h;

describe("savePlan", () => {
  it("stores the plan under the given household with one row per non-empty slot", async () => {
    const uid = await createUser(sql);
    const h = await householdOf(uid);
    const id = await asUser(sql, uid, (tx) => savePlan(tx, h, meta, week("t_recipe_b", [item("t_rice", 1)])));
    expect(await sql`select household_id, created_on::text, starts_on::text, meal_types, min_cooks, warnings
      from plans where id = ${id}`).toEqual([{
      household_id: h, created_on: "2026-11-30", starts_on: "2026-12-01", meal_types: ["dinner"], min_cooks: 4,
      warnings: ["not_enough_cooks"],
    }]);
    expect(await sql`select position, day, meal, kind, recipe_id, cook_position, servings::int, ingredients
      from plan_slots where plan_id = ${id} order by position`).toEqual([
      { position: 3, day: 0, meal: "dinner", kind: "cook", recipe_id: "t_recipe_b", cook_position: null, servings: 4, ingredients: rice },
      { position: 7, day: 1, meal: "dinner", kind: "leftover", recipe_id: "t_recipe_b", cook_position: 3, servings: null, ingredients: [] },
    ]);
  });

  it("fails instead of saving under another household (stale household after a switch)", async () => {
    const uid = await createUser(sql), other = await createUser(sql);
    const stale = await householdOf(other);
    await expect(
      asUser(sql, uid, (tx) => savePlan(tx, stale, meta, week("t_recipe_b", [item("t_rice", 1)]))),
    ).rejects.toThrow(/row-level security/);
    expect(await sql`select 1 from plans where household_id = ${stale}`).toEqual([]);
  });
});

describe("loadPlan and readPlanDto", () => {
  it("rebuild the week, including the empty slots", async () => {
    const uid = await createUser(sql);
    const h = await householdOf(uid);
    const saved = week("t_recipe_b", [item("t_rice", 1)]);
    const id = await asUser(sql, uid, (tx) => savePlan(tx, h, meta, saved));
    const stored = (await asUser(sql, uid, (tx) => loadPlan(tx, id)))!;
    // Empty slots get positions 1000 + grid position, which no stored row can have.
    expect(stored.plan.slots).toEqual(saved.slots.map((s) => (s.kind === "empty" ? { ...s, position: 1000 + s.position } : s)));
    expect(stored.plan.minCooks).toBe(4);
    expect(stored.plan.warnings).toEqual(["not_enough_cooks"]);
    const dto = await asUser(sql, uid, (tx) => readPlanDto(tx, id));
    expect(dto.days.map((d) => d.date)).toEqual(
      ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06", "2026-12-07"]);
    expect(dto.days[1]!.slots).toEqual([{
      day: 1, date: "2026-12-02", meal: "dinner", kind: "leftover", recipeId: "t_recipe_b", servings: null,
      cookOf: { day: 0, meal: "dinner" }, occasion: null,
    }]);
    expect(dto.days[2]!.slots[0]!.kind).toBe("empty");
  });
});

describe("loadPlan of a plan stored before 0007", () => {
  it("gives empty slots positions that cannot collide with legacy positions", async () => {
    const uid = await createUser(sql);
    const h = await householdOf(uid);
    const [p] = await sql<{ id: string }[]>`
      insert into plans (household_id, created_on, starts_on, weekly_budget_czk, total_czk, over_budget_czk)
      values (${h}, '2026-11-20', '2026-11-20', 1500, 0, 0) returning id`;
    // Legacy: dinners on positions 0..6 by day, a lunch on position 7 (day 0). Grid position 5 is day 1 lunch,
    // an empty slot here, while the stored day-5 dinner also has position 5.
    for (let pos = 0; pos <= 7; pos++) {
      await sql`insert into plan_slots (plan_id, position, day, meal, kind, recipe_id, ingredients)
        values (${p!.id}, ${pos}, ${pos % 7}, ${pos < 7 ? "dinner" : "lunch"}, 'cook', 't_recipe_b', '[]')`;
    }
    const stored = (await asUser(sql, uid, (tx) => loadPlan(tx, p!.id)))!;
    const positions = stored.plan.slots.map((s) => s.position);
    expect(new Set(positions).size).toBe(positions.length);
    expect(stored.plan.slots.find((s) => s.day === 1 && s.meal === "lunch")).toEqual(
      { day: 1, meal: "lunch", position: 1005, kind: "empty" });
    expect(stored.plan.slots.find((s) => s.day === 5 && s.meal === "dinner")!.position).toBe(5);
  });
});

describe("saveReplacement", () => {
  it("keeps a tick only when the product's needed quantity did not grow, and moves the leftovers", async () => {
    const uid = await createUser(sql);
    const h = await householdOf(uid);
    const before = [item("t_rice", 300), item("t_milk", 200), item("t_bread", 100), item("t_wheat", 40)];
    const planId = await asUser(sql, uid, (tx) => savePlan(tx, h, meta, week("t_recipe_b", before)));
    await asUser(sql, uid, (tx) =>
      tx`update shopping_list_items set checked = true where plan_id = ${planId} and product_id <> 't_wheat'`);
    const after = [item("t_rice", 300), item("t_milk", 250), item("t_bread", 50), item("t_wheat", 40), item("t_walnut", 10)];
    await asUser(sql, uid, async (tx) => {
      const stored = (await loadPlan(tx, planId))!;
      await saveReplacement(tx, stored, { day: 0, meal: "dinner" }, week("t_recipe_c", after));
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
    expect(await sql`select position, recipe_id, rejected_recipe_ids from plan_slots where plan_id = ${planId} order by position`)
      .toEqual([
        { position: 3, recipe_id: "t_recipe_c", rejected_recipe_ids: ["t_recipe_b"] },
        { position: 7, recipe_id: "t_recipe_c", rejected_recipe_ids: [] },
      ]);
  });
});
