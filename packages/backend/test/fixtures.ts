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
  const [acc] = await asUser(sql, joiner, (tx) => tx<{ accept_invite: string }[]>`select accept_invite(${inv!.create_invite})`);
  const householdId = acc!.accept_invite;

  const [plan] = await sql<{ id: string }[]>`
    insert into plans (household_id, created_on, weekly_budget_czk, total_czk, over_budget_czk)
    values (${householdId}, current_date, 1500, 100, 0) returning id`;
  const planId = plan!.id;
  await sql`insert into plan_slots (plan_id, position, recipe_id, ingredients)
    values (${planId}, 0, ${recipeId}, ${sql.json([{ productId: riceId, quantity: 300 }])})`;
  const [item] = await sql<{ id: string }[]>`
    insert into shopping_list_items (plan_id, household_id, product_id, department, needed, packs, cost_czk)
    values (${planId}, ${householdId}, ${riceId}, 'dry', 300, ${sql.json([{ size: 500, count: 1 }])}, 40) returning id`;
  return { owner, joiner, householdId, planId, itemId: item!.id, riceId, recipeId };
}
