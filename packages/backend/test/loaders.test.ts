import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadCatalog } from "../src/catalog";
import { loadPlanningContext } from "../src/household";
import { seedCatalog } from "./fixtures";
import { asUser, createUser, db } from "./pg";

const sql = db();
afterAll(() => sql.end());
beforeAll(() => seedCatalog(sql));

describe("loadCatalog", () => {
  it("maps catalog rows to the core Catalog", async () => {
    const uid = await createUser(sql);
    const c = await asUser(sql, uid, (tx) => loadCatalog(tx));
    expect(c.products.get("t_bread")).toMatchObject({ unit: "g", components: ["t_wheat"] });
    expect(c.products.get("t_milk")!.packs).toEqual([{ size: 500, priceCzk: 16 }, { size: 1000, priceCzk: 25 }]);
    expect(typeof c.products.get("t_milk")!.macros.protein).toBe("number");
    expect(c.allergyGroups.find((g) => g.id === "t_nuts")!.productIds.sort()).toEqual(["t_hazelnut", "t_walnut"]);
    const a = c.recipes.find((r) => r.id === "t_recipe_a")!;
    expect(a).toMatchObject({ minutes: 20, servings: 4, kidFriendly: true, occasions: [] });
    expect(a.ingredients).toEqual([{ productId: "t_milk", quantity: 200 }, { productId: "t_rice", quantity: 300 }]);
    // Planning never needs steps; the app reads them from `recipes` directly.
    expect(a.steps).toEqual([]);
    expect(c.recipes.find((r) => r.id === "t_recipe_e")!.occasions).toEqual(["romantic_dinner"]);
    expect(a.mealTypes).toEqual(["breakfast", "snack"]);
    expect(c.recipes.find((r) => r.id === "t_recipe_b")!.mealTypes).toEqual(["lunch", "dinner"]);
  });

  it("skips retired recipes; new recipes default to not retired", async () => {
    const name = sql.json({ ru: "x", cs: "x", en: "x" });
    await sql`insert into recipes (id, name, steps, minutes, servings, meal_types, retired)
      values ('t_recipe_retired', ${name}, ${sql.json([{ ru: "a", cs: "a", en: "a" }])}, 10, 2, '{lunch}', true)
      on conflict do nothing`;
    await sql`insert into recipe_ingredients values ('t_recipe_retired', 't_rice', 100) on conflict do nothing`;
    expect((await sql`select retired from recipes where id = 't_recipe_a'`)[0]).toEqual({ retired: false });
    const uid = await createUser(sql);
    const c = await asUser(sql, uid, (tx) => loadCatalog(tx));
    expect(c.recipes.map((r) => r.id)).not.toContain("t_recipe_retired");
    expect(c.recipes.map((r) => r.id)).toContain("t_recipe_a");
  });
});

