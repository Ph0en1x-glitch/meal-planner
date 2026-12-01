import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { resolveBlocked } from "@meal-planner/core";
import { simulationProfile } from "../src/coverage";
import { loadContent } from "../src/load";

const c = loadContent(fileURLToPath(new URL("../../../content", import.meta.url)));
const text = (r: (typeof c.recipes)[number]) => JSON.stringify([r.name, r.steps]);

describe("diet claims in recipe texts", () => {
  it("recipes called vegan contain no meat, honey or product blocked by milk, eggs, fish or shellfish", () => {
    const animal = resolveBlocked(
      simulationProfile({ blockedGroupIds: ["milk", "eggs", "fish", "crustaceans", "molluscs"] }), c.catalog);
    const vegan = c.recipes.filter((r) => /vegan|веган|vegansk/i.test(JSON.stringify(r.name)));
    expect(vegan.length).toBeGreaterThan(0);
    for (const r of vegan) {
      const bad = r.ingredients.map((i) => i.productId).filter((id) =>
        animal.has(id) || id === "honey" || c.catalog.products.get(id)?.department === "meat");
      expect(bad, r.id).toEqual([]);
    }
  });

  it("no recipe claims to be gluten-free (cross-contamination cannot be promised)", () => {
    const claims = c.recipes.filter((r) => /gluten-free|без глютена|безглютенов|bez lepku|bezlepkov/i.test(text(r)));
    expect(claims.map((r) => r.id)).toEqual([]);
  });
});
