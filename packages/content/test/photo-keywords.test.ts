import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { resolveBlocked, type HouseholdProfile } from "@meal-planner/core";
import { loadContent } from "../src/load";

const CONTENT_DIR = fileURLToPath(new URL("../../../content", import.meta.url));

/** keyword -> allergy group id (ids from content/allergy-groups.json). */
const KEYWORDS: Record<string, string> = {
  shrimp: "crustaceans", prawn: "crustaceans",
  nut: "nuts", almond: "nuts", walnut: "nuts", hazelnut: "nuts", cashew: "nuts", pistachio: "nuts",
  peanut: "peanuts",
  cheese: "milk", cream: "milk", butter: "milk", milk: "milk", yogurt: "milk",
  egg: "eggs",
  fish: "fish", salmon: "fish", tuna: "fish", cod: "fish",
  sesame: "sesame",
  soy: "soy", tofu: "soy",
  mussel: "molluscs", squid: "molluscs",
  wheat: "gluten", bread: "gluten", pasta: "gluten", noodle: "gluten", dumpling: "gluten", flour: "gluten",
};

const profile = (g: string): HouseholdProfile => ({
  adults: 2, children: [], blockedProductIds: [], blockedGroupIds: [g],
  favoriteProductIds: [], dislikedProductIds: [], favoriteRecipeIds: [],
  macroPreference: "balanced", kidMode: false, weeklyBudgetCzk: 1500, cooksPerWeek: 3,
});

/** Whole-word, case-insensitive, optional plural "s"/"es". */
const hits = (text: string, kw: string) => new RegExp(`\\b${kw}(?:e?s)?\\b`, "i").test(text);

describe("allergen keyword heuristic", () => {
  const c = loadContent(CONTENT_DIR);
  const allowed = JSON.parse(readFileSync(`${CONTENT_DIR}/photos/allowed-keywords.json`, "utf8")) as Record<
    string, { keyword: string; reason: string }[]
  >;

  it("map only uses existing allergy groups", () => {
    const ids = new Set(c.allergyGroups.map((g) => g.id));
    for (const g of Object.values(KEYWORDS)) expect(ids.has(g)).toBe(true);
  });

  it("keeps the exception list small and justified", () => {
    const entries = Object.entries(allowed).flatMap(([id, l]) => l.map((e) => ({ id, ...e })));
    expect(entries.length).toBeLessThanOrEqual(10);
    for (const e of entries) {
      expect(c.recipes.some((r) => r.id === e.id)).toBe(true);
      expect(e.reason.trim()).not.toBe("");
    }
  });

  it("no description names an allergen the recipe does not contain", () => {
    const blockedBy = new Map(
      [...new Set(Object.values(KEYWORDS))].map((g) => [g, resolveBlocked(profile(g), c.catalog)]),
    );
    const offenders: string[] = [];
    for (const r of c.recipes) {
      const text = c.photoPrompts[r.id] ?? "";
      for (const [kw, group] of Object.entries(KEYWORDS)) {
        if (!hits(text, kw)) continue;
        if (r.ingredients.some((i) => blockedBy.get(group)!.has(i.productId))) continue;
        if ((allowed[r.id] ?? []).some((e) => e.keyword === kw)) continue;
        offenders.push(`${r.id}: "${kw}" (${group})`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
