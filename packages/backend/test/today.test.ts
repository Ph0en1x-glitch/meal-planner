import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { suggestDish } from "@meal-planner/core";
import { loadCatalog } from "../src/catalog";
import { handleRequest, type HandlerDeps } from "../src/handler";
import { loadPlanningContext } from "../src/household";
import { seedCatalog } from "./fixtures";
import { asUser, createUser, db } from "./pg";

const sql = db();
afterAll(() => sql.end());

// 2026-12-17 in Prague.
const NOW = "2026-12-17T10:00:00Z";
const deps: HandlerDeps = { sql, rng: () => 0, now: () => new Date(NOW) };
const b64url = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");
const tokenFor = (uid: string) => `${b64url({ alg: "HS256" })}.${b64url({ sub: uid, role: "authenticated" })}.sig`;
const call = (body: unknown, uid: string, d: HandlerDeps = deps) => handleRequest(new Request("http://localhost/plan", {
  method: "POST", headers: { authorization: `Bearer ${tokenFor(uid)}`, "content-type": "application/json" },
  body: typeof body === "string" ? body : JSON.stringify(body),
}), d);
const read = (res: Response): Promise<any> => res.json();
const ok = async (body: unknown, uid: string, d?: HandlerDeps) => {
  const res = await call(body, uid, d);
  const json = await read(res);
  expect(res.status, JSON.stringify(json)).toBe(200);
  return json.pick;
};

async function family() {
  const owner = await createUser(sql), joiner = await createUser(sql);
  const [inv] = await asUser(sql, owner, (tx) => tx<{ c: string }[]>`select create_invite() as c`);
  const [acc] = await asUser(sql, joiner, (tx) => tx<{ h: string }[]>`select accept_invite(${inv!.c}) ->> 'household_id' as h`);
  return { owner, joiner, householdId: acc!.h };
}

beforeAll(async () => {
  await seedCatalog(sql);
  // A few more dinners (all with rice, so rice stays on the list across rerolls).
  for (const n of [1, 2, 3, 4]) {
    const id = `t_today_${n}`;
    await sql`insert into recipes (id, name, steps, minutes, servings, meal_types, kid_friendly)
      values (${id}, ${sql.json({ ru: id, cs: id, en: id })}, ${sql.json([{ ru: "x", cs: "x", en: "x" }])}, ${15 * n}, 4,
        '{dinner}', true) on conflict do nothing`;
    await sql`insert into recipe_ingredients values (${id}, 't_rice', ${100 + n * 10}) on conflict do nothing`;
  }
});

