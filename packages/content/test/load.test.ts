import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { loadContent, validateContent } from "../src/load";

const fixturesDir = fileURLToPath(new URL("./fixtures", import.meta.url));
const tmp = mkdtempSync(join(tmpdir(), "content-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

const errors = (c: Parameters<typeof validateContent>[0]) => validateContent(c).filter((i) => i.level === "error");

describe("loadContent", () => {
  const c = loadContent(fixturesDir);

  it("loads products, groups and recipes into a catalog", () => {
    expect(c.products.map((p) => p.id)).toEqual(["milk", "egg", "rice"]);
    expect(c.recipes.map((r) => r.id)).toEqual(["r_egg_rice", "r_rice_pudding"]);
    expect(c.allergyGroups).toHaveLength(2);
    expect(c.catalog.products.size).toBe(3);
    expect(c.catalog.recipes).toHaveLength(2);
  });

  it("converts pcs macros from per 100 g to per 100 pieces", () => {
    const egg = c.catalog.products.get("egg")!;
    expect(egg.macros.protein).toBeCloseTo(13 * 60);
    expect(egg.macros.kcal).toBeCloseTo(155 * 60);
    expect(c.catalog.products.get("rice")!.macros.protein).toBe(7);
    expect(egg.components).toEqual([]);
  });

  it("validates cleanly", () => {
    expect(errors(c)).toEqual([]);
  });

  it("tolerates missing recipes/ and empty dirs", () => {
    const dir = join(tmp, "empty");
    mkdirSync(join(dir, "products"), { recursive: true });
    writeFileSync(join(dir, "allergy-groups.json"), "[]");
    const e = loadContent(dir);
    expect(e.products).toEqual([]);
    expect(e.recipes).toEqual([]);
  });

  it("reports a missing allergy-groups.json by path", () => {
    const dir = join(tmp, "nogroups");
    mkdirSync(dir, { recursive: true });
    expect(() => loadContent(dir)).toThrow(/missing file .*allergy-groups\.json/);
  });

  it("loads products with missing per100 or bad pieceGrams and reports them via validation", () => {
    const dir = join(tmp, "sloppy");
    mkdirSync(join(dir, "products"), { recursive: true });
    writeFileSync(join(dir, "allergy-groups.json"), "[]");
    const base = { name: { ru: "a", cs: "a", en: "a" }, department: "dry", packs: [{ size: 10, priceCzk: 5 }] };
    writeFileSync(join(dir, "products", "p.json"), JSON.stringify([
      { ...base, id: "noper", unit: "g" },
      { ...base, id: "strper", unit: "g", per100: "x" },
      { ...base, id: "nullmac", unit: "g", per100: { protein: null, fat: 1, carbs: 1, kcal: 13 } },
      { ...base, id: "badpc", unit: "pcs", pieceGrams: "lots", per100: { protein: 1, fat: 1, carbs: 1, kcal: 17 } },
    ]));
    const e = loadContent(dir);
    const issues = validateContent(e);
    expect(issues).toContainEqual(expect.objectContaining({ code: "bad_number", id: "noper" }));
    expect(issues).toContainEqual(expect.objectContaining({ code: "bad_number", id: "strper" }));
    expect(issues).toContainEqual(expect.objectContaining({ code: "bad_number", id: "nullmac" }));
    expect(issues.filter((i) => i.id === "badpc").map((i) => i.code)).toEqual(["pcs_without_piece_grams"]);
  });

  it("distinguishes unreadable files from invalid JSON", () => {
    const dir = join(tmp, "unreadable");
    mkdirSync(join(dir, "products", "dir.json"), { recursive: true });
    writeFileSync(join(dir, "allergy-groups.json"), "[]");
    expect(() => loadContent(dir)).toThrow(/cannot read .*dir\.json/);
  });

  it("names the file on invalid JSON or non-array top level", () => {
    const bad = join(tmp, "bad");
    mkdirSync(join(bad, "products"), { recursive: true });
    writeFileSync(join(bad, "allergy-groups.json"), "[]");
    writeFileSync(join(bad, "products", "broken.json"), "{ nope");
    expect(() => loadContent(bad)).toThrow(/invalid JSON in .*broken\.json/);
    writeFileSync(join(bad, "products", "broken.json"), "{}");
    expect(() => loadContent(bad)).toThrow(/broken\.json.*array/);
  });
});

describe("validateContent", () => {
  const c = loadContent(fixturesDir);
  const r0 = c.recipes[0]!;
  const p0 = c.products[0]!;
  const codes = (x: Parameters<typeof validateContent>[0]) => validateContent(x).map((i) => i.code);

  it("flags bad cuisine and meal types", () => {
    expect(validateContent({ ...c, recipes: [{ ...r0, cuisine: "french" as any }] }))
      .toContainEqual(expect.objectContaining({ code: "bad_cuisine" }));
    expect(codes({ ...c, recipes: [{ ...r0, mealTypes: ["brunch" as any] }] })).toContain("bad_meal_type");
    expect(codes({ ...c, recipes: [{ ...r0, mealTypes: [] }] })).toContain("bad_meal_type");
  });

  it("flags bad ids", () => {
    expect(codes({ ...c, recipes: [{ ...r0, id: "egg_rice" }] })).toContain("bad_id");
    const dev = { ...p0, id: "dev_milk" };
    const withDev = { ...c, products: [dev], catalog: { ...c.catalog, products: new Map([["dev_milk", { ...c.catalog.products.get(p0.id)!, id: "dev_milk" }]]) } };
    expect(validateContent(withDev)).toContainEqual(expect.objectContaining({ code: "bad_id", id: "dev_milk" }));
    expect(codes({ ...c, products: [{ ...p0, id: "Bad-Id" }] })).toContain("bad_id");
  });

  it("flags duplicate product records", () => {
    expect(codes({ ...c, products: [p0, p0] })).toContain("duplicate_id");
  });

  it("flags duplicate pack sizes within a product", () => {
    const dup = { ...p0, packs: [{ size: 1000, priceCzk: 25 }, { size: 1000, priceCzk: 27 }] };
    expect(validateContent({ ...c, products: [dup] }))
      .toContainEqual(expect.objectContaining({ level: "error", code: "duplicate_pack", id: p0.id }));
    const ok = { ...p0, packs: [{ size: 500, priceCzk: 15 }, { size: 1000, priceCzk: 25 }] };
    expect(codes({ ...c, products: [ok] })).not.toContain("duplicate_pack");
  });

  it("flags duplicate productIds within a recipe", () => {
    const ing = r0.ingredients[0]!;
    const dup = { ...r0, ingredients: [...r0.ingredients, { ...ing, quantity: ing.quantity + 1 }] };
    expect(validateContent({ ...c, recipes: [dup] }))
      .toContainEqual(expect.objectContaining({ level: "error", code: "duplicate_ingredient", id: r0.id }));
    expect(codes(c)).not.toContain("duplicate_ingredient");
  });

  it("flags bad department and pcs without pieceGrams", () => {
    expect(codes({ ...c, products: [{ ...p0, department: "other" as any }] })).toContain("bad_department");
    const egg = c.products.find((p) => p.id === "egg")!;
    const { pieceGrams: _drop, ...noGrams } = egg;
    expect(codes({ ...c, products: [noGrams] })).toContain("pcs_without_piece_grams");
  });

  it("flags out-of-range minutes, servings and steps", () => {
    const step = r0.steps[0]!;
    for (const bad of [{ minutes: 4 }, { minutes: 481 }, { servings: 0 }, { servings: 13 }, { steps: Array(13).fill(step) }]) {
      expect(codes({ ...c, recipes: [{ ...r0, ...bad }] }), JSON.stringify(Object.keys(bad))).toContain("bad_range");
    }
  });
});
