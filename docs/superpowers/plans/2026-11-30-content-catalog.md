# Content Catalog Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A real catalog (~350 Czech-supermarket products, 14 EU allergen groups, ~450 recipes in ru/cs/en) stored as validated JSON in the repo, cross-checked against Open Food Facts, imported into the live Supabase project, replacing the `dev_` seed.

**Architecture:** Content lives as JSON under `content/`. A new workspace `packages/content` loads it, and `validateCatalog` (new, in `packages/core`, pure, reusable later for AI recipes) checks it. Coverage tests run the real planner over the real catalog for several household profiles. A generator turns the JSON into idempotent upsert SQL. The SQL is tested against the local Postgres harness from `packages/backend` and applied to the live project through the Management API. Recipes and products are authored by subagents in batches, strictly from the product list.

**Tech Stack:** JSON content, TypeScript 5, Vitest 2, Node 22 scripts, Supabase Management API, Open Food Facts search API (ODbL).

**Spec:** `docs/superpowers/specs/2026-11-29-meal-planner-design.md` (§2, §5 anti-goals, §8 этап 1, §9 «Контент на старте»). Backend contract: `docs/backend.md`.

## Global Constraints

- **Cuisine mix (target ±5 percentage points of the total):**

  | Cuisine | Share | About |
  |---|---|---|
  | `international` | 45% | ~200 |
  | `slavic` | 30% | ~135 |
  | `czech` | 15% | ~70 |
  | `ukrainian` | 10% | ~45 |

  Total recipes: 430–480.
- **Products:** 300–400. Only items sold at Albert, Lidl, Kaufland, Billa or Penny in Czechia. Slavic staples use their Czech-market form: tvaroh, pohanka, zakysaná smetana, kysané zelí, červená řepa.
- **Localized names and steps:** every name and every step has non-empty `ru`, `cs` and `en`. A dish uses the name it is known by in each language, e.g. «Сырники» / «Tvarohové lívance» / «Syrniki (cottage cheese pancakes)».
- **Units:** g, ml or pcs. Macros are per 100 g (or 100 ml). For `pcs` products the content also gives `pieceGrams`, and the loader converts macros to core's "per 100 base units" (= per 100 pieces), matching the existing dev seed convention.
- **Departments** (fixed enum): `produce`, `dairy`, `meat`, `fish`, `bakery`, `dry`, `canned`, `frozen`, `spices`, `sauces`, `sweets`, `drinks`.
- **Ids:** products `^[a-z][a-z0-9_]{1,40}$` with no `dev_` prefix. Recipes `^r_[a-z0-9_]{2,60}$`. Ids are unique.
- **Prices:** estimated 2026 CZK per pack, source `estimate`. Every product has at least one pack. Pack sizes are integers in the base unit.
- **Allergen groups:** exactly the 14 EU allergens, with ids `gluten`, `crustaceans`, `eggs`, `fish`, `peanuts`, `soy`, `milk`, `nuts`, `celery`, `mustard`, `sesame`, `sulphites`, `lupin`, `molluscs`. Composite products list their components so blocking propagates.
- **Recipe metadata:** `mealTypes` ⊆ {`breakfast`, `lunch`, `dinner`, `snack`, `dessert`} (non-empty); `cuisine` ∈ {`international`, `slavic`, `czech`, `ukrainian`}; occasions from the core list; `steps` 2–12; `minutes` 5–480; `servings` 1–12.
- **Open Food Facts:** data is ODbL. Attribution «Data from Open Food Facts (ODbL)» goes in `docs/content.md`, and the app must show it (noted for Plan 4). Only numbers and OFF product codes are cached, never OFF text.
- **Never delete catalog rows referenced by user plans.** The importer reports them and skips them (`--purge-dev-plans` is an explicit escape hatch for `dev_` rows only).

## Review Focus