describe("today_pick", () => {
  it("picks what core suggests, stores it and returns the DayPickDto", async () => {
    const uid = await createUser(sql);
    await asUser(sql, uid, (tx) => tx`update household_profile set adults = 3`);
    const pick = await ok({ action: "today_pick", meal: "dinner", maxMinutes: 40 }, uid);

    const expected = await asUser(sql, uid, async (tx) => {
      const [catalog, ctx] = await Promise.all([loadCatalog(tx), loadPlanningContext(tx, "2026-12-17")]);
      return suggestDish({ catalog, ...ctx, meal: "dinner", maxMinutes: 40, today: "2026-12-17", rng: () => 0 })!;
    });
    expect(pick).toEqual({
      pickedOn: "2026-12-17", createdAt: new Date(NOW).toISOString(), meal: "dinner", maxMinutes: 40, occasion: null,
      recipeId: expected.recipeId, servings: 3, seen: [expected.recipeId],
      shopping: {
        items: expected.shopping.items.map((i) => ({
          productId: i.productId, department: i.department, needed: i.needed, packs: i.packs, costCzk: i.costCzk,
          checked: false, checkedBy: null,
        })),
        totalCzk: expected.shopping.totalCzk,
      },
      warnings: expected.warnings, relaxed: expected.relaxed,
    });
    expect(await read(await call({ action: "today_get" }, uid))).toEqual({ pick });
  });

  it("passes the occasion through and reports what it relaxed", async () => {
    const uid = await createUser(sql);
    const pick = await ok({ action: "today_pick", meal: "breakfast", occasion: "breakfast_in_bed" }, uid);
    const expected = await asUser(sql, uid, async (tx) => {
      const [catalog, ctx] = await Promise.all([loadCatalog(tx), loadPlanningContext(tx, "2026-12-17")]);
      return suggestDish({ catalog, ...ctx, meal: "breakfast", occasion: "breakfast_in_bed", today: "2026-12-17", rng: () => 0 })!;
    });
    expect(pick).toMatchObject({ meal: "breakfast", occasion: "breakfast_in_bed", maxMinutes: null,
      recipeId: expected.recipeId, relaxed: expected.relaxed });
  });

  it("a new pick replaces the dish, resets seen and keeps ticks on the products that remain", async () => {
    const f = await family();
    const first = await ok({ action: "today_pick", meal: "dinner" }, f.owner);
    await asUser(sql, f.joiner, (tx) => tx`update day_pick_items set checked = true where product_id = 't_rice'`);
    // A product the next dish will not need, ticked: it disappears with its tick.
    await sql`insert into day_pick_items (pick_household_id, product_id, department, needed, packs, cost_czk)
      values (${f.householdId}, 't_walnut', 'dry', 1, '[]', 1)`;
    const next = await ok({ action: "today_pick", meal: "dinner" }, f.owner);
    expect(next.seen).toEqual([next.recipeId]);
    // The previous same-day pick is not history: the new pick may be the same dish (rng 0, same input).
    expect(next.recipeId).toBe(first.recipeId);
    const rice = next.shopping.items.find((i: any) => i.productId === "t_rice");
    expect(rice).toMatchObject({ checked: true, checkedBy: f.joiner });
    expect(next.shopping.items.map((i: any) => i.productId)).not.toContain("t_walnut");
    const rows = await sql`select product_id from day_pick_items where pick_household_id = ${f.householdId} order by 1`;
    expect(rows.map((r) => r.product_id)).toEqual(next.shopping.items.map((i: any) => i.productId).sort());
  });

  it("a member of the same household sees the same pick", async () => {
    const f = await family();
    const pick = await ok({ action: "today_pick", meal: "lunch" }, f.joiner);
    expect(await ok({ action: "today_get" }, f.owner)).toEqual(pick);
  });

  it("answers 404 not_found from today_get and today_reroll without a pick", async () => {
    const uid = await createUser(sql);
    for (const action of ["today_get", "today_reroll"]) {
      const res = await call({ action }, uid);
      expect(res.status).toBe(404);
      expect(await read(res)).toEqual({ error: "not_found" });
    }
  });

  it("answers 409 no_household for a caller without a household", async () => {
    const uid = await createUser(sql);
    await sql`delete from household_members where user_id = ${uid}`;
    for (const body of [{ action: "today_pick", meal: "dinner" }, { action: "today_get" }, { action: "today_reroll" }]) {
      const res = await call(body, uid);
      expect(res.status).toBe(409);
      expect(await read(res)).toEqual({ error: "no_household" });
    }
  });

  it("answers 409 no_recipes when nothing passes the hard filters", async () => {
    const uid = await createUser(sql);
    // Every product blocked: only a recipe without ingredients could pass, and the catalog has none.
    await asUser(sql, uid, (tx) => tx`update household_profile
      set blocked_product_ids = (select coalesce(array_agg(id), '{}') from products)`);
    const res = await call({ action: "today_pick", meal: "dinner" }, uid);
    expect(res.status).toBe(409);
    expect(await read(res)).toEqual({ error: "no_recipes" });
    expect(await sql`select 1 from day_picks d join household_members m on m.household_id = d.household_id
      where m.user_id = ${uid}`).toEqual([]);
  });
});

