import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { loadContent, validateContent } from "../src/load";
import type { RecipeRecord } from "../src/types";

const CONTENT_DIR = fileURLToPath(new URL("../../../content", import.meta.url));
const RECIPES_DIR = join(CONTENT_DIR, "recipes");

function batchRecipes(): RecipeRecord[] {
  return readdirSync(RECIPES_DIR)
    .filter((f) => /^international-c4-\d+\.json$/.test(f))
    .flatMap((f) => {
      const list = JSON.parse(readFileSync(join(RECIPES_DIR, f), "utf8")) as RecipeRecord[];
      expect(list.length, f).toBeLessThanOrEqual(50);
      return list;
    });
}

describe("recipe batch c4 (international A)", () => {
  const c = loadContent(CONTENT_DIR);
  const mine = batchRecipes();

  it("validates the whole catalog without errors", () => {
    expect(validateContent(c).filter((i) => i.level === "error")).toEqual([]);
  });

  it("holds 100 ± 5 international recipes with r_i1_ ids", () => {
    expect(mine.length).toBeGreaterThanOrEqual(95);
    expect(mine.length).toBeLessThanOrEqual(105);
    for (const r of mine) {
      expect(r.cuisine, r.id).toBe("international");
      expect(r.id.startsWith("r_i1_"), r.id).toBe(true);
    }
  });

  it("no two recipes in the catalog share a name in any language", () => {
    for (const lang of ["ru", "cs", "en"] as const) {
      const seen = new Map<string, string>();
      const dups: string[] = [];
      for (const r of c.recipes) {
        const key = r.name[lang].trim().toLocaleLowerCase();
        const prev = seen.get(key);
        if (prev) dups.push(`${lang}: "${r.name[lang]}" (${prev}, ${r.id})`);
        else seen.set(key, r.id);
      }
      expect(dups).toEqual([]);
    }
  });
});