describe("loadPlanningContext", () => {
  it("loads profile, pantry and 21-day history for the caller", async () => {
    const uid = await createUser(sql);
    await asUser(sql, uid, async (tx) => {
      await tx`update household_profile set adults = 2, children = ${["3-7"]}, weekly_budget_czk = 900,
        cooks_per_week = 4, blocked_group_ids = ${["t_nuts"]}, macro_preference = 'low_fat', kid_mode = true`;
      await tx`insert into pantry_items (product_id, quantity) values ('t_rice', 500)`;
      for (const [on, recipe] of [["2026-11-10", "t_recipe_a"], ["2026-11-08", "t_recipe_b"]] as const) {
        const [p] = await tx<{ id: string }[]>`insert into plans (created_on, starts_on, weekly_budget_czk, total_czk, over_budget_czk)
          values (${on}, ${on}, 900, 0, 0) returning id`;
        await tx`insert into plan_slots (plan_id, position, day, meal, kind, recipe_id, ingredients)
          values (${p!.id}, 0, 0, 'dinner', 'cook', ${recipe}, '[]'::jsonb)`;
      }
      // A discarded regeneration on the same day (older created_at, inserted later) is not history.
      const [old] = await tx<{ id: string }[]>`insert into plans (created_on, starts_on, created_at, weekly_budget_czk, total_czk, over_budget_czk)
        values ('2026-11-10', '2026-11-10', now() - interval '1 hour', 900, 0, 0) returning id`;
      await tx`insert into plan_slots (plan_id, position, day, meal, kind, recipe_id, ingredients)
        values (${old!.id}, 0, 0, 'dinner', 'cook', 't_recipe_c', '[]'::jsonb),
          (${old!.id}, 1, 1, 'dinner', 'cook', 't_recipe_d', '[]'::jsonb)`;
    });
    const ctx = await asUser(sql, uid, (tx) => loadPlanningContext(tx, "2026-11-30"));
    expect(ctx.profile).toMatchObject({
      adults: 2, children: ["3-7"], weeklyBudgetCzk: 900, cooksPerWeek: 4,
      blockedGroupIds: ["t_nuts"], macroPreference: "low_fat", kidMode: true,
    });
    expect(ctx.pantry).toEqual([{ productId: "t_rice", quantity: 500 }]);
    expect(ctx.history).toEqual([{ recipeId: "t_recipe_a", cookedOn: "2026-11-10" }]);
    expect(ctx.householdId).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("maps meal_types to mealTypes in grid order, defaulting to dinner", async () => {
    const uid = await createUser(sql);
    expect((await asUser(sql, uid, (tx) => loadPlanningContext(tx, "2026-11-30"))).profile.mealTypes).toEqual(["dinner"]);
    await asUser(sql, uid, (tx) => tx`update household_profile set meal_types = '{dinner,snack,breakfast}'`);
    expect((await asUser(sql, uid, (tx) => loadPlanningContext(tx, "2026-11-30"))).profile.mealTypes).toEqual([
      "breakfast", "snack", "dinner",
    ]);
  });

  it("history counts cook and quick slots on starts_on + day, not leftovers, within 21 days", async () => {
    const uid = await createUser(sql);
    await asUser(sql, uid, async (tx) => {
      const [p] = await tx<{ id: string }[]>`insert into plans (created_on, starts_on, weekly_budget_czk, total_czk, over_budget_czk)
        values ('2026-11-09', '2026-11-10', 900, 0, 0) returning id`;
      await tx`insert into plan_slots (plan_id, position, day, meal, kind, cook_position, recipe_id, ingredients) values
        (${p!.id}, 7, 1, 'dinner', 'cook', null, 't_recipe_b', '[]'),
        (${p!.id}, 8, 2, 'breakfast', 'quick', null, 't_recipe_a', '[]'),
        (${p!.id}, 11, 2, 'dinner', 'leftover', 7, 't_recipe_b', '[]'),
        (${p!.id}, 4, 1, 'breakfast', 'quick', null, 't_recipe_c', '[]')`;
      // starts long ago: day 6 is 2026-11-04 + 6 = 2026-11-10 (in), day 0 is 2026-11-04 (out of the window)
      const [q] = await tx<{ id: string }[]>`insert into plans (created_on, starts_on, weekly_budget_czk, total_czk, over_budget_czk)
        values ('2026-11-03', '2026-11-04', 900, 0, 0) returning id`;
      await tx`insert into plan_slots (plan_id, position, day, meal, kind, recipe_id, ingredients) values
        (${q!.id}, 0, 0, 'breakfast', 'quick', 't_recipe_d', '[]')`;
    });
    const ctx = await asUser(sql, uid, (tx) => loadPlanningContext(tx, "2026-11-25"));
    // window: starts_on + day >= 2026-11-04
    expect(ctx.history).toEqual([
      { recipeId: "t_recipe_d", cookedOn: "2026-11-04" },
      { recipeId: "t_recipe_c", cookedOn: "2026-11-11" },
      { recipeId: "t_recipe_b", cookedOn: "2026-11-11" },
      { recipeId: "t_recipe_a", cookedOn: "2026-11-12" },
    ]);
    const later = await asUser(sql, uid, (tx) => loadPlanningContext(tx, "2026-11-26"));
    expect(later.history.map((h) => h.recipeId)).toEqual(["t_recipe_c", "t_recipe_b", "t_recipe_a"]);
  });

  it("throws no_household when the caller has none", async () => {
    const uid = await createUser(sql);
    await sql`delete from household_members where user_id = ${uid}`;
    await expect(asUser(sql, uid, (tx) => loadPlanningContext(tx, "2026-11-30"))).rejects.toThrow("no_household");
  });
});
