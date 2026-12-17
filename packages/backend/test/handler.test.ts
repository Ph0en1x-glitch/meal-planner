import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { buildShoppingList, type RecipeIngredient } from "@meal-planner/core";
import { loadCatalog } from "../src/catalog";
import { handleRequest, type HandlerDeps } from "../src/handler";
import { seedCatalog } from "./fixtures";
import { asUser, createUser, db } from "./pg";

const sql = db();
afterAll(() => sql.end());

// 2026-11-30 in Prague, so the week starts on 2026-12-01.
const deps: HandlerDeps = { sql, rng: () => 0, now: () => new Date("2026-11-30T10:00:00Z") };
const WEEK = ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06", "2026-12-07"];
const ALL_MEALS = ["breakfast", "lunch", "snack", "dinner"];
const b64url = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");
/** Unsigned token: the gateway verifies signatures, the handler only reads claims. */
const jwt = (claims: Record<string, unknown>) => `${b64url({ alg: "HS256", typ: "JWT" })}.${b64url(claims)}.sig`;
const tokenFor = (uid: string) => jwt({ sub: uid, role: "authenticated" });

function raw(auth: string | undefined, body: unknown, method = "POST"): Promise<Response> {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (auth !== undefined) headers.authorization = `Bearer ${auth === "valid" ? tokenFor(validUid) : auth}`;
  return handleRequest(new Request("http://localhost/plan", {
    method, headers, body: method === "POST" ? (typeof body === "string" ? body : JSON.stringify(body)) : undefined,
  }), deps);
}
const call = (body: unknown, uid: string) => raw(tokenFor(uid), body);
const read = (res: Response): Promise<any> => res.json();
const slotsOf = (plan: any): any[] => plan.days.flatMap((d: any) => d.slots);
const at = (plan: any, day: number, meal: string) => slotsOf(plan).find((s) => s.day === day && s.meal === meal);
const leftoversOf = (plan: any, cook: any) =>
  slotsOf(plan).filter((s) => s.kind === "leftover" && s.cookOf.day === cook.day && s.cookOf.meal === cook.meal);
const kinds = (plan: any) => slotsOf(plan).map((s) => s.kind);
const count = (plan: any, kind: string) => kinds(plan).filter((k) => k === kind).length;

interface StoredSlot {
  position: number; day: number; meal: string; kind: string; recipe_id: string; cook_position: number | null;
  servings: string | null; ingredients: RecipeIngredient[]; rejected_recipe_ids: string[];
}
const storedSlots = (uid: string, planId: string) => asUser(sql, uid, (tx) => tx<StoredSlot[]>`
  select position, day, meal, kind, recipe_id, cook_position, servings, ingredients, rejected_recipe_ids
  from plan_slots where plan_id = ${planId} order by position`);
const setProfile = (uid: string, mealTypes: string, cooks: number, adults = 1) =>
  asUser(sql, uid, (tx) =>
    tx`update household_profile set meal_types = ${mealTypes}::text[], cooks_per_week = ${cooks}, adults = ${adults}`);

let validUid: string;
beforeAll(async () => {
  await seedCatalog(sql);
  // Recipes with wheat (directly or via bread) that a favorite would otherwise pull into the plan.
  for (const [id, product] of [["t_recipe_bread", "t_bread"], ["t_recipe_wheat", "t_wheat"]] as const) {
    await sql`insert into recipes (id, name, steps, minutes, servings)
      values (${id}, ${sql.json({ ru: id, cs: id, en: id })}, ${sql.json([{ ru: "x", cs: "x", en: "x" }])}, 15, 4)
      on conflict do nothing`;
    await sql`insert into recipe_ingredients values (${id}, ${product}, 200) on conflict do nothing`;
  }
  // Enough lunch/dinner recipes for 7 distinct cooks a week.
  for (const n of [1, 2, 3, 4, 5, 6]) {
    const id = `t_main_${n}`;
    await sql`insert into recipes (id, name, steps, minutes, servings, meal_types)
      values (${id}, ${sql.json({ ru: id, cs: id, en: id })}, ${sql.json([{ ru: "x", cs: "x", en: "x" }])}, 40, 4, '{lunch,dinner}')
      on conflict do nothing`;
    await sql`insert into recipe_ingredients values (${id}, 't_rice', ${100 + n * 20}) on conflict do nothing`;
  }
  // Quick breakfasts, so a quick slot always has an alternative.
  for (const id of ["t_quick_oats", "t_quick_toast"]) {
    await sql`insert into recipes (id, name, steps, minutes, servings, meal_types)
      values (${id}, ${sql.json({ ru: id, cs: id, en: id })}, ${sql.json([{ ru: "x", cs: "x", en: "x" }])}, 10, 2, '{breakfast}')
      on conflict do nothing`;
    await sql`insert into recipe_ingredients values (${id}, 't_milk', 250) on conflict do nothing`;
  }
  validUid = await createUser(sql);
});

async function recipesContaining(productId: string): Promise<Set<string>> {
  const rows = await sql<{ recipe_id: string }[]>`
    select recipe_id from recipe_ingredients
    where product_id = ${productId}
       or product_id in (select product_id from product_components where component_id = ${productId})`;
  return new Set(rows.map((r) => r.recipe_id));
}

