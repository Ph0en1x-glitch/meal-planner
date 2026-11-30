import { describe, expect, it } from "vitest";
import { eligibleRecipes, isRecent } from "../src/eligibility";
import { catalog, baseProfile } from "./fixtures";

const WHEAT = ["bread", "pasta", "toast", "wheat"];

describe("eligibleRecipes", () => {
  it("excludes every wheat-containing recipe when wheat is blocked (transitive)", () => {
    const result = eligibleRecipes(catalog, { ...baseProfile(), blockedProductIds: ["wheat"] }, {});
    expect(result.length).toBeGreaterThan(0);
    expect(result.some((r) => r.ingredients.some((i) => WHEAT.includes(i.productId)))).toBe(false);
    const excluded = catalog.recipes.filter((r) => !result.includes(r));
    expect(excluded.map((r) => r.id).sort()).toEqual(
      ["bread_egg", "chicken_pasta", "pasta_tomato", "toast_cheese"],
    );
  });

  it("kidMode keeps only kid-friendly recipes", () => {
    const r = eligibleRecipes(catalog, { ...baseProfile(), kidMode: true }, {});
    expect(r.length).toBeGreaterThan(0);
    expect(r.every((x) => x.kidFriendly)).toBe(true);
  });

  it("occasion keeps only tagged recipes", () => {
    const r = eligibleRecipes(catalog, baseProfile(), { occasion: "movie_night" });
    expect(r.length).toBeGreaterThan(0);
    expect(r.every((x) => x.occasions.includes("movie_night"))).toBe(true);
  });

  it("returns all recipes with no constraints", () => {
    expect(eligibleRecipes(catalog, baseProfile(), {})).toHaveLength(catalog.recipes.length);
  });

  it("disliked products are not an eligibility filter", () => {
    const r = eligibleRecipes(catalog, { ...baseProfile(), dislikedProductIds: ["chicken"] }, {});
    expect(r).toHaveLength(catalog.recipes.length);
  });
});

describe("isRecent", () => {
  const h = (d: string) => [{ recipeId: "r1", cookedOn: d }];
  it("20 days ago is recent", () => expect(isRecent("r1", h("2026-11-10"), "2026-11-30")).toBe(true));
  it("22 days ago is not", () => expect(isRecent("r1", h("2026-11-08"), "2026-11-30")).toBe(false));
  it("exactly 21 days is not recent", () => expect(isRecent("r1", h("2026-11-09"), "2026-11-30")).toBe(false));
  it("same day is recent", () => expect(isRecent("r1", h("2026-11-30"), "2026-11-30")).toBe(true));
  it("future-dated entry counts as recent", () => expect(isRecent("r1", h("2026-12-05"), "2026-11-30")).toBe(true));
  it("other recipes are ignored", () => expect(isRecent("r2", h("2026-11-29"), "2026-11-30")).toBe(false));
  it("any recent entry wins over old ones", () => {
    const hist = [{ recipeId: "r1", cookedOn: "2026-01-01" }, { recipeId: "r1", cookedOn: "2026-11-25" }];
    expect(isRecent("r1", hist, "2026-11-30")).toBe(true);
  });
  it("spans month/year and DST boundaries correctly", () => {
    expect(isRecent("r1", h("2026-03-20"), "2026-04-09")).toBe(true);  // 20 days over DST
    expect(isRecent("r1", h("2026-03-19"), "2026-04-09")).toBe(false); // 21 days
    expect(isRecent("r1", h("2025-12-20"), "2026-01-09")).toBe(true);
  });
  it("empty history is not recent", () => expect(isRecent("r1", [], "2026-11-30")).toBe(false));
  it.each(["", "2026-02-30", "2026-11-30T10:00:00Z", "2026-1-5", "garbage"])(
    "throws on malformed cookedOn %j", (bad) => {
      expect(() => isRecent("r1", h(bad), "2026-11-30")).toThrow(JSON.stringify(bad));
    });
  it.each(["", "2026-02-30", "2026-11-30T10:00:00Z"])("throws on malformed today %j", (bad) => {
    expect(() => isRecent("r1", h("2026-11-10"), bad)).toThrow(/Invalid ISO date/);
    expect(() => isRecent("r1", [], bad)).toThrow(/Invalid ISO date/);
  });
});