1. A family with `gluten` + `milk` blocked, kid mode, 7 cooks/week → plan with 7 slots, no `not_enough_recipes`. (Task 8)
2. Weekly budget 1500 CZK for 2 adults + 2 kids, 7 cooks → plan within budget (`overBudgetCzk = 0`). (Task 8)
3. A recipe whose ingredient id is misspelled, or whose kcal disagrees with its macros → `validateCatalog` error naming the recipe/product. (Task 1)
4. Re-running the import → no changes and no errors; a `dev_` recipe still referenced by a plan → reported and skipped, never deleted. (Task 9)
5. Each occasion (incl. `movie_night`, `breakfast_in_bed`) has ≥ 10 recipes, and each has ≥ 3 that are gluten-free. (Task 8)

---

## File Structure

```
content/
  products/<department>.json      # Product content records, one file per department
  allergy-groups.json             # 14 groups
  recipes/<cuisine>-<nn>.json     # recipe batches (≤ 50 per file)
  off-cache.json                  # OFF lookups: { [productId]: { code, per100: {protein,fat,carbs,kcal} } | null }
packages/core/src/validate.ts     # validateCatalog
packages/content/
  package.json  tsconfig.json  vitest.config.ts
  src/types.ts     # content record types
  src/load.ts      # loadContent(dir) → { products, recipes, allergyGroups, catalog }
  src/sql.ts       # buildImportSql(content) → string[] (ordered chunks)
  src/coverage.ts  # coverageReport(content) → stats
  test/*.test.ts
scripts/off-check.mjs        # OFF cross-check → content/off-report.md
scripts/import-catalog.mjs   # apply buildImportSql chunks via Management API
supabase/migrations/0005_recipe_meta.sql
docs/content.md
```

---

### Task 1: validateCatalog, content package, loader, recipe metadata migration

**Files:** Create `packages/core/src/validate.ts` (+ export from `src/index.ts`), `packages/core/test/validate.test.ts`, `packages/content/{package.json,tsconfig.json,vitest.config.ts,src/types.ts,src/load.ts}`, `packages/content/test/load.test.ts` with tiny fixtures under `packages/content/test/fixtures/`, `supabase/migrations/0005_recipe_meta.sql`, plus a backend schema test for it.

**Interfaces — Produces:**
```ts
// core/src/validate.ts
export interface CatalogIssue { level: "error" | "warning"; code: string; id: string; message: string }
export function validateCatalog(catalog: Catalog): CatalogIssue[]
// content/src/types.ts
export type Department = "produce"|"dairy"|"meat"|"fish"|"bakery"|"dry"|"canned"|"frozen"|"spices"|"sauces"|"sweets"|"drinks";
export type Cuisine = "international"|"slavic"|"czech"|"ukrainian";
export type MealType = "breakfast"|"lunch"|"dinner"|"snack"|"dessert";
export interface ProductRecord { id: string; name: LocalizedText; unit: BaseUnit; department: Department;
  per100: Macros; pieceGrams?: number; packs: PackOption[]; components?: string[] }
export interface RecipeRecord extends Omit<Recipe, "id"> { id: string; cuisine: Cuisine; mealTypes: MealType[] }
export interface Content { products: ProductRecord[]; recipes: RecipeRecord[]; allergyGroups: AllergyGroup[]; catalog: Catalog }
// content/src/load.ts
export function loadContent(dir: string): Content   // reads products/*.json, allergy-groups.json, recipes/*.json
export function validateContent(c: Content): CatalogIssue[]  // validateCatalog + content-only rules
```
`validateCatalog` errors (code → rule):
- `duplicate_id`
- `unknown_product`: recipe ingredient, component or group member that is not in the catalog
- `bad_number`: non-finite, negative, or zero where it must be > 0
- `no_packs`
- `bad_locale`: empty or missing ru/cs/en
- `bad_steps`: fewer than 2
- `bad_occasion`
- `macro_mismatch`: |kcal − (4p + 4c + 9f)| > max(20, 15% of kcal), per 100 base units scaled back to 100 g for pcs via the stored value
- `component_cycle`

