# Meals Per Day Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Plan a week of breakfasts, lunches, dinners and snacks where a limited number of cooks cover lunches/dinners through leftovers and breakfasts/snacks are quick recipes. The work spans core, server and live deploy.

**Architecture:**
- **Core layout (`week-layout.ts`).** A pure layout step places cooks, leftovers and quick slots on a 7-day grid.
- **Core fill (`week.ts`).** A fill step picks recipes. It reuses the existing planner context (eligibility, scoring, recency, pack costs, budget swaps), which this plan extracts into a shared module. `generatePlan`/`replaceSlot` stay as they are for compatibility.
- **Server.** Migration 0007 stores the meal set and the week slots. The `plan` function switches to the week protocol.

**Tech Stack:** TypeScript 5, Vitest 2, PostgreSQL 16 / Supabase, existing scripts.

**Spec:** `docs/superpowers/specs/2026-12-01-meals-per-day-design.md`. Contract: `docs/backend.md`.

## Global Constraints

- **Meal set.**
  - `MealType` values in grid order: `breakfast`, `lunch`, `snack`, `dinner`.
  - `mealTypes` is a non-empty subset that applies to all 7 days. Default `["dinner"]`.
- **Week dates.** Day 0 is the day after the plan is created, by the Prague calendar. Days run 0..6. Slot position = `day * 4 + index in [breakfast, lunch, snack, dinner]`.
- **Main and quick slots.** Main slots are lunch and dinner. Breakfast and snack slots are `quick`.
- **Freshness rule.**
  - A cook covers its own main slot plus at most 2 following main slots.
  - All of these must fall on its own day or the next calendar day. Covered slots other than its own are `leftover`.
  - A cook on day 6 has no leftovers.
- **`cooksPerWeek`.**
  - Exact number of cooks, capped by the number of main slots.
  - Occasion cooks on lunch or dinner count toward it.
  - `minCooks` = the minimum number of cooks that covers every main slot under the freshness rule, with occasion slots fixed as cooks.
- **Uncovered main slots.** They become `empty`, plus warning `not_enough_cooks`. Nothing is silently dropped.
- **Cook portions.**
  - Cook servings = household servings × (1 + number of its leftovers).
  - The cook's ingredients are scaled to those servings. Leftovers carry no ingredients.
- **Cook recipe eligibility.** A cook's recipe must have its slot's meal type (`lunch` or `dinner`) in `mealTypes`. Recipes with empty or absent `mealTypes` are eligible everywhere.
- **Quick slots.**
  - The recipe has the slot's meal type and `minutes ≤ 20`.
  - The same quick recipe may appear at most 2 times a week and not on adjacent days. Relax this, with warning `repeats_allowed`, when the pool is too small.
- **Occasions.** `{day, meal, occasion}` input.
  - On `lunch`/`dinner`: the slot is a cook using a recipe tagged with that occasion.
  - `breakfast_in_bed`: only on `breakfast`, as a quick slot with an occasion.
  - An occasion on a meal that isn't selected, on a snack, or `breakfast_in_bed` not on breakfast → invalid input.
- **Applies to cooks and quick slots:** allergies (transitive), kid mode, 21-day recency and budget swaps. Leftovers add no history entries.
- **Replacing a slot.**
  - Cook → a new recipe, and its leftovers follow.
  - Leftover → not allowed.
  - Quick → a new quick recipe.
- **Compatibility.** Existing `generatePlan`/`replaceSlot` and their tests keep passing.

## Review Focus

1. `mealTypes` = all four, family 2+2 with gluten+milk blocked, kid mode, cooks 4 → every main slot is covered or reported via `not_enough_cooks`/`minCooks`, and no blocked product appears in any slot (Task 6).
2. Lunch-only profile `{lunch}`, cooks 3 → leftovers carry over to the next day's lunch only, never beyond the next day (Task 1).
3. Replace a cook that has 2 leftovers → all 3 slots show the new recipe, the shopping list changes once, and cook servings still equal household × 3 (Task 3).
4. Occasion `romantic_dinner` on day 6 dinner → a cook with no leftovers, and its servings equal the household servings (Task 1/2).
5. Quick recipe pool too small with allergies → `repeats_allowed`, never an empty breakfast (Task 2).

---

## File Structure