describe("today_reroll", () => {
  it("shows a new dish each time, appending to seen, and keeps the questions", async () => {
    const uid = await createUser(sql);
    const p0 = await ok({ action: "today_pick", meal: "dinner", maxMinutes: 40 }, uid);
    const p1 = await ok({ action: "today_reroll" }, uid);
    const p2 = await ok({ action: "today_reroll" }, uid);
    expect(new Set([p0.recipeId, p1.recipeId, p2.recipeId]).size).toBe(3);
    expect(p2.seen).toEqual([p0.recipeId, p1.recipeId, p2.recipeId]);
    expect(p2).toMatchObject({ meal: "dinner", maxMinutes: 40, occasion: null });
    expect(await ok({ action: "today_get" }, uid)).toEqual(p2);
  });

  it("restarts the cycle with repeats_allowed once every dish was shown, never repeating the current one", async () => {
    const uid = await createUser(sql);
    let pick = await ok({ action: "today_pick", meal: "dinner" }, uid);
    const shown = [pick.recipeId];
    for (let i = 0; i < 100 && !pick.warnings.includes("repeats_allowed"); i++) {
      const prev = pick.recipeId;
      pick = await ok({ action: "today_reroll" }, uid);
      expect(pick.recipeId).not.toBe(prev);
      shown.push(pick.recipeId);
    }
    expect(pick.warnings).toContain("repeats_allowed");
    // Every dish before the restart was new.
    expect(new Set(shown.slice(0, -1)).size).toBe(shown.length - 1);
    // The new cycle remembers the dish it replaced (for undo) and the restart pick.
    expect(pick.seen).toEqual([shown.at(-2), pick.recipeId]);
    const after = await ok({ action: "today_reroll" }, uid);
    expect(after.warnings).not.toContain("repeats_allowed");
    expect(pick.seen).not.toContain(after.recipeId);
  });

  it("undo: brings back a seen dish, keeping seen; else 400 not_eligible", async () => {
    const uid = await createUser(sql);
    const p0 = await ok({ action: "today_pick", meal: "dinner" }, uid);
    const p1 = await ok({ action: "today_reroll" }, uid);
    const back = await ok({ action: "today_reroll", recipeId: p0.recipeId }, uid);
    expect(back.recipeId).toBe(p0.recipeId);
    expect(back.seen).toEqual(p1.seen);
    expect(back.shopping).toEqual(p0.shopping);

    const notSeen = await call({ action: "today_reroll", recipeId: "t_recipe_a" }, uid);
    expect(notSeen.status).toBe(400);
    expect(await read(notSeen)).toEqual({ error: "not_eligible" });

    // Seen, but no longer eligible: the profile now blocks its products.
    const products = (await sql<{ p: string }[]>`select product_id as p from recipe_ingredients where recipe_id = ${p1.recipeId}`)
      .map((r) => r.p);
    await asUser(sql, uid, (tx) => tx`update household_profile set blocked_product_ids = ${products}`);
    const blocked = await call({ action: "today_reroll", recipeId: p1.recipeId }, uid);
    expect(blocked.status).toBe(400);
    expect(await read(blocked)).toEqual({ error: "not_eligible" });
    expect((await ok({ action: "today_get" }, uid)).recipeId).toBe(p0.recipeId);
  });

  it("keeps a partner's tick for products that remain; new products start unchecked", async () => {
    const f = await family();
    await ok({ action: "today_pick", meal: "dinner" }, f.owner);
    await asUser(sql, f.joiner, (tx) => tx`update day_pick_items set checked = true where product_id = 't_rice'`);
    const next = await ok({ action: "today_reroll" }, f.owner);
    for (const i of next.shopping.items) {
      expect(i, i.productId).toMatchObject(i.productId === "t_rice"
        ? { checked: true, checkedBy: f.joiner } : { checked: false, checkedBy: null });
    }
  });

  it("serializes concurrent rerolls on the pick row", async () => {
    const pool = db();
    try {
      const d = { ...deps, sql: pool };
      const f = await family();
      const p0 = await ok({ action: "today_pick", meal: "dinner" }, f.owner, d);
      const [a, b] = await Promise.all([call({ action: "today_reroll" }, f.owner, d), call({ action: "today_reroll" }, f.joiner, d)]);
      expect([a.status, b.status]).toEqual([200, 200]);
      const last = await ok({ action: "today_get" }, f.owner, d);
      expect(last.seen).toHaveLength(3);
      expect(new Set(last.seen).size).toBe(3);
      expect(last.seen[0]).toBe(p0.recipeId);
      const ings = await sql<{ p: string }[]>`select distinct product_id as p from recipe_ingredients
        where recipe_id = ${last.recipeId} order by 1`;
      const items = await sql<{ p: string }[]>`select product_id as p from day_pick_items
        where pick_household_id = ${f.householdId} order by 1`;
      expect(items).toEqual(ings);
    } finally {
      await pool.end();
    }
  });
});