describe("handleRequest", () => {
  it("generates and stores a default (dinner only) week for the caller's household", async () => {
    const uid = await createUser(sql);
    const res = await call({ action: "generate" }, uid);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/json");
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
    const { plan } = await read(res);
    expect(plan.createdOn).toBe("2026-11-30");
    expect(plan.startsOn).toBe("2026-12-01");
    expect(plan.mealTypes).toEqual(["dinner"]);
    expect(plan.days.map((d: any) => [d.day, d.date])).toEqual(WEEK.map((date, day) => [day, date]));
    for (const d of plan.days) expect(d.slots.map((s: any) => [s.day, s.date, s.meal])).toEqual([[d.day, d.date, "dinner"]]);
    expect(typeof plan.overBudgetCzk).toBe("number");
    expect(typeof plan.shopping.totalCzk).toBe("number");
    expect(plan.shopping.items.length).toBeGreaterThan(0);
    for (const i of plan.shopping.items) {
      expect(typeof i.needed).toBe("number");
      expect(typeof i.costCzk).toBe("number");
      expect(i.checked).toBe(false);
    }
    expect(await asUser(sql, uid, (tx) => tx`select count(*)::int as n from shopping_list_items where plan_id = ${plan.id}`))
      .toEqual([{ n: plan.shopping.items.length }]);
    const [stored] = await asUser(sql, uid, (tx) => tx<{ starts_on: string; created_on: string; meal_types: string[]; min_cooks: number }[]>`
      select starts_on::text, created_on::text, meal_types, min_cooks from plans where id = ${plan.id}`);
    expect(stored).toEqual({ starts_on: "2026-12-01", created_on: "2026-11-30", meal_types: ["dinner"], min_cooks: 4 });
    // The default 4 cooks cover every dinner of the week.
    expect(plan.minCooks).toBe(4);
    expect(plan.warnings).not.toContain("not_enough_cooks");
    expect([count(plan, "cook"), count(plan, "leftover"), count(plan, "empty")]).toEqual([4, 3, 0]);
  });

  it("generate with all four meals returns 7 days in grid order", async () => {
    const uid = await createUser(sql);
    await setProfile(uid, "{dinner,snack,lunch,breakfast}", 7);
    const res = await call({ action: "generate" }, uid);
    expect(res.status).toBe(200);
    const { plan } = await read(res);
    expect(plan.mealTypes).toEqual(ALL_MEALS);
    expect(plan.days).toHaveLength(7);
    plan.days.forEach((d: any, day: number) => {
      expect(d.day).toBe(day);
      expect(d.date).toBe(WEEK[day]);
      expect(d.slots.map((s: any) => s.meal)).toEqual(ALL_MEALS);
      for (const s of d.slots) {
        expect(s.day).toBe(day);
        expect(s.date).toBe(WEEK[day]);
      }
    });
    for (const s of slotsOf(plan)) {
      if (s.meal === "breakfast" || s.meal === "snack") expect(s.kind).toBe("quick");
      else expect(["cook", "leftover"]).toContain(s.kind);
    }
    expect(count(plan, "cook")).toBe(7);
    expect(count(plan, "leftover")).toBe(7);
    expect(count(plan, "empty")).toBe(0);
    expect(plan.minCooks).toBeLessThanOrEqual(7);
    expect(plan.warnings).not.toContain("not_enough_cooks");
    expect(plan.warnings).not.toContain("not_enough_recipes");
    // Every non-empty slot is one stored row, at its grid position.
    const rows = await storedSlots(uid, plan.id);
    expect(rows).toHaveLength(28);
    for (const r of rows) {
      expect(r.position).toBe(r.day * 4 + ALL_MEALS.indexOf(r.meal));
      const s = at(plan, r.day, r.meal);
      expect([s.kind, s.recipeId]).toEqual([r.kind, r.recipe_id]);
    }
  });

  it("a cook's servings include its leftovers; leftovers store the cook's recipe and no ingredients", async () => {
    const uid = await createUser(sql);
    await setProfile(uid, "{lunch,dinner}", 5, 2);
    const { plan } = await read(await call({ action: "generate" }, uid));
    const cooks = slotsOf(plan).filter((s) => s.kind === "cook");
    expect(cooks.length).toBe(5);
    expect(cooks.some((c) => leftoversOf(plan, c).length > 0)).toBe(true);
    for (const c of cooks) {
      expect(c.cookOf).toBeNull();
      const lo = leftoversOf(plan, c);
      expect(c.servings).toBe(2 * (1 + lo.length));
      for (const l of lo) {
        expect(l.recipeId).toBe(c.recipeId);
        expect(l.servings).toBeNull();
      }
    }
    const rows = await storedSlots(uid, plan.id);
    const byPos = new Map(rows.map((r) => [r.position, r]));
    for (const r of rows) {
      if (r.kind === "leftover") {
        const cook = byPos.get(r.cook_position!)!;
        expect(cook.kind).toBe("cook");
        expect(r.recipe_id).toBe(cook.recipe_id);
        expect(r.ingredients).toEqual([]);
        expect(r.servings).toBeNull();
        expect(at(plan, r.day, r.meal).cookOf).toEqual({ day: cook.day, meal: cook.meal });
      } else {
        expect(Number(r.servings)).toBe(at(plan, r.day, r.meal).servings);
        expect(r.ingredients.length).toBeGreaterThan(0);
      }
    }
  });

  it("the shopping list sums the cooks plus the quick slots", async () => {
    const uid = await createUser(sql);
    await setProfile(uid, "{breakfast,lunch,snack,dinner}", 6, 2);
    const { plan } = await read(await call({ action: "generate" }, uid));
    expect(count(plan, "quick")).toBe(14);
    const rows = await storedSlots(uid, plan.id);
    const catalog = await asUser(sql, uid, (tx) => loadCatalog(tx));
    const counted = rows.filter((r) => r.kind === "cook" || r.kind === "quick");
    expect(counted.length).toBe(20);
    const expected = buildShoppingList(counted.flatMap((r) => r.ingredients), [], catalog.products);
    expect(plan.shopping.items.map((i: any) => ({ productId: i.productId, needed: i.needed, costCzk: i.costCzk })))
      .toEqual(expected.items.map((i) => ({ productId: i.productId, needed: i.needed, costCzk: i.costCzk })));
    expect(plan.shopping.totalCzk).toBe(expected.totalCzk);
    // Without the quick slots the list would be smaller: they are really counted.
    const cooksOnly = buildShoppingList(rows.filter((r) => r.kind === "cook").flatMap((r) => r.ingredients), [], catalog.products);
    expect(cooksOnly.totalCzk).toBeLessThan(expected.totalCzk);
  });

  it("a dinner-only profile with 3 cooks returns not_enough_cooks, minCooks 4 and one empty slot", async () => {
    const uid = await createUser(sql);
    await setProfile(uid, "{dinner}", 3);
    const { plan } = await read(await call({ action: "generate" }, uid));
    expect(plan.warnings).toContain("not_enough_cooks");
    expect(plan.minCooks).toBe(4);
    expect(count(plan, "cook")).toBe(3);
    expect(count(plan, "leftover")).toBe(3);
    const empty = slotsOf(plan).filter((s) => s.kind === "empty");
    expect(empty).toEqual([
      { day: 6, date: "2026-12-07", meal: "dinner", kind: "empty", recipeId: null, servings: null, cookOf: null, occasion: null },
    ]);
    expect(await storedSlots(uid, plan.id)).toHaveLength(6);
    const [p] = await asUser(sql, uid, (tx) => tx<{ warnings: string[] }[]>`select warnings from plans where id = ${plan.id}`);
    expect(p!.warnings).toContain("not_enough_cooks");
  });

  it("never plans a recipe with a blocked product", async () => {
    const wheaty = await recipesContaining("t_wheat");
    expect(wheaty).toContain("t_recipe_bread");
    const favorites = ["t_recipe_bread", "t_recipe_wheat"];

    // Control: without the block the favorites are planned.
    const control = await createUser(sql);
    await asUser(sql, control, (tx) => tx`update household_profile set favorite_recipe_ids = ${favorites}`);
    const c = await read(await call({ action: "generate" }, control));
    expect(slotsOf(c.plan).some((s) => wheaty.has(s.recipeId))).toBe(true);

    const uid = await createUser(sql);
    await asUser(sql, uid, (tx) =>
      tx`update household_profile set blocked_product_ids = '{t_wheat}', favorite_recipe_ids = ${favorites}`);
    const res = await call({ action: "generate" }, uid);
    expect(res.status).toBe(200);
    const { plan } = await read(res);
    expect(count(plan, "cook")).toBeGreaterThan(0);
    for (const s of slotsOf(plan)) expect(wheaty.has(s.recipeId)).toBe(false);
    for (const i of plan.shopping.items) expect(["t_wheat", "t_bread"]).not.toContain(i.productId);
  });

  it("puts requested occasions in their slots", async () => {
    const uid = await createUser(sql);
    await setProfile(uid, "{breakfast,dinner}", 4);
    const res = await call({
      action: "generate",
      occasions: [{ day: 1, meal: "dinner", occasion: "romantic_dinner" }, { day: 2, meal: "breakfast", occasion: "breakfast_in_bed" }],
    }, uid);
    expect(res.status).toBe(200);
    const { plan } = await read(res);
    const dinner = at(plan, 1, "dinner"), breakfast = at(plan, 2, "breakfast");
    expect([dinner.kind, dinner.occasion]).toEqual(["cook", "romantic_dinner"]);
    expect([breakfast.kind, breakfast.occasion]).toEqual(["quick", "breakfast_in_bed"]);
    expect(at(plan, 0, "dinner").occasion).toBeNull();
    const [recipe] = await sql<{ occasions: string[] }[]>`select occasions from recipes where id = ${dinner.recipeId}`;
    expect(recipe!.occasions).toContain("romantic_dinner");
    const [row] = await asUser(sql, uid, (tx) => tx<{ occasion: string }[]>`
      select occasion from plan_slots where plan_id = ${plan.id} and day = 1 and meal = 'dinner'`);
    expect(row!.occasion).toBe("romantic_dinner");
  });

  it("replacing a cook updates its leftovers, remembers rejects and keeps ticks", async () => {
    const uid = await createUser(sql);
    const { plan } = await read(await call({ action: "generate" }, uid));
    const cook = at(plan, 0, "dinner");
    expect(cook.kind).toBe("cook");
    expect(leftoversOf(plan, cook)).toHaveLength(1);
    await asUser(sql, uid, (tx) => tx`update shopping_list_items set checked = true where plan_id = ${plan.id}`);
    const ticked = new Map(plan.shopping.items.map((i: any) => [i.productId, i.needed]));

    const res1 = await call({ action: "replace", planId: plan.id, day: 0, meal: "dinner" }, uid);
    expect(res1.status).toBe(200);
    const r1 = await read(res1);
    const r2 = await read(await call({ action: "replace", planId: plan.id, day: 0, meal: "dinner" }, uid));
    const ids = [cook.recipeId, at(r1.plan, 0, "dinner").recipeId, at(r2.plan, 0, "dinner").recipeId];
    expect(new Set(ids).size).toBe(3);
    expect(r2.plan.id).toBe(plan.id);
    expect(r2.plan.startsOn).toBe(plan.startsOn);
    const after = at(r2.plan, 0, "dinner");
    expect(after.servings).toBe(cook.servings);
    expect(leftoversOf(r2.plan, after).map((l: any) => [l.day, l.meal, l.recipeId])).toEqual([[1, "dinner", ids[2]]]);
    // The rest of the week is untouched.
    const others = (p: any) => slotsOf(p).filter((s) => s.day > 1);
    expect(others(r2.plan)).toEqual(others(plan));

    const rows = await storedSlots(uid, plan.id);
    const cookRow = rows.find((r) => r.day === 0 && r.meal === "dinner")!;
    expect(cookRow.recipe_id).toBe(ids[2]);
    expect(cookRow.rejected_recipe_ids).toEqual(ids.slice(0, 2));
    expect(rows.find((r) => r.day === 1 && r.meal === "dinner")!.recipe_id).toBe(ids[2]);

    // At each replace, a tick survives exactly when the product was ticked and its need did not grow.
    const survivors = (prev: Map<string, number>, items: any[]) => {
      for (const i of items) {
        const before = prev.get(i.productId);
        expect(i.checked).toBe(before !== undefined && i.needed <= before);
      }
      return new Map(items.filter((i) => i.checked).map((i) => [i.productId, i.needed as number]));
    };
    const afterR1 = survivors(ticked as Map<string, number>, r1.plan.shopping.items);
    survivors(afterR1, r2.plan.shopping.items);
    expect(r2.plan.shopping.items.some((i: any) => i.checked)).toBe(true);
    const [stored] = await asUser(sql, uid, (tx) =>
      tx<{ n: number; total: string }[]>`select count(*)::int as n, sum(cost_czk)::text as total
        from shopping_list_items where plan_id = ${plan.id}`);
    expect(stored!.n).toBe(r2.plan.shopping.items.length);
    expect(Number(stored!.total ?? 0)).toBeCloseTo(r2.plan.shopping.totalCzk, 2);
    const [p] = await asUser(sql, uid, (tx) => tx<{ total_czk: string }[]>`select total_czk from plans where id = ${plan.id}`);
    expect(Number(p!.total_czk)).toBe(r2.plan.shopping.totalCzk);
  });

  it("replaces a quick slot", async () => {
    const uid = await createUser(sql);
    await setProfile(uid, "{breakfast,dinner}", 4);
    const { plan } = await read(await call({ action: "generate" }, uid));
    const before = at(plan, 3, "breakfast");
    expect(before.kind).toBe("quick");
    const res = await call({ action: "replace", planId: plan.id, day: 3, meal: "breakfast" }, uid);
    expect(res.status).toBe(200);
    const after = at((await read(res)).plan, 3, "breakfast");
    expect(after.kind).toBe("quick");
    expect(after.recipeId).not.toBe(before.recipeId);
  });

  it.each([
    ["a leftover", 1, "dinner"],
    ["an empty slot", 6, "dinner"],
  ])("replacing %s answers 400 not_replaceable", async (_n, day, meal) => {
    const uid = await createUser(sql);
    await setProfile(uid, "{dinner}", 3);
    const { plan } = await read(await call({ action: "generate" }, uid));
    const res = await call({ action: "replace", planId: plan.id, day, meal }, uid);
    expect(res.status).toBe(400);
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
    expect(await read(res)).toEqual({ error: "not_replaceable" });
    expect((await storedSlots(uid, plan.id)).every((r) => r.rejected_recipe_ids.length === 0)).toBe(true);
  });

  describe("replace with recipeId (undo of a swipe)", () => {
    it("puts the recipe back: leftovers follow, servings stay, the list matches the slots", async () => {
      const uid = await createUser(sql);
      const { plan } = await read(await call({ action: "generate" }, uid));
      const cook = at(plan, 0, "dinner");
      const original = await storedSlots(uid, plan.id);
      const swiped = (await read(await call({ action: "replace", planId: plan.id, day: 0, meal: "dinner" }, uid))).plan;
      expect(at(swiped, 0, "dinner").recipeId).not.toBe(cook.recipeId);
      const res = await call({ action: "replace", planId: plan.id, day: 0, meal: "dinner", recipeId: cook.recipeId }, uid);
      expect(res.status).toBe(200);
      const back = (await read(res)).plan;
      expect(at(back, 0, "dinner")).toEqual(cook);
      expect(leftoversOf(back, at(back, 0, "dinner")).map((l: any) => l.recipeId)).toEqual([cook.recipeId]);
      expect(slotsOf(back)).toEqual(slotsOf(plan));
      expect(back.shopping.items.map((i: any) => [i.productId, i.needed, i.costCzk]))
        .toEqual(plan.shopping.items.map((i: any) => [i.productId, i.needed, i.costCzk]));
      expect(back.shopping.totalCzk).toBe(plan.shopping.totalCzk);
      const rows = await storedSlots(uid, plan.id);
      const row = rows.find((r) => r.day === 0 && r.meal === "dinner")!;
      expect(row.recipe_id).toBe(cook.recipeId);
      // The undone replacement joins the slot's rejects, so a new swipe offers something else.
      expect(row.rejected_recipe_ids).toEqual([cook.recipeId, at(swiped, 0, "dinner").recipeId]);
      expect(rows.map((r) => [r.position, r.recipe_id, r.servings, r.ingredients]))
        .toEqual(original.map((r) => [r.position, r.recipe_id, r.servings, r.ingredients]));
    });

    it("the current recipe returns the plan unchanged", async () => {
      const uid = await createUser(sql);
      const { plan } = await read(await call({ action: "generate" }, uid));
      const cook = at(plan, 0, "dinner");
      const res = await call({ action: "replace", planId: plan.id, day: 0, meal: "dinner", recipeId: cook.recipeId }, uid);
      expect((await read(res)).plan).toEqual(plan);
      expect((await storedSlots(uid, plan.id)).every((r) => r.rejected_recipe_ids.length === 0)).toBe(true);
    });

    it("answers 400 not_eligible for a recipe of another meal, an unknown or a blocked one, and writes nothing", async () => {
      const uid = await createUser(sql);
      await setProfile(uid, "{breakfast,dinner}", 4);
      const { plan } = await read(await call({ action: "generate" }, uid));
      const tryIt = async (day: number, meal: string, recipeId: string) => {
        const res = await call({ action: "replace", planId: plan.id, day, meal, recipeId }, uid);
        expect(res.status, `${meal} ${recipeId}`).toBe(400);
        expect(await read(res)).toEqual({ error: "not_eligible" });
      };
      await tryIt(0, "dinner", "t_recipe_a"); // breakfast/snack only
      await tryIt(0, "dinner", "t_no_such_recipe");
      await tryIt(0, "breakfast", "t_main_1"); // lunch/dinner, 40 minutes
      await asUser(sql, uid, (tx) => tx`update household_profile set blocked_product_ids = '{t_milk}'`);
      await tryIt(0, "dinner", "t_recipe_b"); // has milk
      expect(await read(await call({ action: "get", planId: plan.id }, uid))).toEqual({ plan });
    });

    it("still answers not_replaceable for a leftover and bad_request for a malformed id", async () => {
      const uid = await createUser(sql);
      const { plan } = await read(await call({ action: "generate" }, uid));
      const res = await call({ action: "replace", planId: plan.id, day: 1, meal: "dinner", recipeId: "t_recipe_b" }, uid);
      expect(await read(res)).toEqual({ error: "not_replaceable" });
      for (const recipeId of ["", 5, null, "x".repeat(201)]) {
        const bad = await call({ action: "replace", planId: plan.id, day: 0, meal: "dinner", recipeId }, uid);
        expect(await read(bad)).toEqual({ error: "bad_request", message: "recipeId must be a recipe id" });
      }
    });
  });

  it("rejects replacing a meal the plan does not have", async () => {
    const uid = await createUser(sql);
    const { plan } = await read(await call({ action: "generate" }, uid));
    const res = await call({ action: "replace", planId: plan.id, day: 0, meal: "lunch" }, uid);
    expect(res.status).toBe(400);
    expect(await read(res)).toEqual({ error: "bad_request", message: "meal is not in the plan" });
  });

  it("returns the unchanged plan with not_enough_recipes when no alternative is left", async () => {
    const uid = await createUser(sql);
    // t_recipe_e is the only romantic_dinner recipe, so its slot has no alternative of its occasion.
    const { plan } = await read(await call({ action: "generate", occasions: [{ day: 2, meal: "dinner", occasion: "romantic_dinner" }] }, uid));
    const slot = at(plan, 2, "dinner");
    expect([slot.kind, slot.recipeId]).toEqual(["cook", "t_recipe_e"]);
    const res = await call({ action: "replace", planId: plan.id, day: 2, meal: "dinner" }, uid);
    expect(res.status).toBe(200);
    const r = await read(res);
    expect(r.plan.warnings).toContain("not_enough_recipes");
    const [p] = await asUser(sql, uid, (tx) => tx<{ warnings: string[] }[]>`select warnings from plans where id = ${plan.id}`);
    expect(p!.warnings).toContain("not_enough_recipes");
  });

  it("replaces a cook of a plan stored before 0007 (no servings, legacy positions)", async () => {
    const uid = await createUser(sql);
    const h = (await asUser(sql, uid, (tx) => tx<{ h: string }[]>`select my_household_id() as h`))[0]!.h;
    const [p] = await sql<{ id: string }[]>`
      insert into plans (household_id, created_on, starts_on, weekly_budget_czk, total_czk, over_budget_czk)
      values (${h}, '2026-11-20', '2026-11-20', 1500, 0, 0) returning id`;
    const rice = sql.json([{ productId: "t_rice", quantity: 75 }]);
    await sql`insert into plan_slots (plan_id, position, day, meal, kind, recipe_id, ingredients) values
      (${p!.id}, 0, 0, 'dinner', 'cook', 't_recipe_b', ${rice}), (${p!.id}, 1, 1, 'dinner', 'cook', 't_recipe_c', ${rice}),
      (${p!.id}, 7, 0, 'lunch', 'cook', 't_recipe_d', ${rice})`;
    const res = await call({ action: "replace", planId: p!.id, day: 0, meal: "dinner" }, uid);
    expect(res.status).toBe(200);
    const { plan } = await read(res);
    expect(plan.mealTypes).toEqual(["lunch", "dinner"]);
    expect(plan.days[0].slots.map((s: any) => [s.meal, s.kind])).toEqual([["lunch", "cook"], ["dinner", "cook"]]);
    expect(at(plan, 2, "dinner").kind).toBe("empty");
    expect(at(plan, 0, "dinner").recipeId).not.toBe("t_recipe_b");
    expect(at(plan, 1, "dinner").recipeId).toBe("t_recipe_c");
    expect(plan.shopping.items.length).toBeGreaterThan(0);
  });

  it("answers 409 plan_outdated when the plan uses a recipe that was retired, and writes nothing", async () => {
    const uid = await createUser(sql);
    const { plan } = await read(await call({ action: "generate" }, uid));
    const retired = `t_retired_${crypto.randomUUID().slice(0, 8)}`;
    await sql`insert into recipes (id, name, steps, minutes, servings, meal_types, retired)
      values (${retired}, ${sql.json({ ru: "r", cs: "r", en: "r" })}, '[]', 30, 4, '{dinner}', true)`;
    // Another cook of the plan now points at the retired recipe (as after a catalog import dropped it).
    const other = slotsOf(plan).filter((s) => s.kind === "cook")[1];
    await sql`update plan_slots set recipe_id = ${retired} where plan_id = ${plan.id} and day = ${other.day} and meal = ${other.meal}`;
    const snapshot = async () => ({
      slots: await storedSlots(uid, plan.id),
      items: await asUser(sql, uid, (tx) => tx`select id, product_id, needed, checked from shopping_list_items
        where plan_id = ${plan.id} order by product_id`),
      plan: await asUser(sql, uid, (tx) => tx`select total_czk, warnings from plans where id = ${plan.id}`),
    });
    const before = await snapshot();
    const res = await call({ action: "replace", planId: plan.id, day: 0, meal: "dinner" }, uid);
    expect(res.status).toBe(409);
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
    expect(res.headers.get("content-type")).toBe("application/json");
    expect(await read(res)).toEqual({ error: "plan_outdated" });
    expect(await snapshot()).toEqual(before);
  });

  it("returns 404 for another household's plan", async () => {
    const uid = await createUser(sql), stranger = await createUser(sql);
    const { plan } = await read(await call({ action: "generate" }, uid));
    const res = await call({ action: "replace", planId: plan.id, day: 0, meal: "dinner" }, stranger);
    expect(res.status).toBe(404);
    expect(await read(res)).toEqual({ error: "plan_not_found" });
  });

  it.each([
    ["an occasion on a meal that is not selected", { day: 0, meal: "lunch", occasion: "guests" }, "occasions[0].meal is not a selected meal"],
    ["an occasion on a snack", { day: 0, meal: "snack", occasion: "guests" }, "occasions[0] is not allowed on a snack"],
    ["breakfast_in_bed on dinner", { day: 0, meal: "dinner", occasion: "breakfast_in_bed" }, "occasions[0].occasion is not allowed on this meal"],
    ["a dinner occasion on breakfast", { day: 0, meal: "breakfast", occasion: "romantic_dinner" }, "occasions[0].occasion is not allowed on this meal"],
  ])("rejects %s with 400", async (_n, occasion, message) => {
    const uid = await createUser(sql);
    await setProfile(uid, "{breakfast,snack,dinner}", 3);
    const res = await call({ action: "generate", occasions: [occasion] }, uid);
    expect(res.status).toBe(400);
    expect(await read(res)).toEqual({ error: "bad_request", message });
    expect(await asUser(sql, uid, (tx) => tx`select 1 from plans`)).toEqual([]);
  });

  it("rejects duplicate occasion slots", async () => {
    const res = await raw("valid", { action: "generate", occasions: [
      { day: 0, meal: "dinner", occasion: "picnic" }, { day: 0, meal: "dinner", occasion: "guests" }] });
    expect(res.status).toBe(400);
    expect(await read(res)).toEqual({ error: "bad_request", message: "occasions[1] is a duplicate slot" });
  });

  it.each([
    ["no auth header", undefined, { action: "generate" }, 401],
    ["a token without sub", jwt({ role: "authenticated" }), { action: "generate" }, 401],
    ["a non-uuid sub", jwt({ sub: "nope" }), { action: "generate" }, 401],
    ["a garbled token", "a.!!!.c", { action: "generate" }, 401],
    ["bad json", "valid", "{", 400],
    ["a non-object body", "valid", [1], 400],
    ["unknown action", "valid", { action: "x" }, 400],
    ["get with a non-uuid planId", "valid", { action: "get", planId: "1" }, 400],
    ["non-array occasions", "valid", { action: "generate", occasions: {} }, 400],
    ["occasion day out of range", "valid", { action: "generate", occasions: [{ day: 7, meal: "dinner", occasion: "picnic" }] }, 400],
    ["non-integer occasion day", "valid", { action: "generate", occasions: [{ day: 0.5, meal: "dinner", occasion: "picnic" }] }, 400],
    ["unknown occasion meal", "valid", { action: "generate", occasions: [{ day: 0, meal: "brunch", occasion: "picnic" }] }, 400],
    ["unknown occasion", "valid", { action: "generate", occasions: [{ day: 0, meal: "dinner", occasion: "brunch" }] }, 400],
    ["non-uuid planId", "valid", { action: "replace", planId: "1", day: 0, meal: "dinner" }, 400],
    ["non-integer day", "valid", { action: "replace", planId: crypto.randomUUID(), day: 0.5, meal: "dinner" }, 400],
    ["day out of range", "valid", { action: "replace", planId: crypto.randomUUID(), day: 7, meal: "dinner" }, 400],
    ["negative day", "valid", { action: "replace", planId: crypto.randomUUID(), day: -1, meal: "dinner" }, 400],
    ["unknown meal", "valid", { action: "replace", planId: crypto.randomUUID(), day: 0, meal: "brunch" }, 400],
    ["missing meal", "valid", { action: "replace", planId: crypto.randomUUID(), day: 0 }, 400],
  ])("rejects %s", async (_n, auth, body, status) => {
    const res = await raw(auth, body);
    expect(res.status).toBe(status);
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
    expect((await read(res)).error).toBe(status === 401 ? "unauthorized" : "bad_request");
  });

  it("names the field in validation messages", async () => {
    const cases: [unknown, string][] = [
      [{ action: "replace", planId: crypto.randomUUID(), day: 9, meal: "dinner" }, "day must be an integer 0..6"],
      [{ action: "replace", planId: crypto.randomUUID(), day: 0, meal: "brunch" }, "meal must be breakfast, lunch, snack or dinner"],
      [{ action: "generate", occasions: [{ day: 9, meal: "dinner", occasion: "picnic" }] }, "occasions[0].day must be an integer 0..6"],
      [{ action: "generate", occasions: [{ day: 0, meal: "brunch", occasion: "picnic" }] }, "occasions[0].meal must be breakfast, lunch, snack or dinner"],
    ];
    for (const [body, message] of cases) expect(await read(await raw("valid", body))).toEqual({ error: "bad_request", message });
  });

  it("rejects non-POST methods", async () => {
    const res = await raw("valid", undefined, "GET");
    expect(res.status).toBe(405);
    expect(await read(res)).toEqual({ error: "method_not_allowed" });
  });

  it("answers CORS preflight", async () => {
    const res = await raw(undefined, undefined, "OPTIONS");
    expect(res.status).toBe(204);
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
    expect(res.headers.get("access-control-allow-headers")).toBe("authorization, x-client-info, apikey, content-type");
    expect(res.headers.get("access-control-allow-methods")).toBe("POST, OPTIONS");
    expect(res.headers.get("content-type")).toBeNull();
  });

  it("serializes concurrent replaces so the stored list matches the final slots", async () => {
    const uid = await createUser(sql);
    const { plan } = await read(await call({ action: "generate" }, uid));
    const [c0, c1] = slotsOf(plan).filter((s) => s.kind === "cook");
    // Give the first cook a product no other slot has, so a list built from the stale slot is detectable.
    await asUser(sql, uid, (tx) => tx`update plan_slots set ingredients = ${tx.json([{ productId: "t_walnut", quantity: 100 }])}
      where plan_id = ${plan.id} and day = ${c0.day} and meal = ${c0.meal}`);
    // Hold the plan row so both replaces start against the original plan, then let them race.
    let release!: () => void, locked!: () => void;
    const gate = new Promise<void>((r) => (release = r)), held = new Promise<void>((r) => (locked = r));
    const holder = sql.begin(async (tx) => {
      await tx`select 1 from plans where id = ${plan.id} for update`;
      locked();
      await gate;
    });
    await held;
    const racing = Promise.all([
      call({ action: "replace", planId: plan.id, day: c0.day, meal: c0.meal }, uid),
      call({ action: "replace", planId: plan.id, day: c1.day, meal: c1.meal }, uid),
    ]);
    for (let waited = 0; ; waited += 10) {
      const [w] = await sql<{ n: number }[]>`select count(*)::int as n from pg_stat_activity
        where wait_event_type = 'Lock' and query ilike '%plans%' and pid <> pg_backend_pid()`;
      if (w!.n >= 2) break;
      if (waited > 5000) throw new Error("replaces never queued on the plan lock");
      await new Promise((r) => setTimeout(r, 10));
    }
    release();
    await holder;
    const [a, b] = await racing;
    expect([a.status, b.status]).toEqual([200, 200]);
    const { slots, items, total } = await asUser(sql, uid, async (tx) => ({
      slots: await tx<{ day: number; meal: string; kind: string; recipe_id: string; ingredients: RecipeIngredient[] }[]>`
        select day, meal, kind, recipe_id, ingredients from plan_slots where plan_id = ${plan.id} order by position`,
      items: await tx<{ product_id: string; needed: string; cost_czk: string }[]>`
        select product_id, needed, cost_czk from shopping_list_items where plan_id = ${plan.id}
        order by department collate "C", product_id collate "C"`,
      total: (await tx<{ total_czk: string }[]>`select total_czk from plans where id = ${plan.id}`)[0]!.total_czk,
    }));
    const find = (s: any) => slots.find((r) => r.day === s.day && r.meal === s.meal)!;
    expect(find(c0).recipe_id).not.toBe(c0.recipeId);
    expect(find(c1).recipe_id).not.toBe(c1.recipeId);
    const catalog = await asUser(sql, uid, (tx) => loadCatalog(tx));
    const expected = buildShoppingList(slots.flatMap((s) => s.ingredients), [], catalog.products);
    expect(items.map((i) => ({ productId: i.product_id, needed: Number(i.needed), costCzk: Number(i.cost_czk) })))
      .toEqual(expected.items.map((i) => ({ productId: i.productId, needed: i.needed, costCzk: i.costCzk })));
    expect(Number(total)).toBe(expected.totalCzk);
  });

  describe("get", () => {
    const callAt = (body: unknown, uid: string, iso: string) => handleRequest(new Request("http://localhost/plan", {
      method: "POST", headers: { authorization: `Bearer ${tokenFor(uid)}`, "content-type": "application/json" },
      body: JSON.stringify(body),
    }), { ...deps, now: () => new Date(iso) });
    const generateAt = async (uid: string, iso: string) => (await read(await callAt({ action: "generate" }, uid, iso))).plan;

    it("returns the same PlanDto as generate and replace", async () => {
      const uid = await createUser(sql);
      await setProfile(uid, "{breakfast,lunch,dinner}", 5);
      const generated = await generateAt(uid, "2026-11-30T10:00:00Z");
      const got = await callAt({ action: "get" }, uid, "2026-12-02T10:00:00Z");
      expect(got.status).toBe(200);
      expect(got.headers.get("access-control-allow-origin")).toBe("*");
      expect((await read(got)).plan).toEqual(generated);
      const cook = slotsOf(generated).find((s) => s.kind === "cook");
      const replaced = (await read(await call({ action: "replace", planId: generated.id, day: cook.day, meal: cook.meal }, uid))).plan;
      expect((await read(await callAt({ action: "get", planId: generated.id }, uid, "2026-12-02T10:00:00Z"))).plan).toEqual(replaced);
    });

    it("with no args returns the latest created plan covering today in Prague", async () => {
      const uid = await createUser(sql);
      const a = await generateAt(uid, "2026-11-29T10:00:00Z"); // 2026-11-30 .. 2026-12-06
      const b = await generateAt(uid, "2026-11-23T10:00:00Z"); // 2026-11-24 .. 2026-11-30, created later
      // 23:30 UTC on Nov 30 is already Dec 1 in Prague: only a covers it.
      expect((await read(await callAt({ action: "get" }, uid, "2026-11-30T23:30:00Z"))).plan.id).toBe(a.id);
      // Nov 30 is covered by both: the latest created wins.
      expect((await read(await callAt({ action: "get" }, uid, "2026-11-30T10:00:00Z"))).plan.id).toBe(b.id);
      const c = await generateAt(uid, "2026-11-29T12:00:00Z"); // same week as a, regenerated
      expect((await read(await callAt({ action: "get" }, uid, "2026-12-03T10:00:00Z"))).plan.id).toBe(c.id);
    });

    it("with no args and no plan covering today returns the latest plan", async () => {
      const uid = await createUser(sql);
      await generateAt(uid, "2026-11-29T10:00:00Z");
      const latest = await generateAt(uid, "2026-11-10T10:00:00Z");
      expect((await read(await callAt({ action: "get" }, uid, "2027-01-15T10:00:00Z"))).plan.id).toBe(latest.id);
    });

    it("with a date returns the plan covering it, or 404 not_found", async () => {
      const uid = await createUser(sql);
      const a = await generateAt(uid, "2026-11-29T10:00:00Z"); // 2026-11-30 .. 2026-12-06
      const b = await generateAt(uid, "2026-12-06T10:00:00Z"); // 2026-12-07 .. 2026-12-13
      const now = "2026-12-01T10:00:00Z";
      for (const [date, id] of [["2026-11-30", a.id], ["2026-12-06", a.id], ["2026-12-07", b.id], ["2026-12-13", b.id]]) {
        expect((await read(await callAt({ action: "get", date }, uid, now))).plan.id, date).toBe(id);
      }
      for (const date of ["2026-11-29", "2026-12-14"]) {
        const res = await callAt({ action: "get", date }, uid, now);
        expect(res.status, date).toBe(404);
        expect(await read(res)).toEqual({ error: "not_found" });
      }
    });

    it("with a planId returns that plan; another household's or an unknown id is 404 not_found", async () => {
      const uid = await createUser(sql), stranger = await createUser(sql);
      const a = await generateAt(uid, "2026-11-29T10:00:00Z");
      await generateAt(uid, "2026-11-29T11:00:00Z");
      await generateAt(stranger, "2026-11-29T10:00:00Z");
      expect((await read(await call({ action: "get", planId: a.id }, uid))).plan.id).toBe(a.id);
      for (const planId of [a.id, crypto.randomUUID()]) {
        const res = await call({ action: "get", planId }, stranger);
        expect(res.status).toBe(404);
        expect(await read(res)).toEqual({ error: "not_found" });
      }
      // Without args the stranger sees only their own plan, never the other household's.
      expect((await read(await call({ action: "get" }, stranger))).plan.id).not.toBe(a.id);
    });

    it("answers 404 not_found when the household has no plan", async () => {
      const uid = await createUser(sql);
      for (const body of [{ action: "get" }, { action: "get", date: "2026-12-01" }]) {
        const res = await call(body, uid);
        expect(res.status).toBe(404);
        expect(await read(res)).toEqual({ error: "not_found" });
      }
    });

    it("answers 409 no_household for a caller without a household", async () => {
      const uid = await createUser(sql);
      await sql`delete from household_members where user_id = ${uid}`;
      for (const body of [{ action: "get" }, { action: "get", planId: crypto.randomUUID() }, { action: "get", date: "2026-12-01" }]) {
        const res = await call(body, uid);
        expect(res.status).toBe(409);
        expect(await read(res)).toEqual({ error: "no_household" });
      }
    });

    it("returns a legacy plan (before 0007) with startsOn = createdOn and legacy cooks without servings", async () => {
      const uid = await createUser(sql);
      const h = (await asUser(sql, uid, (tx) => tx<{ h: string }[]>`select my_household_id() as h`))[0]!.h;
      const [p] = await sql<{ id: string }[]>`
        insert into plans (household_id, created_on, starts_on, weekly_budget_czk, total_czk, over_budget_czk)
        values (${h}, '2026-11-20', '2026-11-20', 1500, 0, 0) returning id`;
      await sql`insert into plan_slots (plan_id, position, day, meal, kind, recipe_id, ingredients) values
        (${p!.id}, 0, 0, 'dinner', 'cook', 't_recipe_b', '[]'), (${p!.id}, 7, 0, 'lunch', 'cook', 't_recipe_d', '[]')`;
      const res = await call({ action: "get", date: "2026-11-23" }, uid);
      expect(res.status).toBe(200);
      const { plan } = await read(res);
      expect(plan).toMatchObject({ id: p!.id, createdOn: "2026-11-20", startsOn: "2026-11-20", minCooks: 0, mealTypes: ["lunch", "dinner"] });
      expect(plan.days[0].slots.map((s: any) => [s.meal, s.kind, s.servings])).toEqual([["lunch", "cook", null], ["dinner", "cook", null]]);
    });

    it.each([
      ["a non-uuid planId", { action: "get", planId: "<script>" }, "planId must be a UUID"],
      ["a non-string planId", { action: "get", planId: 5 }, "planId must be a UUID"],
      ["a malformed date", { action: "get", date: "<script>" }, "date must be YYYY-MM-DD"],
      ["an impossible date", { action: "get", date: "2026-02-30" }, "date must be YYYY-MM-DD"],
      ["a non-string date", { action: "get", date: 20261201 }, "date must be YYYY-MM-DD"],
      ["both planId and date", { action: "get", planId: crypto.randomUUID(), date: "2026-12-01" }, "give planId or date, not both"],
    ])("rejects %s with 400 without echoing input", async (_n, body, message) => {
      const res = await raw("valid", body);
      expect(res.status).toBe(400);
      expect(await read(res)).toEqual({ error: "bad_request", message });
    });
  });

  it("answers 409 no_household for a caller without a household", async () => {
    const uid = await createUser(sql);
    await sql`delete from household_members where user_id = ${uid}`;
    const res = await call({ action: "generate" }, uid);
    expect(res.status).toBe(409);
    expect(await read(res)).toEqual({ error: "no_household" });
  });

  it("does not echo client input in bad-request messages", async () => {
    const res = await raw("valid", { action: "generate", occasions: [
      { day: 0, meal: "dinner", occasion: "picnic" }, { day: 1, meal: "dinner", occasion: "<script>" }] });
    expect(res.status).toBe(400);
    const { message } = await read(res);
    expect(message).toBe("occasions[1].occasion is not a known occasion");
    const res2 = await raw("valid", { action: "replace", planId: crypto.randomUUID(), day: 0, meal: "<script>" });
    expect((await read(res2)).message).not.toContain("<script>");
  });

  it("hides internal errors behind 500 internal", async () => {
    const uid = await createUser(sql);
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      // An invalid clock makes the date formatting throw inside the transaction.
      const res = await handleRequest(new Request("http://localhost/plan", {
        method: "POST", headers: { authorization: `Bearer ${tokenFor(uid)}` }, body: JSON.stringify({ action: "generate" }),
      }), { ...deps, now: () => new Date(NaN) });
      expect(res.status).toBe(500);
      expect(await read(res)).toEqual({ error: "internal" });
      expect(spy).toHaveBeenCalledOnce();
    } finally {
      spy.mockRestore();
    }
  });
});
