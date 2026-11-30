import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { loadContent, validateContent } from "../src/load";
import type { RecipeRecord } from "../src/types";

const CONTENT_DIR = fileURLToPath(new URL("../../../content", import.meta.url));
const RECIPES_DIR = join(CONTENT_DIR, "recipes");
// Products the controller adds to the main catalog in parallel with this batch. Until that merge lands,
// references to them are the only tolerated unknown_product errors; once present they validate normally.
const PENDING_MAIN_PRODUCTS = ["tortilla_chips", "salsa", "jalapenos", "bouillon_beef"];

const batchFiles = readdirSync(RECIPES_DIR).filter((f) => /^international-c5-\d+\.json$/.test(f)).sort();
const batch: RecipeRecord[] = batchFiles.flatMap(
  (f) => JSON.parse(readFileSync(join(RECIPES_DIR, f), "utf8")) as RecipeRecord[],
);

describe("recipe batch c5 (international B)", () => {
  const c = loadContent(CONTENT_DIR);

  it("validates with zero errors", () => {
    const pending = PENDING_MAIN_PRODUCTS.filter((id) => !c.catalog.products.has(id));
    const errors = validateContent(c).filter(
      (i) => i.level === "error"
        && !(i.code === "unknown_product" && pending.some((id) => i.message === `ingredient ${id} is not in the catalog`)),
    );
    expect(errors).toEqual([]);
  });

  it("has 100 ± 5 recipes in at most 50-recipe files", () => {
    expect(batch.length).toBeGreaterThanOrEqual(95);
    expect(batch.length).toBeLessThanOrEqual(105);
    for (const f of batchFiles) {
      expect(JSON.parse(readFileSync(join(RECIPES_DIR, f), "utf8")).length, f).toBeLessThanOrEqual(50);
    }
  });

  it("is all international with r_i2_ ids", () => {
    for (const r of batch) {
      expect(r.cuisine, r.id).toBe("international");
      expect(r.id.startsWith("r_i2_"), r.id).toBe(true);
    }
  });

  it("has no two recipes sharing a name in any language across the catalog", () => {
    for (const lang of ["ru", "cs", "en"] as const) {
      const seen = new Map<string, string>();
      const dups: string[] = [];
      for (const r of c.recipes) {
        const key = r.name[lang].trim().toLowerCase();
        const prev = seen.get(key);
        if (prev) dups.push(`${lang}: "${r.name[lang]}" in ${prev} and ${r.id}`);
        else seen.set(key, r.id);
      }
      expect(dups).toEqual([]);
    }
  });
});
