import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { loadContent, validateContent } from "../src/load";
import type { RecipeRecord } from "../src/types";

const CONTENT_DIR = fileURLToPath(new URL("../../../content", import.meta.url));
const RECIPE_DIR = join(CONTENT_DIR, "recipes");
const C6_FILES = readdirSync(RECIPE_DIR).filter((f) => /^slavic-c6-\d+\.json$/.test(f)).sort();
const c6: RecipeRecord[] = C6_FILES.flatMap((f) => JSON.parse(readFileSync(join(RECIPE_DIR, f), "utf8")) as RecipeRecord[]);

describe("slavic recipes batch c6", () => {
  const content = loadContent(CONTENT_DIR);

  it("validates the whole catalog without errors", () => {
    expect(validateContent(content).filter((i) => i.level === "error")).toEqual([]);
  });

  it("holds 135 ± 5 recipes, all slavic with r_s_ ids, at most 50 per file", () => {
    expect(c6.length).toBeGreaterThanOrEqual(130);
    expect(c6.length).toBeLessThanOrEqual(140);
    for (const f of C6_FILES) {
      expect(JSON.parse(readFileSync(join(RECIPE_DIR, f), "utf8")).length, f).toBeLessThanOrEqual(50);
    }
    for (const r of c6) {
      expect(r.cuisine, r.id).toBe("slavic");
      expect(r.id, r.id).toMatch(/^r_s_[a-z0-9_]+$/);
    }
  });

  it("has no duplicate recipe names catalog-wide in any language", () => {
    for (const lang of ["ru", "cs", "en"] as const) {
      const seen = new Map<string, string>();
      const dups: string[] = [];
      for (const r of content.recipes) {
        const key = r.name[lang].trim().toLowerCase();
        const prev = seen.get(key);
        if (prev) dups.push(`${lang}: "${r.name[lang]}" (${prev}, ${r.id})`);
        else seen.set(key, r.id);
      }
      expect(dups).toEqual([]);
    }
  });
});