```
packages/core/src/
  plan-context.ts   # NEW: createContext, rankCandidates, pickBest, rngIndex, shoppingFor, swapTowardBudget,
                    #      moved from planner.ts and exported for internal reuse (planner.ts imports them)
  week-layout.ts    # NEW: layoutWeek (pure grid + cook placement)
  week.ts           # NEW: generateWeek, replaceWeekSlot
  eligibility.ts    # MODIFY: eligibleRecipes opts gain `meal?: MealType` and `quick?: boolean`
  types.ts          # MODIFY: HouseholdProfile.mealTypes?
  index.ts          # MODIFY: export week API + types
supabase/migrations/0007_meals_per_day.sql
packages/backend/src/{household.ts,plans.ts,handler.ts}   # MODIFY
scripts/smoke.mjs                                         # MODIFY (new protocol)
docs/backend.md                                           # MODIFY
packages/content/test/coverage.test.ts (+ top-up recipes if needed)
```

---

### Task 1: Week layout

**Files:**
- Create `packages/core/src/week-layout.ts` and `packages/core/test/week-layout.test.ts`.
- Modify `src/types.ts`: add `mealTypes?: MealType[]` to `HouseholdProfile`.

**Interfaces — Produces:**
```ts
export const MEAL_ORDER = ["breakfast", "lunch", "snack", "dinner"] as const;
export interface WeekOccasion { day: number; meal: MealType; occasion: Occasion }
export type SlotKind = "cook" | "leftover" | "quick" | "empty";
export interface LayoutSlot {
  day: number; meal: MealType; position: number; kind: SlotKind;
  cookPosition?: number;   // leftover → position of its cook
  leftovers?: number;      // cook → number of leftover slots it covers (0..2)
  occasion?: Occasion;
}
export interface WeekLayout { slots: LayoutSlot[]; minCooks: number; notEnoughCooks: boolean }
export function layoutWeek(mealTypes: MealType[], cooksPerWeek: number, occasions: WeekOccasion[]): WeekLayout
```
- `slots` holds every (day, selected meal) in position order.
- Throws `Error` on invalid input:
  - empty or unknown meal types;
  - `cooksPerWeek` not an integer ≥ 0;
  - occasion day outside 0..6, or a duplicate (day, meal);
  - the occasion rules in Global Constraints.

**Placement.** Deterministic. The tests below pin the required outcomes. Use this algorithm:
1. Fix occasion main slots as cooks.
2. Compute `minCooks` greedily from day 0. At the first uncovered main slot, place a cook, unless a fixed cook occupies it. The cook covers the following uncovered main slots allowed by the freshness rule, up to 2, stopping before a fixed cook.
3. If `cooksPerWeek` < `minCooks`: keep the first `cooksPerWeek` cooks of the greedy placement, with fixed cooks always kept. Mark slots that end up uncovered as `empty` and set `notEnoughCooks`.
4. If `cooksPerWeek` > `minCooks`: repeatedly split the cook with the most leftovers by turning its last leftover into a new cook. Prefer a dinner slot on ties, and break remaining ties by the earliest position. Stop when the cook count equals min(`cooksPerWeek`, main slots).