Warnings:
- `serving_kcal`: per-serving kcal outside 120–1500
- `heavy_ingredient`: a single non-liquid ingredient over 600 g per serving

`validateContent` adds these errors:
- `bad_id` (patterns)
- `bad_department`
- `bad_cuisine`
- `bad_meal_type`
- `pcs_without_piece_grams`
- `bad_range` (minutes, servings, steps count per Global Constraints)

`loadContent` converts `pcs` macros: `per100 × pieceGrams` → per 100 pieces.

**Migration `0005_recipe_meta.sql`:**
- `alter table public.recipes add column meal_types text[] not null default '{}' check (meal_types <@ array['breakfast','lunch','dinner','snack','dessert'])`
- `add column cuisine text check (cuisine in ('international','slavic','czech','ukrainian'))`

Existing grants and RLS already cover new columns, since select is table-level. The backend loaders ignore these columns.

- [ ] **Step 1: Failing tests**
```ts
// core validate.test.ts — uses core test fixtures
expect(validateCatalog(catalog).filter(i => i.level === "error")).toEqual([]);
const bad = withRecipe(catalog, recipe([["no_such", 100]], { id: "r_x" }));
expect(validateCatalog(bad)).toContainEqual(expect.objectContaining({ level: "error", code: "unknown_product", id: "r_x" }));
const lying = withProducts(catalog, [{ ...prod("liar"), macros: { protein: 10, fat: 10, carbs: 10, kcal: 900 } }]);
expect(validateCatalog(lying)).toContainEqual(expect.objectContaining({ code: "macro_mismatch", id: "liar" }));
const cyc = withProducts(catalog, [prod("a", ["b"]), prod("b", ["a"])]);
expect(validateCatalog(cyc).some(i => i.code === "component_cycle")).toBe(true);
// content load.test.ts — fixtures dir with 3 products (one pcs with pieceGrams 60), 1 group, 2 recipes
const c = loadContent(fixturesDir);
expect(c.catalog.products.get("egg")!.macros.protein).toBeCloseTo(13 * 60);   // per100 13 g × 60 g/pc
expect(validateContent(c).filter(i => i.level === "error")).toEqual([]);
expect(validateContent({ ...c, recipes: [{ ...c.recipes[0]!, cuisine: "french" as any }] }))
  .toContainEqual(expect.objectContaining({ code: "bad_cuisine" }));
```
Backend: a schema test asserting `meal_types` rejects `{'brunch'}` with constraint `recipes_meal_types_check`, and `cuisine` rejects `'french'`.
- [ ] **Step 2: Run** `npm test -w packages/core`, `npm test -w packages/content` and `npm test -w packages/backend`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** all three suites and typechecks. Expected: PASS.
- [ ] **Step 5: Commit** `feat(content): catalog validator, content loader, recipe metadata migration`

---

### Task 2: Products and allergen groups

**Files:** Create `content/products/*.json` (one file per department) and `content/allergy-groups.json`. Create `packages/content/test/catalog.test.ts`, which loads the real `content/` dir.

**Interfaces — Consumes:** Task 1 types and validators.
- **Coverage requirements:**
  - 300–400 products across all 12 departments.
  - Staples for all four cuisines (pasta, rice, couscous, tortillas, curry paste, coconut milk, soy sauce, tvaroh, pohanka, kysané zelí, červená řepa, knedlíky ingredients, dill, sour cream, salo-free Ukrainian staples, etc.).
  - Composite products with `components`: bread, pasta, mayonnaise, pesto, ketchup, sausages, cream cheese, chocolate, etc.
- **Data rules:**
  - Realistic pack sizes and 2026 prices.
  - Macros per 100 g from standard nutrition tables, consistent with `macro_mismatch`.
- **Allergen groups:** each group's `productIds` lists the base products that contain the allergen. Composites are reached through `components`, but a composite whose allergen comes from an ingredient not in the catalog (e.g. mustard in mayonnaise) is listed directly.

