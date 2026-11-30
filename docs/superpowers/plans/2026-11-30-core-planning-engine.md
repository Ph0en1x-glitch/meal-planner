# Core Planning Engine Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A pure TypeScript library that turns a household profile, a product/recipe catalog and a pantry into a weekly plan, a pack-rounded shopping list and a cost-vs-budget result.

**Architecture:** `packages/core` in a new monorepo `/home/user/meal-planner`. No I/O, no database, no randomness except an injected RNG — so the same code later runs in a Supabase Edge Function (Deno) and offline in the Expo app. Plan 1 of 4 (next: server/DB, content, mobile app).

**Tech Stack:** Node 22, TypeScript 5 (strict, ESM), Vitest.

**Spec:** `/home/user/docs/superpowers/specs/2026-11-29-meal-planner-design.md` (§2, §3, §7 «Подбор плана», «Бюджет»). Task 1 copies it into the repo as `docs/superpowers/specs/2026-11-29-meal-planner-design.md`.

## Global Constraints

- Currency CZK; all quantities in a product's **base unit**: `"g" | "ml" | "pcs"`. Recipe ingredient quantities are in the product's base unit — no unit conversion in core.
- Locales: `"ru" | "cs" | "en"`; every user-visible text field is `LocalizedText = Record<Locale, string>`.
- A recipe containing a blocked product — directly or inside a composite product, transitively — must never appear in any plan output (anti-goal #1).
- No repeat of a recipe for the same household within **21 days**; no duplicate recipe within one week.
- Budget is a soft target: never fail because of it; report `overBudgetCzk`.
- Cost counts **whole packs** bought; surplus becomes `leftovers` (pantry for next plan).
- Serving factors by member (Claude's call, spec §2 age groups): adult `1`, child `13+` `1`, `8-12` `0.75`, `3-7` `0.5`, `under3` `0.25`.
- Pure functions only; randomness only via a passed `rng: () => number`.

## Review Focus

1. Allergies leave fewer eligible recipes than `cooksPerWeek` → plan returns fewer slots plus `warnings: ["not_enough_recipes"]`, never a blocked recipe. (Task 5)
2. Composite product cycle in data (A contains B contains A) → resolution terminates and blocks both. (Task 1)
3. Pantry quantity exceeds need → item dropped from the list, the unused pantry stays in leftovers, never negative quantities. (Task 3)
4. All 21-day history makes the pool too small → recent recipes are allowed again rather than returning an empty plan, with `warnings: ["repeats_allowed"]`. (Task 5)
5. Product without any pack option → shopping item with `packs: []`, `costCzk: 0` and `warnings: ["missing_price"]` rather than a crash or NaN total. (Task 3)

---

## File Structure

```
meal-planner/
  package.json            # workspaces: ["packages/*"]
  docs/superpowers/specs/2026-11-29-meal-planner-design.md
  packages/core/
    package.json  tsconfig.json  vitest.config.ts
    src/types.ts          # all shared types
    src/allergy.ts        # blocked-product resolution, recipe safety
    src/portions.ts       # household servings, recipe scaling
    src/macros.ts         # macros per serving, fit score
    src/shopping.ts       # aggregation, pantry, packs, cost, leftovers
    src/eligibility.ts    # hard filters
    src/scoring.ts        # soft scoring
    src/planner.ts        # generatePlan, replaceSlot
    src/index.ts          # re-exports
    test/fixtures.ts      # small shared catalog for tests
    test/*.test.ts
```

---

### Task 1: Repo, types, allergy resolution

**Files:**
- Create: `meal-planner/package.json`, `packages/core/{package.json,tsconfig.json,vitest.config.ts}`, `src/types.ts`, `src/allergy.ts`, `src/index.ts`, `test/fixtures.ts`, `test/allergy.test.ts`
- Copy spec into `meal-planner/docs/superpowers/specs/`

**Interfaces — Produces (`src/types.ts`):**
```ts
export type Locale = "ru" | "cs" | "en";
export type LocalizedText = Record<Locale, string>;
export type BaseUnit = "g" | "ml" | "pcs";
export type ProductId = string; export type RecipeId = string;
export interface Macros { protein: number; fat: number; carbs: number; kcal: number } // per 100 base units
export interface PackOption { size: number; priceCzk: number }               // size in base unit
export interface Product { id: ProductId; name: LocalizedText; unit: BaseUnit; department: string;
  macros: Macros; packs: PackOption[]; components: ProductId[] }           // components: what a composite product contains
export interface AllergyGroup { id: string; name: LocalizedText; productIds: ProductId[] }
export interface RecipeIngredient { productId: ProductId; quantity: number }  // for recipe.servings
export type Occasion = "birthday" | "guests" | "holiday" | "kids_party" | "romantic_dinner"
  | "movie_night" | "picnic" | "breakfast_in_bed";
export interface Recipe { id: RecipeId; name: LocalizedText; steps: LocalizedText[]; minutes: number;
  servings: number; ingredients: RecipeIngredient[]; kidFriendly: boolean; occasions: Occasion[] }
export type AgeGroup = "under3" | "3-7" | "8-12" | "13+";
export type MacroPreference = "balanced" | "high_protein" | "low_fat" | "low_carb";
export interface HouseholdProfile { adults: number; children: AgeGroup[]; blockedProductIds: ProductId[];
  blockedGroupIds: string[]; favoriteProductIds: ProductId[]; dislikedProductIds: ProductId[];
  favoriteRecipeIds: RecipeId[]; macroPreference: MacroPreference; kidMode: boolean;
  weeklyBudgetCzk: number; cooksPerWeek: number }
export interface PantryItem { productId: ProductId; quantity: number }
export interface Catalog { products: Map<ProductId, Product>; recipes: Recipe[]; allergyGroups: AllergyGroup[] }
```

**Produces (`src/allergy.ts`):**
- `resolveBlocked(profile: HouseholdProfile, catalog: Catalog): Set<ProductId>` — explicit ids ∪ group members ∪ every product whose `components` (transitively) include a blocked id.
- `isRecipeSafe(recipe: Recipe, blocked: Set<ProductId>): boolean`

- [ ] **Step 1: Scaffold** — `git init`, root `package.json` (`"private": true, "workspaces": ["packages/*"]`), core package (`"type": "module"`, scripts `test: vitest run`, `typecheck: tsc --noEmit`), devDeps `typescript@5 vitest@2`, `tsconfig` strict + `moduleResolution: "bundler"`. Copy spec. `.gitignore` with `node_modules`.
- [ ] **Step 2: Fixtures** — `test/fixtures.ts` exports `catalog` with at least: `wheat`, `bread` (components `["wheat"]`), `toast` (components `["bread"]`), `walnut`, `hazelnut`, `milk`, `chicken`, `rice`, `tomato`, `pasta` (components `["wheat"]`), group `nuts` = `[walnut, hazelnut]`; plus a `baseProfile()` factory (2 adults, no children, nothing blocked, budget 1500, cooksPerWeek 3).
- [ ] **Step 3: Write failing tests** (`test/allergy.test.ts`)
```ts
it("blocks products that contain a blocked product transitively", () => {
  const b = resolveBlocked({ ...baseProfile(), blockedProductIds: ["wheat"] }, catalog);
  expect([...b].sort()).toEqual(["bread", "pasta", "toast", "wheat"]);
});
it("expands allergy groups", () => {
  const b = resolveBlocked({ ...baseProfile(), blockedGroupIds: ["nuts"] }, catalog);
  expect(b.has("walnut") && b.has("hazelnut")).toBe(true);
});
it("terminates on component cycles and blocks the whole cycle", () => {
  const c = withProducts(catalog, [prod("a", ["b"]), prod("b", ["a"])]);
  expect(resolveBlocked({ ...baseProfile(), blockedProductIds: ["a"] }, c).has("b")).toBe(true);
});
it("rejects a recipe with a blocked ingredient", () => {
  expect(isRecipeSafe(recipe([["toast", 100]]), new Set(["toast"]))).toBe(false);
  expect(isRecipeSafe(recipe([["rice", 100]]), new Set(["toast"]))).toBe(true);
});
```
(`withProducts`, `prod`, `recipe` are small helpers in fixtures.)
- [ ] **Step 4: Run** `npm test -w packages/core` — Expected: FAIL (module not found).
- [ ] **Step 5: Implement** `resolveBlocked` (fixpoint loop over products until no new blocked id is added — handles cycles), `isRecipeSafe`.
- [ ] **Step 6: Run** tests and `npm run typecheck -w packages/core` — Expected: PASS, no type errors.
- [ ] **Step 7: Commit** `feat(core): types and allergy resolution`

---

### Task 2: Portions and macros

**Files:** Create `src/portions.ts`, `src/macros.ts`, `test/portions.test.ts`, `test/macros.test.ts`

**Interfaces — Consumes:** types from Task 1. **Produces:**
- `householdServings(profile: HouseholdProfile): number` — sum of serving factors (Global Constraints).
- `scaleIngredients(recipe: Recipe, servings: number): RecipeIngredient[]` — `quantity * servings / recipe.servings`; `pcs` rounded up to integer, `g`/`ml` rounded to 1 decimal.
- `macrosPerServing(recipe: Recipe, products: Map<ProductId, Product>): Macros`
- `macroFit(m: Macros, pref: MacroPreference): number` in `[0, 1]`.

- [ ] **Step 1: Failing tests**
```ts
expect(householdServings({ ...baseProfile(), adults: 2, children: ["3-7", "8-12"] })).toBe(3.25);
expect(scaleIngredients(recipe([["rice", 200]], { servings: 2 }), 3)).toEqual([{ productId: "rice", quantity: 300 }]);
expect(scaleIngredients(recipe([["egg", 3]], { servings: 2 }), 3.25)[0].quantity).toBe(5); // pcs rounds up
// chicken fixture macros: protein 23, fat 2, carbs 0, kcal 110 per 100 g
expect(macrosPerServing(recipe([["chicken", 400]], { servings: 2 }), catalog.products).protein).toBe(46);
expect(macroFit({ protein: 40, fat: 10, carbs: 20, kcal: 330 }, "high_protein"))
  .toBeGreaterThan(macroFit({ protein: 10, fat: 10, carbs: 60, kcal: 370 }, "high_protein"));
```
Add an `egg` product (`pcs`) to fixtures.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement.** `macroFit` uses energy share of each macro (protein·4, fat·9, carbs·4 over their sum) against targets — balanced `{p:.25,f:.30,c:.45}`, high_protein `{p:.35,f:.30,c:.35}`, low_fat `{p:.30,f:.20,c:.50}`, low_carb `{p:.30,f:.45,c:.25}` — score `1 - sum(|share - target|)/2`, clamped to `[0,1]`.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat(core): portions and macros`

---

### Task 3: Shopping list

**Files:** Create `src/shopping.ts`, `test/shopping.test.ts`

**Interfaces — Consumes:** `RecipeIngredient`, `PantryItem`, `Product`. **Produces:**
```ts
export interface ChosenPack { size: number; count: number; priceCzk: number }
export interface ShoppingItem { productId: ProductId; department: string; needed: number;
  packs: ChosenPack[]; costCzk: number; checked: boolean }
export interface ShoppingResult { items: ShoppingItem[]; totalCzk: number;
  leftovers: PantryItem[]; warnings: ("missing_price")[] }
export function buildShoppingList(ingredients: RecipeIngredient[], pantry: PantryItem[],
  products: Map<ProductId, Product>): ShoppingResult
```

- [ ] **Step 1: Failing tests**
```ts
it("sums the same product across recipes and subtracts pantry", () => {
  const r = buildShoppingList([{productId:"rice",quantity:300},{productId:"rice",quantity:400}],
    [{productId:"rice",quantity:200}], catalog.products);
  expect(r.items[0].needed).toBe(500);
});
it("rounds to whole packs choosing the cheapest covering option", () => {
  // milk packs: {size:1000, priceCzk:25}, {size:500, priceCzk:16}
  const r = buildShoppingList([{productId:"milk",quantity:730}], [], catalog.products);
  expect(r.items[0].packs).toEqual([{ size: 1000, count: 1, priceCzk: 25 }]);
  expect(r.totalCzk).toBe(25);
  expect(r.leftovers).toContainEqual({ productId: "milk", quantity: 270 });
});
it("drops items fully covered by pantry and keeps the unused pantry as leftovers", () => {
  const r = buildShoppingList([{productId:"rice",quantity:100}], [{productId:"rice",quantity:500}], catalog.products);
  expect(r.items).toEqual([]);
  expect(r.leftovers).toContainEqual({ productId: "rice", quantity: 400 });
});
it("does not crash on a product without packs", () => {
  const r = buildShoppingList([{productId:"noprice",quantity:50}], [], withProducts(catalog,[prod("noprice",[],[])]).products);
  expect(r.items[0]).toMatchObject({ packs: [], costCzk: 0 });
  expect(r.warnings).toEqual(["missing_price"]);
});
```
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement.** Pack choice: minimum-cost combination of pack sizes whose total ≥ need (unbounded knapsack over pack options, need ≤ a few thousand units — DP over `ceil(need / gcd)` is fine; tie → smaller surplus). Items sorted by `department`, then product id. Pantry items not used by any recipe pass through to `leftovers` unchanged.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat(core): shopping list with packs, pantry and leftovers`

---

### Task 4: Eligibility and scoring

**Files:** Create `src/eligibility.ts`, `src/scoring.ts`, `test/eligibility.test.ts`, `test/scoring.test.ts`

**Interfaces — Consumes:** `resolveBlocked`, `isRecipeSafe` (Task 1), `macrosPerServing`, `macroFit` (Task 2). **Produces:**
```ts
export interface HistoryEntry { recipeId: RecipeId; cookedOn: string } // ISO date
export function eligibleRecipes(catalog: Catalog, profile: HouseholdProfile,
  opts: { occasion?: Occasion }): Recipe[]           // safe ∧ (kidMode ⇒ kidFriendly) ∧ (occasion ⇒ tagged)
export function isRecent(recipeId: RecipeId, history: HistoryEntry[], today: string): boolean // within 21 days
export function scoreRecipe(recipe: Recipe, ctx: { profile: HouseholdProfile; pantry: PantryItem[];
  products: Map<ProductId, Product> }): number
```
Score (Claude's call): `+2` favorite recipe, `+1` per favorite product used, `−2` per disliked product, `+1.5 × share of ingredients covered by pantry`, `+2 × macroFit`.

- [ ] **Step 1: Failing tests**
```ts
expect(eligibleRecipes(catalog, { ...baseProfile(), blockedProductIds: ["wheat"] }, {})
  .some(r => r.ingredients.some(i => ["bread","pasta","toast","wheat"].includes(i.productId)))).toBe(false);
expect(eligibleRecipes(catalog, { ...baseProfile(), kidMode: true }, {}).every(r => r.kidFriendly)).toBe(true);
expect(eligibleRecipes(catalog, baseProfile(), { occasion: "movie_night" }).every(r => r.occasions.includes("movie_night"))).toBe(true);
expect(isRecent("r1", [{ recipeId: "r1", cookedOn: "2026-11-10" }], "2026-11-30")).toBe(true);  // 20 days
expect(isRecent("r1", [{ recipeId: "r1", cookedOn: "2026-11-08" }], "2026-11-30")).toBe(false); // 22 days
// favorite product raises score
expect(scoreRecipe(chickenRice, { profile: { ...baseProfile(), favoriteProductIds: ["chicken"] }, pantry: [], products }))
  .toBeGreaterThan(scoreRecipe(chickenRice, { profile: baseProfile(), pantry: [], products }));
```
Fixtures export `products = catalog.products` and a named recipe `chickenRice` (chicken + rice). Fixtures need ≥ 8 recipes covering: wheat-based, nut-based, kid-friendly, `movie_night`, `romantic_dinner`, cheap and expensive variants.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat(core): eligibility filters and scoring`

---

### Task 5: generatePlan with budget swaps

**Files:** Create `src/planner.ts`, `test/planner.test.ts`; Modify `src/index.ts` (re-export everything public).

**Interfaces — Consumes:** Tasks 1–4. **Produces:**
```ts
export interface PlanInput { catalog: Catalog; profile: HouseholdProfile; pantry: PantryItem[];
  history: HistoryEntry[]; today: string; occasions: { slot: number; occasion: Occasion }[];
  rng: () => number }
export interface PlanSlot { recipeId: RecipeId; occasion?: Occasion; ingredients: RecipeIngredient[] } // scaled
export type PlanWarning = "not_enough_recipes" | "repeats_allowed" | "missing_price";
export interface PlanResult { slots: PlanSlot[]; shopping: ShoppingResult;
  overBudgetCzk: number; warnings: PlanWarning[] }
export function generatePlan(input: PlanInput): PlanResult
```

Algorithm (not determined by the tests):
1. For each slot `0..cooksPerWeek-1`: pool = `eligibleRecipes` (with the slot's occasion if any) minus recipes already in this week minus `isRecent`. If the pool is empty, retry without the recency filter and add `repeats_allowed`; if still empty, skip the slot and add `not_enough_recipes`.
2. Pick the highest `scoreRecipe`; break ties within `0.25` of the top score using `rng`.
3. Build the shopping list from all scaled slots. While `totalCzk > weeklyBudgetCzk`: for the non-occasion slot whose recipe contributes most to cost, try each unused eligible recipe in ascending cost order; accept the first swap that lowers `totalCzk`. Stop when no slot can be improved.
4. `overBudgetCzk = max(0, totalCzk - weeklyBudgetCzk)`; merge shopping warnings.

- [ ] **Step 1: Failing tests**
```ts
const input = (o: Partial<PlanInput> = {}): PlanInput => ({ catalog, profile: baseProfile(), pantry: [],
  history: [], today: "2026-11-30", occasions: [], rng: () => 0, ...o });
it("returns cooksPerWeek distinct recipes", () => {
  const p = generatePlan(input());
  expect(p.slots).toHaveLength(3);
  expect(new Set(p.slots.map(s => s.recipeId)).size).toBe(3);
});
it("never includes a blocked product, even with few recipes left", () => {
  const p = generatePlan(input({ profile: { ...baseProfile(), blockedProductIds: ["wheat","chicken","milk"], cooksPerWeek: 7 } }));
  const used = p.slots.flatMap(s => s.ingredients.map(i => i.productId));
  expect(used.some(id => ["wheat","bread","pasta","toast","chicken","milk"].includes(id))).toBe(false);
  expect(p.warnings).toContain("not_enough_recipes");
});
it("allows repeats when history exhausts the pool", () => {
  const history = catalog.recipes.map(r => ({ recipeId: r.id, cookedOn: "2026-11-25" }));
  const p = generatePlan(input({ history }));
  expect(p.slots).toHaveLength(3);
  expect(p.warnings).toContain("repeats_allowed");
});
it("puts an occasion recipe into the requested slot", () => {
  const p = generatePlan(input({ occasions: [{ slot: 1, occasion: "romantic_dinner" }] }));
  expect(catalog.recipes.find(r => r.id === p.slots[1].recipeId)!.occasions).toContain("romantic_dinner");
});
it("swaps toward cheaper recipes under a tight budget and reports the overrun", () => {
  const loose = generatePlan(input({ profile: { ...baseProfile(), weeklyBudgetCzk: 10000 } }));
  const tight = generatePlan(input({ profile: { ...baseProfile(), weeklyBudgetCzk: 1 } }));
  expect(tight.shopping.totalCzk).toBeLessThanOrEqual(loose.shopping.totalCzk);
  expect(tight.overBudgetCzk).toBe(tight.shopping.totalCzk - 1);
});
it("is deterministic for the same rng", () => {
  expect(generatePlan(input())).toEqual(generatePlan(input()));
});
```
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** `generatePlan` per the algorithm above.
- [ ] **Step 4: Run** full suite + typecheck — Expected: PASS.
- [ ] **Step 5: Commit** `feat(core): weekly plan generation with budget swaps`

---

### Task 6: replaceSlot («другой вариант»)

**Files:** Modify `src/planner.ts`, `test/planner.test.ts`

**Interfaces — Consumes:** `PlanInput`, `PlanResult`. **Produces:**
`replaceSlot(input: PlanInput, plan: PlanResult, slot: number): PlanResult` — picks the best-scoring eligible recipe for that slot (same occasion) not already in the plan and not the current one, rebuilds shopping and budget; other slots unchanged. If nothing else is eligible, returns the plan unchanged with `not_enough_recipes` added.

- [ ] **Step 1: Failing tests**
```ts
const p = generatePlan(input());
const q = replaceSlot(input(), p, 0);
expect(q.slots[0].recipeId).not.toBe(p.slots[0].recipeId);
expect(q.slots.slice(1)).toEqual(p.slots.slice(1));
expect(new Set(q.slots.map(s => s.recipeId)).size).toBe(q.slots.length);
// all alternatives blocked
const tiny = { ...catalog, recipes: catalog.recipes.slice(0, 3) };
const pt = generatePlan(input({ catalog: tiny }));
expect(replaceSlot(input({ catalog: tiny }), pt, 0).warnings).toContain("not_enough_recipes");
```
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** (reuse the selection and shopping helpers from Task 5; extract a shared `pickForSlot` if needed).
- [ ] **Step 4: Run** full suite + typecheck — Expected: PASS.
- [ ] **Step 5: Commit** `feat(core): replace a single plan slot`
