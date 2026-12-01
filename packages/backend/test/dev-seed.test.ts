import { readFileSync } from "node:fs";
import { afterAll, describe, expect, it } from "vitest";
import { generateWeek, replaceWeekSlot, type Catalog, type HouseholdProfile } from "@meal-planner/core";
import { loadCatalog } from "../src/catalog";
import { db } from "./pg";

const sql = db();
afterAll(() => sql.end());
const seed = readFileSync(new URL("../../../supabase/seed/dev_seed.sql", import.meta.url), "utf8");

/** Mirrors the household_profile column defaults. */
const defaultProfile: HouseholdProfile = {
  adults: 1, children: [], blockedProductIds: [], blockedGroupIds: [], favoriteProductIds: [],
  dislikedProductIds: [], favoriteRecipeIds: [], macroPreference: "balanced", kidMode: false,
  weeklyBudgetCzk: 1500, cooksPerWeek: 4, mealTypes: ["dinner"],
};

describe("dev seed", () => {
  it("is idempotent and supports a default week (4 dinner cooks) plus a replacement", async () => {
    await sql.unsafe(seed);
    await sql.unsafe(seed);
    const [c] = await sql<{ products: number; recipes: number; unpriced: number }[]>`select
      (select count(*)::int from products where id like 'dev\\_%') as products,
      (select count(*)::int from recipes where id like 'dev\\_%') as recipes,
      (select count(*)::int from products p where id like 'dev\\_%'
        and not exists (select 1 from product_packs k where k.product_id = p.id)) as unpriced`;
    expect(c!.products).toBeGreaterThanOrEqual(12);
    expect(c!.recipes).toBeGreaterThanOrEqual(8);
    expect(c!.unpriced).toBe(0);

    const full = await sql.begin((tx) => loadCatalog(tx));
    const catalog: Catalog = {
      products: new Map([...full.products].filter(([id]) => id.startsWith("dev_"))),
      recipes: full.recipes.filter((r) => r.id.startsWith("dev_")),
      allergyGroups: [],
    };
    const input = { catalog, profile: defaultProfile, pantry: [], history: [], today: "2026-12-01", occasions: [], rng: () => 0 };
    const plan = generateWeek(input);
    expect(plan.slots.map((s) => s.kind)).toEqual(["cook", "leftover", "cook", "leftover", "cook", "leftover", "cook"]);
    expect(plan.minCooks).toBe(4);
    expect(plan.warnings).toEqual([]);
    expect(plan.overBudgetCzk).toBe(0);
    const next = replaceWeekSlot(input, plan, { day: 0, meal: "dinner" });
    expect(next.slots[0]!.recipeId).not.toBe(plan.slots[0]!.recipeId);
    expect(next.slots[1]!.recipeId).toBe(next.slots[0]!.recipeId);
    expect(next.warnings).toEqual([]);
  });
});