- [ ] **Step 1: Failing test**
```ts
const c = loadContent(CONTENT_DIR);
expect(validateContent({ ...c, recipes: [] }).filter(i => i.level === "error")).toEqual([]);
expect(c.products.length).toBeGreaterThanOrEqual(300); expect(c.products.length).toBeLessThanOrEqual(400);
expect(new Set(c.products.map(p => p.department)).size).toBe(12);
expect(c.allergyGroups.map(g => g.id).sort()).toEqual([...EU14].sort());
for (const g of c.allergyGroups) expect(g.productIds.length).toBeGreaterThan(0);
// blocking milk blocks a composite containing it
expect(resolveBlocked({ ...profileBlocking(["milk"]) }, c.catalog).has("butter")).toBe(true);
```
(`recipes: []` here because recipes come later. `EU14` is the Global Constraints list.)
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Author the content.** Write JSON by department; re-run the test after each file.
- [ ] **Step 4: Run** the content suite. Expected: PASS, no errors. Warnings listed in the report.
- [ ] **Step 5: Commit** `feat(content): Czech supermarket product catalog and EU allergen groups`

---

### Task 3: Open Food Facts cross-check

**Files:** Create `scripts/off-check.mjs`, `content/off-cache.json`, `content/off-report.md`. Modify `content/products/*.json` (fixes). Create `docs/content.md` (attribution, how to run).

**Interfaces:** `off-check.mjs`:
- For each product without a cache entry, query `https://world.openfoodfacts.org/cgi/search.pl?search_terms=<cs name>&countries_tags_en=czech-republic&json=1&page_size=5&fields=code,product_name,nutriments`.
- Use a descriptive `User-Agent: meal-planner-catalog-check/1.0` (generic, no personal data).
- Throttle to ≤ 10 requests/minute (the OFF search limit).
- Take the median of the matches' `*_100g` values.
- Cache `{code, per100}`, or `null` for no match.
- Resumable from the cache.
- Write `off-report.md`, listing products whose kcal differs > 25% or protein/fat/carbs differ > 5 g/100 g, plus unmatched ones.
- Base and plain products only. Skip composites, where brand variance is huge, and mark them skipped.

- [ ] **Step 1: Network** — the controller asks the user to allow `world.openfoodfacts.org` before this task.
- [ ] **Step 2: Run** `node scripts/off-check.mjs` until the cache covers all non-composite products (it can take ~40 min; run it in the background).
- [ ] **Step 3: Fix flagged products.**
  - For each flagged product, decide: a wrong OFF match means keep ours and note why in the report; an error on our side means correct `per100` from the OFF median.
  - Re-run validation.
  - Everything in the report is resolved or annotated.
- [ ] **Step 4: Run** the content suite. Expected: PASS.
- [ ] **Step 5: Commit** `feat(content): cross-check product nutrition with Open Food Facts`

---

### Tasks 4–7: Recipe batches

Each task creates `content/recipes/<cuisine>-<nn>.json` files (≤ 50 recipes per file). It may add a few missing products, with packs and macros and passing validation, in the right department file; the task reports which ones.

| Task | Cuisine | Recipes | Must include |
|---|---|---|---|
| 4 | `international` | 100 | pasta, risotto, curries, stir-fries, tacos/burritos, bowls, soups, salads, oven bakes; ≥ 20 breakfasts/snacks; ≥ 30 recipes ≤ 30 min |
| 5 | `international` | 100 | different dishes from Task 4 (read its files first); desserts, kids' favourites, party food for birthday/kids_party/guests/movie_night, romantic dinners |
| 6 | `slavic` | 135 | borscht, pelmeni, vareniki, syrniki, buckwheat dishes, golubtsy, draniki, olivier, solyanka, blini, kasha breakfasts, kotlety, vinegret, okroshka, pirozhki |
| 7 | `czech` 70 + `ukrainian` 45 | 115 | svíčková, guláš, smažený sýr, bramboračka, knedlíky dishes, kulajda, řízek, ovocné knedlíky; Ukrainian borshch, varenyky, deruny, banosh, pampushky, kapusniak, syrnyky (distinct from Task 6 versions in name and method) |

