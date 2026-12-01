import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { loadContent, validateContent } from "../src/load";

const CONTENT_DIR = fileURLToPath(new URL("../../../content", import.meta.url));
// Products the controller adds to the main catalog in parallel with this batch.
// Until that merge lands they are reported as unknown_product; nothing else may fail.
const PENDING_PRODUCTS = ["dried_mushrooms", "sour_cherries_frozen", "bouillon_beef", "lingonberry_sauce"];

describe("recipe batch c7 (czech + ukrainian)", () => {
  const c = loadContent(CONTENT_DIR);
  const czech = c.recipes.filter((r) => r.id.startsWith("r_cz_"));
  const ukrainian = c.recipes.filter((r) => r.id.startsWith("r_ua_"));

  it("validates with zero errors", () => {
    const pending = (m: string) => PENDING_PRODUCTS.some((p) => m.includes(`ingredient ${p} `));
    const errors = validateContent(c).filter(
      (i) => i.level === "error" && !(i.code === "unknown_product" && pending(i.message)),
    );
    expect(errors).toEqual([]);
  });

  it("has 70 ± 4 czech recipes, all with cuisine czech", () => {
    expect(czech.length).toBeGreaterThanOrEqual(66);
    expect(czech.length).toBeLessThanOrEqual(74);
    for (const r of czech) expect(r.cuisine, r.id).toBe("czech");
  });

  it("has 45 ± 3 ukrainian recipes, all with cuisine ukrainian", () => {
    expect(ukrainian.length).toBeGreaterThanOrEqual(42);
    expect(ukrainian.length).toBeLessThanOrEqual(48);
    for (const r of ukrainian) expect(r.cuisine, r.id).toBe("ukrainian");
  });

  it("has no duplicate recipe names anywhere in the catalog, in any language", () => {
    for (const lang of ["ru", "cs", "en"] as const) {
      const seen = new Map<string, string>();
      const dups: string[] = [];
      for (const r of c.recipes) {
        const key = r.name[lang].trim().toLowerCase();
        const prev = seen.get(key);
        if (prev) dups.push(`${lang}: "${r.name[lang]}" (${prev}, ${r.id})`);
        else seen.set(key, r.id);
      }
      expect(dups).toEqual([]);
    }
  });
});
