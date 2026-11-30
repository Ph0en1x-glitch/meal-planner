import { describe, expect, it } from "vitest";
import { validateCatalog } from "../src/validate";
import { catalog, prod, recipe, withProducts, withRecipe } from "./fixtures";

const errors = (c = catalog) => validateCatalog(c).filter((i) => i.level === "error");
const codes = (c: Parameters<typeof validateCatalog>[0]) => validateCatalog(c).map((i) => i.code);

describe("validateCatalog", () => {
  it("accepts the fixture catalog", () => {
    expect(errors()).toEqual([]);
  });

  it("flags unknown ingredient products", () => {
    const bad = withRecipe(catalog, recipe([["no_such", 100]], { id: "r_x" }));
    expect(validateCatalog(bad)).toContainEqual(
      expect.objectContaining({ level: "error", code: "unknown_product", id: "r_x" }),
    );
  });

  it("flags unknown components and group members", () => {
    const c = withProducts(catalog, [prod("a", ["ghost"])]);
    expect(validateCatalog(c)).toContainEqual(expect.objectContaining({ code: "unknown_product", id: "a" }));
    const g = { ...catalog, allergyGroups: [{ id: "grp", name: { ru: "a", cs: "a", en: "a" }, productIds: ["ghost"] }] };
    expect(validateCatalog(g)).toContainEqual(expect.objectContaining({ code: "unknown_product", id: "grp" }));
  });

  it("flags macros that disagree with kcal", () => {
    const lying = withProducts(catalog, [{ ...prod("liar"), macros: { protein: 10, fat: 10, carbs: 10, kcal: 900 } }]);
    expect(validateCatalog(lying)).toContainEqual(expect.objectContaining({ code: "macro_mismatch", id: "liar" }));
  });

  it("flags component cycles once per cycle", () => {
    const cyc = withProducts(catalog, [prod("a", ["b"]), prod("b", ["a"])]);
    const found = validateCatalog(cyc).filter((i) => i.code === "component_cycle");
    expect(found).toHaveLength(1);
    expect(found[0]!.id).toBe("a");
  });

  it("accepts a diamond-shaped component DAG", () => {
    const d = withProducts(catalog, [prod("top", ["l", "r"]), prod("l", ["base"]), prod("r", ["base"]), prod("base")]);
    expect(codes(d)).not.toContain("component_cycle");
  });

  it("reports two cycles sharing a node separately", () => {
    const c = withProducts(catalog, [prod("a", ["b", "c"]), prod("b", ["a"]), prod("c", ["a"])]);
    const found = validateCatalog(c).filter((i) => i.code === "component_cycle");
    expect(found).toHaveLength(2);
    expect(found.every((i) => i.id === "a")).toBe(true);
  });

  it("flags duplicate ids", () => {
    const dup = { ...catalog, recipes: [...catalog.recipes, catalog.recipes[0]!] };
    expect(codes(dup)).toContain("duplicate_id");
  });

  it("flags bad numbers", () => {
    const c = withRecipe(catalog, recipe([["rice", 0]], { id: "r_zero", minutes: Number.NaN }));
    const found = validateCatalog(c).filter((i) => i.code === "bad_number" && i.id === "r_zero");
    expect(found.length).toBeGreaterThanOrEqual(2);
    const neg = withProducts(catalog, [{ ...prod("neg"), macros: { protein: -1, fat: 0, carbs: 0, kcal: 0 } }]);
    expect(validateCatalog(neg)).toContainEqual(expect.objectContaining({ code: "bad_number", id: "neg" }));
  });

  it("flags products without packs and bad pack sizes", () => {
    expect(codes(withProducts(catalog, [prod("nopack", [], [])]))).toContain("no_packs");
    expect(codes(withProducts(catalog, [prod("zp", [], [{ size: 0, priceCzk: 5 }])]))).toContain("bad_number");
  });

  it("flags bad locales, step counts and occasions", () => {
    const p = { ...prod("loc"), name: { ru: "a", cs: "", en: "c" } };
    expect(validateCatalog(withProducts(catalog, [p]))).toContainEqual(
      expect.objectContaining({ code: "bad_locale", id: "loc", message: expect.stringContaining("cs") }),
    );
    const one = withRecipe(catalog, { ...recipe([["rice", 100]], { id: "r_one" }), steps: [{ ru: "a", cs: "a", en: "a" }] });
    expect(validateCatalog(one)).toContainEqual(expect.objectContaining({ code: "bad_steps", id: "r_one" }));
    const occ = withRecipe(catalog, recipe([["rice", 100]], { id: "r_occ", occasions: ["party" as never] }));
    expect(validateCatalog(occ)).toContainEqual(expect.objectContaining({ code: "bad_occasion", id: "r_occ" }));
  });

  it("warns on serving kcal and heavy ingredients without erroring", () => {
    const c = withRecipe(catalog, recipe([["walnut", 1000]], { id: "r_heavy", servings: 1 }));
    const issues = validateCatalog(c).filter((i) => i.id === "r_heavy");
    expect(issues.map((i) => i.code).sort()).toEqual(["heavy_ingredient", "serving_kcal"]);
    expect(issues.every((i) => i.level === "warning")).toBe(true);
    const liquid = withRecipe(catalog, recipe([["milk", 700]], { id: "r_milk", servings: 1 }));
    expect(validateCatalog(liquid).some((i) => i.code === "heavy_ingredient")).toBe(false);
  });

  it("sorts errors first, then by code and id", () => {
    const c = withRecipe(
      withProducts(catalog, [prod("zz", ["b2"]), prod("aa", ["b1"])]),
      recipe([["walnut", 1000]], { id: "r_heavy", servings: 1 }),
    );
    const issues = validateCatalog(c);
    const key = (i: { level: string; code: string; id: string }) => [i.level === "error" ? 0 : 1, i.code, i.id] as const;
    const sorted = [...issues].sort((x, y) => {
      const a = key(x), b = key(y);
      return a[0] - b[0] || (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0) || (a[2] < b[2] ? -1 : a[2] > b[2] ? 1 : 0);
    });
    expect(issues).toEqual(sorted);
    expect(issues[0]!.level).toBe("error");
  });
});