**Rules for every batch:**
- Ingredients come only from `content/products`.
- Quantities are in base units for the stated `servings`.
- Steps are concrete (temperatures, times) in all three languages, natural in each, and not machine-literal.
- `kidFriendly` is true only for mild dishes.
- Occasions are tagged where they fit.
- `mealTypes` and `cuisine` are set.
- No two recipes share a name in any language.

**Test per task:**
- The content suite (`validateContent` over everything, zero errors).
- The new files' recipe count equals the task's number (±5).
- Their `cuisine` matches.
- No duplicate names across the whole catalog: a test in `catalog.test.ts`, added in Task 4.

- [ ] **Step 1: Read** the existing products and recipes. Add the duplicate-name test (Task 4 only).
- [ ] **Step 2: Author** the batch file by file, running the content suite after each file.
- [ ] **Step 3: Run** the content suite. Expected: PASS, 0 errors. Review the warnings, and fix any `serving_kcal` warning that is a mistake.
- [ ] **Step 4: Commit** `feat(content): <cuisine> recipes batch <n>`

---

### Task 8: Coverage, planner simulations, top-up

**Files:** Create `packages/content/src/coverage.ts` and `packages/content/test/coverage.test.ts`. Add top-up recipe files if thresholds fail.

**Interfaces — Produces:**
```ts
export interface CoverageReport { total: number; byCuisine: Record<Cuisine, number>; kidFriendly: number;
  byOccasion: Record<Occasion, number>; byMealType: Record<MealType, number>; quick: number /* ≤30 min */;
  freeOf: Record<string /* allergen group id */, number>; highProtein: number; lowCarb: number; lowFat: number }
export function coverageReport(c: Content): CoverageReport
```
- `freeOf[g]` counts recipes containing no product blocked by group `g` (via `resolveBlocked`).
- `highProtein`: protein energy share ≥ 30%. `lowCarb`: carbs share ≤ 25%. `lowFat`: fat share ≤ 20% (per serving, via `macrosPerServing`).

- [ ] **Step 1: Failing tests**
```ts
const r = coverageReport(c);
expect(r.total).toBeGreaterThanOrEqual(430); expect(r.total).toBeLessThanOrEqual(480);
for (const [k, share] of Object.entries({ international: .45, slavic: .30, czech: .15, ukrainian: .10 }))
  expect(Math.abs(r.byCuisine[k as Cuisine] / r.total - share)).toBeLessThanOrEqual(0.05);
expect(r.kidFriendly).toBeGreaterThanOrEqual(90);
for (const o of OCCASIONS) expect(r.byOccasion[o]).toBeGreaterThanOrEqual(10);
expect(r.byMealType.breakfast).toBeGreaterThanOrEqual(45);
expect(r.quick).toBeGreaterThanOrEqual(80);
for (const g of ["gluten", "milk", "eggs", "nuts", "fish", "soy"]) expect(r.freeOf[g]).toBeGreaterThanOrEqual(100);
expect(r.highProtein).toBeGreaterThanOrEqual(50); expect(r.lowCarb).toBeGreaterThanOrEqual(50); expect(r.lowFat).toBeGreaterThanOrEqual(50);
// occasions survive a gluten allergy
for (const o of OCCASIONS) expect(glutenFreeWithOccasion(c, o)).toBeGreaterThanOrEqual(3);
// planner simulations on the real catalog (rng = () => 0.5, today "2026-12-07", no history)
expect(plan(c, { adults: 2, children: ["3-7", "8-12"], kidMode: true, blockedGroupIds: ["gluten", "milk"], cooksPerWeek: 7, weeklyBudgetCzk: 2500 }).warnings).not.toContain("not_enough_recipes");
const budget = plan(c, { adults: 2, children: ["3-7", "8-12"], cooksPerWeek: 7, weeklyBudgetCzk: 1500 });
expect(budget.slots).toHaveLength(7); expect(budget.overBudgetCzk).toBe(0);
for (const pref of ["high_protein", "low_carb", "low_fat"]) expect(plan(c, { macroPreference: pref, cooksPerWeek: 7 }).slots).toHaveLength(7);
```
(`plan(c, partialProfile)` is a test helper over core `generatePlan` with defaults adults 1, budget 1500, cooks 3.)
- [ ] **Step 2: Run.** Expected: FAIL on any unmet threshold. Print the report.
- [ ] **Step 3: Top up.** Add recipes (`content/recipes/<cuisine>-topup-<nn>.json`, keeping the cuisine shares in range) and fix tags until every assertion passes. If the 1500 CZK case fails, add cheap family dishes rather than lowering prices.
- [ ] **Step 4: Run** the content, core and backend suites. Expected: PASS.
- [ ] **Step 5: Commit** `feat(content): coverage tests, planner simulations and top-up recipes`