- [ ] **Step 1: Failing tests**
```ts
const kinds = (l: WeekLayout) => l.slots.map(s => `${s.day}${s.meal[0]}:${s.kind[0]}`).join(" ");
it("dinner-only, 7 cooks → 7 cooks", () => expect(layoutWeek(["dinner"], 7, []).slots.every(s => s.kind === "cook")).toBe(true));
it("dinner-only, 4 cooks → cook every other day", () => {
  expect(kinds(layoutWeek(["dinner"], 4, []))).toBe("0d:c 1d:l 2d:c 3d:l 4d:c 5d:l 6d:c");
});
it("dinner-only, 3 cooks → day 6 empty + minCooks 4", () => {
  const l = layoutWeek(["dinner"], 3, []);
  expect(kinds(l)).toBe("0d:c 1d:l 2d:c 3d:l 4d:c 5d:l 6d:e");
  expect(l).toMatchObject({ minCooks: 4, notEnoughCooks: true });
});
it("lunch+dinner, 5 cooks covers all 14 within freshness", () => {
  const l = layoutWeek(["lunch", "dinner"], 5, []);
  expect(l.minCooks).toBe(5); expect(l.notEnoughCooks).toBe(false);
  const cooks = l.slots.filter(s => s.kind === "cook"); expect(cooks).toHaveLength(5);
  for (const s of l.slots.filter(s => s.kind === "leftover")) {
    const c = l.slots.find(x => x.position === s.cookPosition)!;
    expect(s.day - c.day).toBeGreaterThanOrEqual(0); expect(s.day - c.day).toBeLessThanOrEqual(1);
  }
  for (const c of cooks) expect(c.leftovers).toBeLessThanOrEqual(2);
});
it("lunch-only leftovers never pass the next day", () => {
  const l = layoutWeek(["lunch"], 3, []);
  for (const s of l.slots.filter(s => s.kind === "leftover")) expect(s.day - l.slots.find(x => x.position === s.cookPosition)!.day).toBe(1);
  expect(l.minCooks).toBe(4);
});
it("breakfast and snack are quick every day", () => {
  const l = layoutWeek(["breakfast", "snack", "dinner"], 7, []);
  expect(l.slots.filter(s => s.kind === "quick")).toHaveLength(14);
  expect(l.slots.map(s => s.position).slice(0, 3)).toEqual([0, 2, 3]);
});
it("occasion slots are fixed cooks; day-6 occasion has no leftovers", () => {
  const l = layoutWeek(["dinner"], 4, [{ day: 3, meal: "dinner", occasion: "romantic_dinner" }, { day: 6, meal: "dinner", occasion: "birthday" }]);
  expect(l.slots[3]).toMatchObject({ kind: "cook", occasion: "romantic_dinner" });
  expect(l.slots[6]).toMatchObject({ kind: "cook", occasion: "birthday", leftovers: 0 });
});
it("breakfast_in_bed is a quick slot with occasion", () => {
  expect(layoutWeek(["breakfast", "dinner"], 4, [{ day: 5, meal: "breakfast", occasion: "breakfast_in_bed" }]).slots.find(s => s.day === 5 && s.meal === "breakfast"))
    .toMatchObject({ kind: "quick", occasion: "breakfast_in_bed" });
});
it.each([
  [["dinner"], 3, [{ day: 1, meal: "lunch", occasion: "guests" }]],          // meal not selected
  [["snack", "dinner"], 3, [{ day: 1, meal: "snack", occasion: "picnic" }]],   // snack occasion
  [["lunch"], 3, [{ day: 1, meal: "lunch", occasion: "breakfast_in_bed" }]],  // wrong meal
  [[], 3, []], [["dinner"], -1, []], [["dinner"], 3, [{ day: 7, meal: "dinner", occasion: "guests" }]],
])("rejects invalid input %#", (m, c, o) => expect(() => layoutWeek(m as any, c, o as any)).toThrow());
```
- [ ] **Step 2: Run** `npm test -w packages/core`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the core suite and typecheck. Expected: PASS.
- [ ] **Step 5: Commit** `feat(core): week layout with cooks, leftovers and quick slots`

---

### Task 2: generateWeek

**Files:** Create `packages/core/src/plan-context.ts` (extracted), `src/week.ts`, `test/week.test.ts`. Modify `src/planner.ts` (import the extracted helpers), `src/eligibility.ts`, `src/index.ts`.

**Interfaces — Consumes:** `layoutWeek` (Task 1).

**Produces:**
```ts
export interface WeekInput extends Omit<PlanInput, "occasions"> { occasions: WeekOccasion[] }
export interface WeekSlot extends LayoutSlot { recipeId?: RecipeId; servings?: number; ingredients?: RecipeIngredient[] }
export type WeekWarning = PlanWarning | "not_enough_cooks";
export interface WeekPlan { slots: WeekSlot[]; shopping: ShoppingResult; overBudgetCzk: number; warnings: WeekWarning[]; minCooks: number }
export function generateWeek(input: WeekInput): WeekPlan
```
`eligibleRecipes(catalog, profile, { occasion?, meal?: MealType, quick?: boolean })`:
- `meal` requires that meal type, and keeps the empty-`mealTypes`-eligible rule.
- `quick` requires `minutes ≤ 20`.
- The existing `fitsSlot` behaviour applies when `meal` is absent.

**Fill rules:**
- Cooks are filled in position order, each with a recipe not yet used by another cook this week. Pick by score with the existing tie window and `rng`.
- `servings` = household × (1 + leftovers). Ingredients are scaled to those servings.
- Leftovers copy `recipeId` from their cook and carry no ingredients.
- Quick slots use the quick pool for their meal, with ≤ 2 uses per recipe and none on adjacent days. Relax this with `repeats_allowed`.
- Shopping is built over all cooks and all quick slots.
- Budget swaps run over cooks and quick slots and keep every rule above. Reuse `swapTowardBudget` by generalising it to a slot list with per-slot pools.

