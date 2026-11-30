import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { buildShoppingList } from "@meal-planner/core";
import { loadCatalog } from "../src/catalog";
import { handleRequest, type HandlerDeps } from "../src/handler";
import { seedCatalog } from "./fixtures";
import { asUser, createUser, db } from "./pg";

const sql = db();
afterAll(() => sql.end());

const deps: HandlerDeps = { sql, rng: () => 0, now: () => new Date("2026-11-30T10:00:00Z") };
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
  it("generates and stores a plan for the caller's household", async () => {
    const uid = await createUser(sql);
    const res = await call({ action: "generate" }, uid);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/json");
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
    const { plan } = await read(res);
    expect(plan.slots).toHaveLength(3);
    expect(plan.slots.map((s: any) => s.position)).toEqual([0, 1, 2]);
    expect(plan.createdOn).toBe("2026-11-30");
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
    expect(await asUser(sql, uid, (tx) => tx`select count(*)::int as n from plan_slots where plan_id = ${plan.id}`))
      .toEqual([{ n: 3 }]);
  });

  it("never plans a recipe with a blocked product", async () => {
    const wheaty = await recipesContaining("t_wheat");
    expect(wheaty).toContain("t_recipe_bread");
    const favorites = ["t_recipe_bread", "t_recipe_wheat"];

    // Control: without the block the favorites are planned.
    const control = await createUser(sql);
    await asUser(sql, control, (tx) => tx`update household_profile set favorite_recipe_ids = ${favorites}`);
    const c = await read(await call({ action: "generate" }, control));
    expect(c.plan.slots.some((s: any) => wheaty.has(s.recipeId))).toBe(true);

    const uid = await createUser(sql);
    await asUser(sql, uid, (tx) =>
      tx`update household_profile set blocked_product_ids = '{t_wheat}', favorite_recipe_ids = ${favorites}`);
    const res = await call({ action: "generate" }, uid);
    expect(res.status).toBe(200);
    const { plan } = await read(res);
    expect(plan.slots.length).toBeGreaterThan(0);
    for (const s of plan.slots) expect(wheaty.has(s.recipeId)).toBe(false);
    for (const i of plan.shopping.items) expect(["t_wheat", "t_bread"]).not.toContain(i.productId);
  });

  it("puts a requested occasion in its slot", async () => {
    const uid = await createUser(sql);
    const res = await call({ action: "generate", occasions: [{ slot: 1, occasion: "romantic_dinner" }] }, uid);
    expect(res.status).toBe(200);
    const { plan } = await read(res);
    expect(plan.slots[1].occasion).toBe("romantic_dinner");
    expect(plan.slots[0].occasion).toBeNull();
    const [recipe] = await sql<{ occasions: string[] }[]>`select occasions from recipes where id = ${plan.slots[1].recipeId}`;
    expect(recipe!.occasions).toContain("romantic_dinner");
  });

  it("replace gives a new recipe, remembers rejects and keeps ticks", async () => {
    const uid = await createUser(sql);
    const { plan } = await read(await call({ action: "generate" }, uid));
    const kept = plan.shopping.items[0].productId;
    await asUser(sql, uid, (tx) => tx`update shopping_list_items set checked = true where plan_id = ${plan.id}`);
    const res1 = await call({ action: "replace", planId: plan.id, slot: 0 }, uid);
    expect(res1.status).toBe(200);
    const r1 = await read(res1);
    const r2 = await read(await call({ action: "replace", planId: plan.id, slot: 0 }, uid));
    const ids = [plan.slots[0].recipeId, r1.plan.slots[0].recipeId, r2.plan.slots[0].recipeId];
    expect(new Set(ids).size).toBe(3);
    expect(r2.plan.id).toBe(plan.id);
    expect(r2.plan.slots.slice(1)).toEqual(plan.slots.slice(1));
    const stillThere = r2.plan.shopping.items.find((i: any) => i.productId === kept);
    if (stillThere) expect(stillThere.checked).toBe(true);
    expect(r2.plan.shopping.items.some((i: any) => i.checked)).toBe(true);
    const [slot] = await asUser(sql, uid, (tx) =>
      tx<{ rejected_recipe_ids: string[] }[]>`select rejected_recipe_ids from plan_slots where plan_id = ${plan.id} and position = 0`);
    expect(slot!.rejected_recipe_ids).toEqual(ids.slice(0, 2));
    const [stored] = await asUser(sql, uid, (tx) =>
      tx<{ n: number; total: string }[]>`select count(*)::int as n, sum(cost_czk)::text as total
        from shopping_list_items where plan_id = ${plan.id}`);
    expect(stored!.n).toBe(r2.plan.shopping.items.length);
    expect(Number(stored!.total ?? 0)).toBeCloseTo(r2.plan.shopping.totalCzk, 2);
  });

  it("returns the unchanged plan with not_enough_recipes when no alternative is left", async () => {
    const uid = await createUser(sql);
    // t_recipe_e is the only romantic_dinner recipe, so its slot has no alternative.
    const { plan } = await read(await call({ action: "generate", occasions: [{ slot: 2, occasion: "romantic_dinner" }] }, uid));
    expect(plan.slots[2].recipeId).toBe("t_recipe_e");
    const res = await call({ action: "replace", planId: plan.id, slot: 2 }, uid);
    expect(res.status).toBe(200);
    const r = await read(res);
    expect(r.plan.slots).toEqual(plan.slots);
    expect(r.plan.warnings).toContain("not_enough_recipes");
    const [p] = await asUser(sql, uid, (tx) => tx<{ warnings: string[] }[]>`select warnings from plans where id = ${plan.id}`);
    expect(p!.warnings).toContain("not_enough_recipes");
  });

  it("returns 404 for another household's plan", async () => {
    const uid = await createUser(sql), stranger = await createUser(sql);
    const { plan } = await read(await call({ action: "generate" }, uid));
    const res = await call({ action: "replace", planId: plan.id, slot: 0 }, stranger);
    expect(res.status).toBe(404);
    expect(await read(res)).toEqual({ error: "plan_not_found" });
  });

  it("rejects a slot outside the plan", async () => {
    const uid = await createUser(sql);
    const { plan } = await read(await call({ action: "generate" }, uid));
    const res = await call({ action: "replace", planId: plan.id, slot: 3 }, uid);
    expect(res.status).toBe(400);
    expect(await read(res)).toMatchObject({ error: "bad_request", message: expect.any(String) });
  });

  it.each([
    ["no auth header", undefined, { action: "generate" }, 401],
    ["a token without sub", jwt({ role: "authenticated" }), { action: "generate" }, 401],
    ["a non-uuid sub", jwt({ sub: "nope" }), { action: "generate" }, 401],
    ["a garbled token", "a.!!!.c", { action: "generate" }, 401],
    ["bad json", "valid", "{", 400],
    ["a non-object body", "valid", [1], 400],
    ["unknown action", "valid", { action: "x" }, 400],
    ["occasion slot out of range", "valid", { action: "generate", occasions: [{ slot: 99, occasion: "picnic" }] }, 400],
    ["duplicate occasion slots", "valid",
      { action: "generate", occasions: [{ slot: 0, occasion: "picnic" }, { slot: 0, occasion: "guests" }] }, 400],
    ["unknown occasion", "valid", { action: "generate", occasions: [{ slot: 0, occasion: "brunch" }] }, 400],
    ["non-uuid planId", "valid", { action: "replace", planId: "1", slot: 0 }, 400],
    ["non-integer slot", "valid", { action: "replace", planId: crypto.randomUUID(), slot: 0.5 }, 400],
  ])("rejects %s", async (_n, auth, body, status) => {
    const res = await raw(auth, body);
    expect(res.status).toBe(status);
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
    expect((await read(res)).error).toBe(status === 401 ? "unauthorized" : "bad_request");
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
    // Give slot 0 a product no other slot has, so a list built from the stale slot 0 is detectable.
    await asUser(sql, uid, (tx) => tx`update plan_slots set ingredients = ${tx.json([{ productId: "t_walnut", quantity: 100 }])}
      where plan_id = ${plan.id} and position = 0`);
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
      call({ action: "replace", planId: plan.id, slot: 0 }, uid),
      call({ action: "replace", planId: plan.id, slot: 1 }, uid),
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
      slots: await tx<{ recipe_id: string; ingredients: { productId: string; quantity: number }[] }[]>`
        select recipe_id, ingredients from plan_slots where plan_id = ${plan.id} order by position`,
      items: await tx<{ product_id: string; needed: string; cost_czk: string }[]>`
        select product_id, needed, cost_czk from shopping_list_items where plan_id = ${plan.id}
        order by department collate "C", product_id collate "C"`,
      total: (await tx<{ total_czk: string }[]>`select total_czk from plans where id = ${plan.id}`)[0]!.total_czk,
    }));
    expect(slots[0]!.recipe_id).not.toBe(plan.slots[0].recipeId);
    expect(slots[1]!.recipe_id).not.toBe(plan.slots[1].recipeId);
    const catalog = await asUser(sql, uid, (tx) => loadCatalog(tx));
    const expected = buildShoppingList(slots.flatMap((s) => s.ingredients), [], catalog.products);
    expect(items.map((i) => ({ productId: i.product_id, needed: Number(i.needed), costCzk: Number(i.cost_czk) })))
      .toEqual(expected.items.map((i) => ({ productId: i.productId, needed: i.needed, costCzk: i.costCzk })));
    expect(Number(total)).toBe(expected.totalCzk);
  });

  it("answers 409 no_household for a caller without a household", async () => {
    const uid = await createUser(sql);
    await sql`delete from household_members where user_id = ${uid}`;
    const res = await call({ action: "generate" }, uid);
    expect(res.status).toBe(409);
    expect(await read(res)).toEqual({ error: "no_household" });
  });

  it("does not echo client input in bad-request messages", async () => {
    const res = await raw("valid", { action: "generate", occasions: [{ slot: 0, occasion: "picnic" }, { slot: 1, occasion: "<script>" }] });
    expect(res.status).toBe(400);
    const { message } = await read(res);
    expect(message).toBe("occasions[1] is invalid");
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
