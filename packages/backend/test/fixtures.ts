import { randomUUID } from "node:crypto";
import type { Sql } from "postgres";
import { asUser, createUser } from "./pg";

const name = (s: string) => ({ ru: s, cs: s, en: s });

/** Owner + joiner in one household, with one plan, one slot and one shopping item. Ids are unique per call. */
export async function familyWithPlan(sql: Sql) {
  const sfx = randomUUID().slice(0, 8);
  const riceId = `t_rice_${sfx}`;
  const recipeId = `t_pilaf_${sfx}`;
  await sql`insert into products (id, name, unit, department, protein, fat, carbs, kcal)
    values (${riceId}, ${sql.json(name("rice"))}, 'g', 'dry', 7, 1, 80, 350)`;
  await sql`insert into recipes (id, name, steps, minutes, servings)
    values (${recipeId}, ${sql.json(name("pilaf"))}, ${sql.json([name("cook")])}, 30, 4)`;

  const owner = await createUser(sql), joiner = await createUser(sql);
  const [inv] = await asUser(sql, owner, (tx) => tx<{ create_invite: string }[]>`select create_invite()`);
  const [acc] = await asUser(sql, joiner, (tx) =>
    tx<{ h: string }[]>`select accept_invite(${inv!.create_invite}) ->> 'household_id' as h`);
  const householdId = acc!.h;

  const [plan] = await sql<{ id: string }[]>`
    insert into plans (household_id, created_on, starts_on, weekly_budget_czk, total_czk, over_budget_czk)
    values (${householdId}, current_date, current_date, 1500, 100, 0) returning id`;
  const planId = plan!.id;
  await sql`insert into plan_slots (plan_id, position, day, meal, kind, recipe_id, ingredients)
    values (${planId}, 0, 0, 'dinner', 'cook', ${recipeId}, ${sql.json([{ productId: riceId, quantity: 300 }])})`;
  const [item] = await sql<{ id: string }[]>`
    insert into shopping_list_items (plan_id, household_id, product_id, department, needed, packs, cost_czk)
    values (${planId}, ${householdId}, ${riceId}, 'dry', 300, ${sql.json([{ size: 500, count: 1 }])}, 40) returning id`;
  return { owner, joiner, householdId, planId, itemId: item!.id, riceId, recipeId };
}

/** Idempotent shared catalog with fixed `t_` ids. Assert by id; other tests add rows too. */
export async function seedCatalog(sql: Sql) {
  const products: [string, string, string, number[]][] = [
    ["t_bread", "bread", "g", [9, 3, 49, 265]],
    ["t_wheat", "wheat", "g", [13, 2, 71, 340]],
    ["t_milk", "milk", "ml", [3.4, 1.5, 4.8, 46]],
    ["t_walnut", "walnut", "g", [15, 65, 14, 654]],
    ["t_hazelnut", "hazelnut", "g", [15, 61, 17, 628]],
    ["t_rice", "rice", "g", [7, 1, 80, 350]],
  ];
  for (const [id, n, unit, [p, f, c, k]] of products) {
    await sql`insert into products (id, name, unit, department, protein, fat, carbs, kcal)
      values (${id}, ${sql.json(name(n))}, ${unit}, 'dry', ${p!}, ${f!}, ${c!}, ${k!}) on conflict do nothing`;
  }
  await sql`insert into product_components values ('t_bread', 't_wheat') on conflict do nothing`;
  await sql`insert into product_packs (product_id, size, price_czk, source) values
    ('t_milk', 1000, 25, 'estimate'), ('t_milk', 500, 16, 'estimate'), ('t_milk', 250, 5, 'scraped'),
    ('t_rice', 1000, 40, 'estimate') on conflict do nothing`;
  await sql`insert into allergy_groups (id, name) values ('t_nuts', ${sql.json(name("nuts"))}) on conflict do nothing`;
  await sql`insert into allergy_group_products values ('t_nuts', 't_walnut'), ('t_nuts', 't_hazelnut') on conflict do nothing`;
  for (const [i, r] of ["a", "b", "c", "d", "e"].entries()) {
    const occasions = r === "e" ? ["romantic_dinner"] : [];
    const mealTypes = r === "a" ? ["breakfast", "snack"] : r === "e" ? [] : ["lunch", "dinner"];
    await sql`insert into recipes (id, name, steps, minutes, servings, kid_friendly, occasions, meal_types)
      values (${`t_recipe_${r}`}, ${sql.json(name(`recipe ${r}`))}, ${sql.json([name("cook")])}, ${20 + i}, 4,
        ${r !== "e"}, ${occasions}, ${mealTypes}) on conflict do nothing`;
    await sql`insert into recipe_ingredients values (${`t_recipe_${r}`}, 't_rice', 300), (${`t_recipe_${r}`}, 't_milk', 200)
      on conflict do nothing`;
  }
}