---

### Task 9: Import into Supabase

**Files:** Create `packages/content/src/sql.ts`, `packages/content/test/sql.test.ts` (uses the backend PG harness as `globalSetup`), `scripts/import-catalog.mjs`, and a root script `catalog:import`. Update `docs/content.md` and `docs/backend.md` (the `--seed` flag is dev-only now).

**Interfaces — Produces:** `buildImportSql(c: Content, opts?: { purgeDevPlans?: boolean }): string[]` returns ordered chunks. Each chunk is one transaction (`begin; …; commit;`) of ≤ 300 KB:
1. Products: upsert `name, unit, department, protein, fat, carbs, kcal` (`on conflict (id) do update`). Replace the product's `estimate` packs and its components.
2. Allergy groups: upsert, then replace members.
3. Recipes in chunks of ≤ 100: upsert all columns incl. `meal_types` and `cuisine`, then replace ingredients.
4. Cleanup:
   - delete `dev_` rows and catalog rows absent from content, only where unreferenced by `plan_slots`, `shopping_list_items` or `pantry_items`;
   - `raise notice` the skipped ids (with `purgeDevPlans`, first delete plans and pantry rows that reference `dev_` rows);
   - delete orphan `estimate` packs.

`import-catalog.mjs`:
- Loads `content/` and refuses to run if `validateContent` has errors.
- Applies the chunks via `runSql` in order.
- Prints the per-chunk results and the final catalog counts (`select count(*)` of products and recipes, plus remaining `dev_` ids).

- [ ] **Step 1: Failing tests** (local PG):
```ts
for (const chunk of buildImportSql(c)) await sql.unsafe(chunk);
expect((await sql`select count(*)::int n from recipes where id like 'r\_%'`)[0].n).toBe(c.recipes.length);
expect((await sql`select meal_types, cuisine from recipes where id = ${c.recipes[0]!.id}`)[0])
  .toEqual({ meal_types: c.recipes[0]!.mealTypes, cuisine: c.recipes[0]!.cuisine });
// idempotent
const before = await snapshot(sql); for (const chunk of buildImportSql(c)) await sql.unsafe(chunk);
expect(await snapshot(sql)).toEqual(before);
// referenced dev_ recipe is kept, unreferenced dev_ rows are removed
// (seed dev rows, make a plan referencing one dev_ recipe, import) →
expect(await sql`select id from recipes where id like 'dev\_%'`).toEqual([{ id: referencedDevRecipe }]);
// loadCatalog over the imported DB passes validateCatalog with zero errors
```
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** all suites. Expected: PASS.
- [ ] **Step 5: Deploy.**
  1. `npm run db:migrate` applies 0005.
  2. `npm run catalog:import` (without purge) prints the counts.
  3. `npm run smoke` must pass.
  4. Report the remaining `dev_` ids. If any are referenced only by the smoke user's leftovers, rerun with `--purge-dev-plans` (the project has no real users yet; say so in the report).
- [ ] **Step 6: Commit** `feat(content): catalog import and live deployment`