describe("history", () => {
  it("a pick from an earlier day is recent for the week and for today", async () => {
    const uid = await createUser(sql);
    const yesterday = { ...deps, now: () => new Date("2026-12-16T10:00:00Z") };
    const old = await ok({ action: "today_pick", meal: "dinner" }, uid, yesterday);
    const ctx = await asUser(sql, uid, (tx) => loadPlanningContext(tx, "2026-12-17"));
    expect(ctx.history).toContainEqual({ recipeId: old.recipeId, cookedOn: "2026-12-16" });
    // A pick dated today is not history yet (a same-day re-pick replaces it).
    await ok({ action: "today_pick", meal: "dinner" }, uid);
    const same = await asUser(sql, uid, (tx) => loadPlanningContext(tx, "2026-12-17"));
    expect(same.history.some((h) => h.cookedOn === "2026-12-17")).toBe(false);
    const next = await asUser(sql, uid, (tx) => loadPlanningContext(tx, "2026-12-18"));
    expect(next.history).toContainEqual({ recipeId: expect.any(String), cookedOn: "2026-12-17" });
    // Out of the 21-day window.
    const late = await asUser(sql, uid, (tx) => loadPlanningContext(tx, "2027-01-08"));
    expect(late.history).toEqual([]);
  });

  it("yesterday's dish stays history after today's pick: rerolls and a week planned today avoid it", async () => {
    const uid = await createUser(sql);
    const day16 = { ...deps, now: () => new Date("2026-12-16T10:00:00Z") };
    const old = await ok({ action: "today_pick", meal: "dinner" }, uid, day16);
    const p17 = await ok({ action: "today_pick", meal: "dinner" }, uid);
    expect(p17.recipeId).not.toBe(old.recipeId);
    const r17 = await ok({ action: "today_reroll" }, uid);
    expect(r17.recipeId).not.toBe(old.recipeId);
    expect(r17.relaxed).not.toContain("recent");
    // One history row per day: the last dish shown that day.
    const rows = await sql`select picked_on::text, recipe_id from day_pick_history h
      join household_members m on m.household_id = h.household_id where m.user_id = ${uid} order by 1`;
    expect(rows).toEqual([{ picked_on: "2026-12-16", recipe_id: old.recipeId }, { picked_on: "2026-12-17", recipe_id: r17.recipeId }]);
    const res = await call({ action: "generate" }, uid);
    expect(res.status).toBe(200);
    const { plan } = await read(res);
    const used = plan.days.flatMap((d: any) => d.slots).map((s: any) => s.recipeId);
    expect(used).not.toContain(old.recipeId);
    // The week starts tomorrow, so today's dish counts too.
    expect(used).not.toContain(r17.recipeId);
  });

  it("loadPlanningContext takes picks dated before picksBefore (replace of a week that started earlier)", async () => {
    const uid = await createUser(sql);
    const day16 = { ...deps, now: () => new Date("2026-12-16T10:00:00Z") };
    const old = await ok({ action: "today_pick", meal: "dinner" }, uid, day16);
    const plain = await asUser(sql, uid, (tx) => loadPlanningContext(tx, "2026-12-10"));
    expect(plain.history).toEqual([]);
    const ctx = await asUser(sql, uid, (tx) => loadPlanningContext(tx, "2026-12-10", { picksBefore: "2026-12-17" }));
    expect(ctx.history).toEqual([{ recipeId: old.recipeId, cookedOn: "2026-12-16" }]);
  });
});

describe("validation", () => {
  const bad = async (body: unknown, message: string) => {
    const uid = await createUser(sql);
    const res = await call(body, uid);
    expect(res.status).toBe(400);
    expect(await read(res)).toEqual({ error: "bad_request", message });
  };

  it("checks meal, maxMinutes and the occasion rules of today_pick", async () => {
    const MEAL = "meal must be breakfast, lunch or dinner";
    await bad({ action: "today_pick" }, MEAL);
    await bad({ action: "today_pick", meal: "snack" }, MEAL);
    await bad({ action: "today_pick", meal: "<script>" }, MEAL);
    for (const maxMinutes of [0, 30, "20", 20.5, -20, 60]) {
      await bad({ action: "today_pick", meal: "dinner", maxMinutes }, "maxMinutes must be 20 or 40");
    }
    await bad({ action: "today_pick", meal: "dinner", occasion: "<script>" }, "occasion is not a known occasion");
    await bad({ action: "today_pick", meal: "dinner", occasion: "breakfast_in_bed" }, "occasion is not allowed on this meal");
    await bad({ action: "today_pick", meal: "breakfast", occasion: "picnic" }, "occasion is not allowed on this meal");
  });

  it("accepts null for maxMinutes and occasion (not set)", async () => {
    const uid = await createUser(sql);
    const pick = await ok({ action: "today_pick", meal: "lunch", maxMinutes: null, occasion: null }, uid);
    expect(pick).toMatchObject({ maxMinutes: null, occasion: null });
    expect((await ok({ action: "today_pick", meal: "lunch", maxMinutes: 20, occasion: "picnic" }, uid)))
      .toMatchObject({ maxMinutes: 20, occasion: "picnic" });
  });

  it("checks today_reroll's recipeId", async () => {
    for (const recipeId of [1, "", "x".repeat(201), null]) {
      await bad({ action: "today_reroll", recipeId }, "recipeId must be a recipe id");
    }
  });
});
