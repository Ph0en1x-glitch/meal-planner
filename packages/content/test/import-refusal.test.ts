import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { importRefusal, loadContent, validateContent } from "../src/load";
import type { Content } from "../src/types";

const fixturesDir = fileURLToPath(new URL("./fixtures", import.meta.url));

/** The fixture content with its recipes replaced (the catalog shares the array). */
function withRecipes(edit: (c: Content) => Content["recipes"]): Content {
  const c = loadContent(fixturesDir);
  const recipes = edit(c);
  const photoPrompts = Object.fromEntries(recipes.map((r) => [r.id, `a plate of ${r.id}`]));
  return { ...c, recipes, photoPrompts, catalog: { ...c.catalog, recipes } };
}

describe("importRefusal (the importer's validation gate)", () => {
  it("allows valid content", () => {
    expect(importRefusal(withRecipes((c) => c.recipes))).toBeNull();
  });

  it("allows content with warnings only", () => {
    const c = withRecipes((c) => c.recipes.map((r, i) => (i === 0
      ? { ...r, ingredients: r.ingredients.map((g) => ({ ...g, quantity: g.quantity * 50 })) } : r)));
    expect(validateContent(c).some((i) => i.level === "warning")).toBe(true);
    expect(importRefusal(c)).toBeNull();
  });

  it("allows retired-recipe photo entries (warnings only)", () => {
    const c = withRecipes((c) => c.recipes);
    const retired = { ...c, photos: { r_gone: { status: "missing" as const } }, photoPrompts: { ...c.photoPrompts, r_gone: "x" } };
    expect(importRefusal(retired)).toBeNull();
  });

  it("still refuses a catalog recipe without a prompt", () => {
    const c = withRecipes((c) => c.recipes);
    const { [c.recipes[0]!.id]: _d, ...rest } = c.photoPrompts;
    expect(importRefusal({ ...c, photoPrompts: rest })!.some((l) => /missing prompt/.test(l))).toBe(true);
  });

  it("refuses content with an error, naming code and id", () => {
    const c = withRecipes((c) => [{ ...c.recipes[0]!, ingredients: [{ productId: "nope", quantity: 1 }] }]);
    const lines = importRefusal(c)!;
    expect(lines.some((l) => l.includes(c.recipes[0]!.id))).toBe(true);
    expect(lines.at(-1)).toMatch(/^REFUSED: content has \d+ validation error\(s\); nothing was imported\.$/);
  });

  it("lists at most 50 errors but counts all of them", () => {
    const c = withRecipes((c) => Array.from({ length: 60 }, (_, i) => ({ ...c.recipes[0]!, id: `bad id ${i}` })));
    const lines = importRefusal(c)!;
    expect(lines).toHaveLength(51);
    const n = Number(/has (\d+) validation/.exec(lines.at(-1)!)![1]);
    expect(n).toBeGreaterThanOrEqual(60);
  });
});