- [ ] **Step 1: Failing tests.** Use the core fixtures, extended with ≥ 3 quick breakfasts and ≥ 2 snacks tagged with `minutes ≤ 20`.
```ts
it("cook servings include leftovers; leftovers share the cook recipe and add no ingredients", () => {
  const w = generateWeek(weekInput({ mealTypes: ["dinner"], cooksPerWeek: 4 }));
  const cook = w.slots[0]!, left = w.slots[1]!;
  expect(cook.servings).toBe(householdServings(baseProfile()) * 2);
  expect(left).toMatchObject({ kind: "leftover", recipeId: cook.recipeId, cookPosition: cook.position });
  expect(left.ingredients ?? []).toEqual([]);
});
it("quick slots use quick recipes of that meal, ≤2 uses, never on adjacent days", () => { /* breakfast for 7 days; assert minutes ≤20, mealTypes has breakfast, counts ≤2, no equal recipe on day d and d+1 (unless repeats_allowed) */ });
it("no cook recipe repeats within the week", () => { /* lunch+dinner, 7 cooks */ });
it("blocked products never appear in any slot", () => { /* block wheat; all 4 meals */ });
it("not_enough_cooks carries minCooks and leaves empty slots", () => { /* dinner, cooks 3 → warning, minCooks 4, one empty */ });
it("budget swaps never touch occasion slots and keep quick rules", () => { /* tight budget */ });
it("day-6 occasion cook has household servings", () => { /* birthday day 6 dinner */ });
it("generatePlan behaviour and tests are unchanged", () => { /* existing planner tests still green — no assertion needed beyond the suite */ });
```
Fill in the commented tests with concrete assertions.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** Do the extraction first, keeping the planner suite green, then `week.ts`.
- [ ] **Step 4: Run** the core suite, typecheck, and the content suite (it uses core). Expected: PASS.
- [ ] **Step 5: Commit** `feat(core): generateWeek with leftovers and quick meals`

---

### Task 3: replaceWeekSlot

**Files:** Modify `packages/core/src/week.ts` and `test/week.test.ts`.

**Produces:** `replaceWeekSlot(input: WeekInput, plan: WeekPlan, at: { day: number; meal: MealType }, exclude?: RecipeId[]): WeekPlan`
- **Cook:** pick the best eligible recipe for that cook (same meal, same occasion), excluding every recipe used by another cook this week, the current recipe, and `exclude`. Its leftovers take the new `recipeId`. Servings stay the same and ingredients are rescaled.
- **Quick:** the same idea within the quick rules.
- **Leftover or empty slot:** throw `Error("not_replaceable")`.
- **No alternative:** return the plan unchanged plus `not_enough_recipes`.
- After a change, rebuild the shopping list and `overBudgetCzk`. Do not run a budget-swap phase.

- [ ] **Step 1: Failing tests:**
  - replacing a cook updates all its leftovers;
  - the shopping list reflects only the new recipe at the cook's servings;
  - replacing a leftover throws `not_replaceable`;
  - a quick replacement respects the ≤ 2 / non-adjacent rules;
  - accumulating `exclude` yields distinct recipes.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the core suite and typecheck. Expected: PASS.
- [ ] **Step 5: Commit** `feat(core): replace a slot in a week plan`

---

### Task 4: Server schema and loaders

**Files:** Create `supabase/migrations/0007_meals_per_day.sql` and backend tests. Modify `packages/backend/src/household.ts`.

**Migration 0007:**
- **`household_profile`:** add `meal_types text[] not null default '{dinner}'`.
  - Check: non-empty, and every value in (breakfast, lunch, snack, dinner).
  - Add `meal_types` to the client column-update grant.
- **`plans`:** add `starts_on date`, backfilled with `created_on`, then made `not null`. Add `meal_types text[] not null default '{dinner}'` and `min_cooks int not null default 0`.
- **`plan_slots`:** add `day int`, `meal text`, `kind text`, `cook_position int null` and `servings numeric null`.
  - Backfill existing rows with `day = position`, `meal = 'dinner'`, `kind = 'cook'`.
  - Then make `day`, `meal` and `kind` `not null`, and add checks: `day` between 0 and 6, `meal` from the 4 values, `kind` in (cook, leftover, quick), `kind = 'leftover'` ⇔ `cook_position is not null`.
  - Add a unique index on `(plan_id, day, meal)`.
  - `recipe_id` stays NOT NULL. Leftovers store their cook's recipe. Ruling: this deviates from spec §6, which allows nullable `recipe_id`. Denormalising keeps reads simple.
  - `position` keeps meaning `day * 4 + meal index`.
  - Clients cannot update the new columns.
- **`loadPlanningContext`:**
  - `profile.mealTypes` comes from `meal_types`.
  - History comes only from `cook` and `quick` slots, with `cookedOn = starts_on + day`.

- [ ] **Step 1: Failing tests:**
  - the migration backfills an existing plan row;
  - the checks reject an invalid meal, kind or day;
  - a client can update `household_profile.meal_types` but not `plan_slots.kind`;
  - `loadPlanningContext` returns `mealTypes` and the history dates as specified (leftovers excluded).
- [ ] **Step 2: Run** `npm test -w packages/backend`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the backend suite and typecheck. Expected: PASS.
- [ ] **Step 5: Commit** `feat(backend): schema and loaders for meals per day`

---

### Task 5: The `plan` function speaks weeks

**Files:** Modify `packages/backend/src/plans.ts` and `handler.ts`, the handler tests, `scripts/smoke.mjs` and `docs/backend.md`. Regenerate `supabase/functions/plan/backend.js` with `npm run bundle`.

**Protocol:**
- `{ "action": "generate", "occasions"?: {day, meal, occasion}[] }`
- `{ "action": "replace", "planId", "day", "meal" }`
- Response `{ plan: PlanDto }`:
```ts
interface WeekSlotDto { day: number; date: string; meal: MealType; kind: "cook"|"leftover"|"quick"|"empty";
  recipeId: string | null; servings: number | null; cookOf: { day: number; meal: MealType } | null; occasion: Occasion | null }
interface PlanDto { id: string; createdOn: string; startsOn: string; mealTypes: MealType[]; minCooks: number;
  days: { day: number; date: string; slots: WeekSlotDto[] }[]; shopping: ShoppingResult; overBudgetCzk: number; warnings: string[] }
```
- `startsOn` = `pragueToday(now) + 1 day`.
- Empty slots are not stored; the DTO rebuilds them from `mealTypes`.
- Validation (400 `bad_request`, no input echo): `day` is an integer 0..6, `meal` is a selected meal, and the occasions follow the Global Constraints rules.
- Replacing a leftover or empty slot → 400 `not_replaceable`.
- Keep everything that already works:
  - plan-row lock on replace;
  - `checked` preservation where `needed` did not grow;
  - 409 `no_household`;
  - CORS;
  - explicit `household_id` on insert.
- Smoke: generate → replace the first cook slot. Also update `docs/backend.md` (protocol, slot kinds, `minCooks`, warnings).

- [ ] **Step 1: Failing handler tests:**
  - generate with all four meals returns 7 days in grid order;
  - a cook's servings include its leftovers;
  - the shopping list sums cooks plus quick slots;
  - replacing a cook updates its leftovers and keeps ticks;
  - replacing a leftover → 400 `not_replaceable`;
  - an invalid occasion → 400;
  - a dinner-only profile with 3 cooks returns `not_enough_cooks`, `minCooks` 4 and one empty slot.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** Then run `npm run bundle`.
- [ ] **Step 4: Run** the backend suite (including bundle equality) and typecheck. Expected: PASS.
- [ ] **Step 5: Commit** `feat(backend): week plans in the plan function`

---

### Task 6: Coverage on the real catalog, then deploy

**Files:** Modify `packages/content/test/coverage.test.ts` (and `src/coverage.ts` if helpful). Add top-up recipes under `content/recipes/*-topup-02.json` only if needed (catalog total ≤ 500, cuisine shares within ±5 pp).

- [ ] **Step 1: Failing simulations** with `generateWeek` on the real catalog: rng 0.5, start 2026-12-08.
  - (a) 2 adults + 2 kids, all four meals, cooks 4, gluten+milk blocked, kid mode → no blocked product in any slot. Any `not_enough_cooks` must match `minCooks`. No `not_enough_recipes`. Every quick slot is filled.
  - (b) 1 adult, breakfast+lunch+dinner, cooks 3, `high_protein` → every main slot is covered or reported. Quick repeats follow the rules.
  - (c) family 2+2, lunch+dinner, cooks 7, budget 2500 → `overBudgetCzk` 0.
  - (d) all 14 allergen groups blocked, breakfast+dinner, cooks 4 → no empty quick slot. `repeats_allowed` is acceptable.
- [ ] **Step 2: Run.** If a simulation fails for lack of quick recipes, add quick breakfasts or snacks (≤ 20 min, all 3 languages, following the batch authoring rules in `docs/content.md`: steps only mention listed foods, truthful tags) until it passes. Never weaken an assertion.
- [ ] **Step 3: Run** the content, core and backend suites. Expected: PASS.
- [ ] **Step 4: Deploy live:**
  1. `npm run db:migrate` (0007).
  2. `npm run catalog:import`, only if content changed.
  3. `npm run fn:deploy`.
  4. `npm run smoke`.

  Re-import shows 0 changes.
- [ ] **Step 5: Commit** `feat(content): week simulations and quick-meal coverage`
