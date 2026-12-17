# Today Mode and Post-Launch Fixes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Add a server-backed, family-shared "dish of the day" mode; add swipe-down replace with undo in the week; fix plate tap on Android; show full macro names.

**Architecture:**
- Core gains `suggestDish`, which reuses the week planner internals.
- The backend stores one `day_picks` row per household plus its items (RLS and Realtime as for the shopping list), and the `plan` function gains `today_*` actions.
- `replace` accepts an explicit `recipeId` so that undo works.
- The app gets a Week|Today switch on the menu tab and a `src/features/today` feature, and fixes PlateHero gestures.

**Tech Stack:** as in parts 4a–4c: TS core with vitest, backend PG harness tests, Deno edge-function bundle, Expo SDK 58 app with jest-expo.

**Spec:** `docs/superpowers/specs/2026-12-17-today-mode-design.md`

## Global Constraints
- Commit messages end with:
  ```
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_017MyXshvXw7GDS6Gkz4WzJ1
  ```
- Work on branch `feat/today`. No `git stash` or `--autostash`. Commit with explicit pathspecs; other agents share the checkout.
- Expo Go compatibility (SDK 58). i18n ru/cs/en with identical key sets. Variant-D style.
- No live calls except in Task 5 (controller).
- **Error codes and DTOs are fixed:**
  - `today_get` returns 404 `not_found`;
  - `replace` with an ineligible `recipeId` returns 400 `not_eligible`;
  - `today_reroll` with no pick returns 404 `not_found`.
- **DayPickDto:**
  ```
  { pickedOn, createdAt, meal, maxMinutes|null, occasion|null, recipeId, servings,
    seen: string[], shopping: { items: [{productId, department, needed, packs, costCzk, checked, checkedBy}], totalCzk },
    warnings: string[], relaxed: ("time"|"occasion"|"recent")[] }
  ```

## Review Focus
1. **Rerolls are exhausted.** The cycle restarts with the warning `repeats_allowed`; there is no crash and no empty result while any eligible recipe exists.
2. **Partner checks an item while I reroll.** Checks survive for the same products; new products start unchecked.
3. **Swipe-down on a leftover or empty slot.** No replace call is made, and the plate springs back with a hint.
4. **Undo after a partner's concurrent replace.** If the undo's `recipeId` is no longer eligible, the user sees a clear message, never a crash.
5. **Tap versus swipe on Android.** A tap with less than 10 pt of movement opens the recipe; a real horizontal swipe never opens it.

---

### Task 1: Core `suggestDish`
**Files:**
- Create: `packages/core/src/today.ts`
- Modify: `packages/core/src/index.ts` (export list and its pin test)
- Test: `packages/core/test/today.test.ts`

**Interfaces:**
- Produces:
  ```ts
  suggestDish(input: {
    catalog; profile; meal: "breakfast"|"lunch"|"dinner"; maxMinutes?: number; occasion?: Occasion;
    exclude?: RecipeId[]; pantry; history; today: string; rng?
  }): { recipeId: RecipeId; servings: number; relaxed: ("time"|"occasion"|"recent")[];
        shopping: ShoppingResult; warnings: string[] } | null
  ```

- [ ] **Step 1: Write the failing tests.**
  - Filters: allergens (transitive), kid mode, meal, `maxMinutes`, and the occasion.
  - `exclude` is honoured until it would empty the pool. Then the cycle restarts: exclude is ignored and the warning `repeats_allowed` is set.
  - Relaxation order: recent → time → occasion, with `relaxed` reported.
  - Servings equal the household size; the shopping list subtracts the pantry.
  - Determinism with an injected rng.
  - Returns null only when nothing at all fits (for example, every recipe blocked).
- [ ] **Step 2: Implement** by reusing `createContext`, `eligibleRecipes`, `rankCandidates`/`pickBest` and `shoppingFor`.
- [ ] **Step 3: Verify.** `npm test -w packages/core` is green. Commit.

### Task 2: Backend — `day_picks`, `today_*` actions, `replace` with recipeId
**Files:**
- Create: `supabase/migrations/0011_day_picks.sql`, `packages/backend/src/today.ts`
- Modify: `packages/backend/src/handler.ts`, `plans.ts`, `household.ts` (history), `docs/backend.md`
- Regenerate: `supabase/functions/plan/backend.js` (`npm run bundle`)
- Test: `packages/backend/test/today.test.ts`, plus additions to `plans.test.ts`, `handler.test.ts`, and the grants/RLS tests

**Interfaces:**
- Consumes: Task 1 `suggestDish`.
- Produces: the actions `today_pick` `{meal, maxMinutes?, occasion?}`, `today_reroll` `{recipeId?}` and `today_get`, each returning `{ pick: DayPickDto }`; and `replace` `{planId, day, meal, recipeId?}`.

- [ ] **Step 1: Migration 0011.**
  - Tables per the spec §6.
  - RLS by `(select public.my_household_id())`.
  - Clients may select both tables and update only `day_pick_items.checked`.
  - `checked_by` uses insert and update triggers, reusing the 0010 trigger function.
  - Both tables are added to the `supabase_realtime` publication, guarded so the local harness still applies.
  - Tests: RLS isolation between households, the grants, and that `checked_by` can't be forged.
- [ ] **Step 2: `today_pick`.** Lock the household's pick row. Build the input from the profile, pantry and history (history now also includes `day_picks.picked_on`). Call `suggestDish` and upsert the row. Rewrite the items, keeping `checked` and `checked_by` for products that remain. Set `seen` to the chosen id. `picked_on` is the Prague date.
- [ ] **Step 3: `today_reroll`.**
  - Without `recipeId`: exclude `seen`, choose, and append the result to `seen`.
  - With `recipeId` (undo): the id must be in `seen` and still eligible, else 400 `not_eligible`. Set it as the pick and rebuild the items.
- [ ] **Step 4: `today_get` and `replace` with `recipeId`.**
  - `today_get` returns the pick.
  - `replace` with `recipeId` sets that recipe if it is eligible for the slot (meal and allergens), else 400 `not_eligible`. Leftovers follow it; otherwise the existing behaviour applies.
- [ ] **Step 5: Tests, bundle and docs.**
  - Handler tests cover the input validation (meal enum, `maxMinutes` in {20, 40} or absent, occasion rules) and the error codes.
  - Run `npm run bundle`.
  - Update `docs/backend.md` with the DTO, the actions and the Realtime notes.
  - `npm test -w packages/backend` is green. Commit.

### Task 3: App fixes — Android tap, full macro names, swipe-down replace with undo
**Files:**
- Modify: `apps/mobile/src/features/menu/PlateHero.tsx`, `MacroChips.tsx`, `swipe.ts`, `src/features/recipe/*` (chip labels), `src/data/api/plan.ts` (`replaceSlot` accepts an optional `recipeId`), and the i18n json files (`menu.*`, `recipe.*`, `common.macros.*`)
- Test: the existing menu and recipe tests, plus new ones

**Interfaces:**
- Produces: `replaceSlot(planId, day, meal, recipeId?)`; `<MacroChips>` with full labels, reused by Task 4.

- [ ] **Step 1: Android tap.**
  - Root cause: `onFinalize` → `markPan` runs on every touch end, including taps.
  - Fix: mark only after a pan actually activated (set the flag in `onActivate` / `onDeactivate`, cleared on start). Replace the RN Pressable tap with a gesture-handler `Gesture.Tap()` composed with the pan (`Gesture.Exclusive` or `Race`).
  - Tests: a tap opens the recipe; a pan never opens it. Test the pure decision logic and the composed handlers via callbacks.
- [ ] **Step 2: Full macro labels.**
  - Keys `common.macros.{protein,fat,carbs,kcal}`: ru «Белки», «Жиры», «Углеводы», «ккал»; cs «Bílkoviny», «Tuky», «Sacharidy», «kcal»; en «Protein», «Fat», «Carbs», «kcal».
  - Format: "<label> <n> г".
  - Layout: chips must not overflow or overlap the plate at a width of 360. If they would, switch to a row under the plate.
  - Screenshot check at 360 and 390 in ru and cs.
- [ ] **Step 3: Swipe-down replace.**
  - The vertical pan is composed with the horizontal one (`activeOffsetY` about 20 pt down; `failOffsetX`). It is enabled only for `kind === "cook"` and when online.
  - Animation: the plate slides down and fades. Call `replaceSlot` and show the new plate. On error, spring back and show the error.
  - Leftover or empty slot: spring back and show the hint `menu.swipe.notCook`.
  - Undo snackbar for 6 s: «Вернуть» calls `replaceSlot(planId, day, meal, previousRecipeId)`. `not_eligible` → message `menu.swipe.undoFailed`.
  - The page ScrollView must not scroll while the plate is being dragged down.
  - Tests: the decision function `swipeDownAction(slot, online)`, the undo flow with mocks, and the error paths.
- [ ] **Step 4: Verify.** Run `npm run app:test` and tsc; take the screenshots. Commit.

### Task 4: App — Today mode
**Files:**
- Create: `apps/mobile/src/data/api/today.ts`, `src/features/today/{TodayScreen,TodayQuestions,TodayPlate,TodayList,useToday...}.tsx`, the route `app/recipe/today.tsx` (or a source parameter)
- Modify: `src/features/menu/MenuScreen.tsx` (the Week|Today switch only), the onboarding finish step (two buttons), and the i18n json files (`today.*`)
- Test: `src/features/today/*.test.tsx`, `src/data/api/today.test.ts`

**Interfaces:**
- Consumes: the contract in Global Constraints; `<MacroChips>`, `<Plate>`, `formatCzk`/`formatQuantity` from `src/lib/format.ts`, and the list row components from `src/features/list` (reuse them; do not copy).
- Produces:
  - `todayPick({meal, maxMinutes?, occasion?}): Promise<DayPickDto>`;
  - `todayReroll(recipeId?)`;
  - `todayGet(): Promise<DayPickDto|null>`;
  - `setTodayChecked(productId, checked)`, queued offline like the list and keyed by `(household, product_id)`;
  - `subscribeToday(onChange, onStatus)` for Realtime on `day_pick_items` for the household.

- [ ] **Step 1: Data layer with tests**, mirroring the week API: error mapping, offline, and the queue.
- [ ] **Step 2: Screens.**
  - The switch is remembered in AsyncStorage `mp.menuMode`.
  - Empty state: «Что приготовить сегодня?» with a button that opens the questions.
  - The questions sheet: meal defaults from the Prague hour; time; occasion.
  - The result: the big plate; swipe down or «Другое блюдо» rerolls, with a 6 s undo; tap opens the recipe; the list below with realtime checks.
  - A stale pick (`pickedOn` ≠ the Prague today) shows the banner «Это блюдо подобрано {date} — подобрать на сегодня?».
  - `relaxed` and `warnings` are shown as readable notes.
- [ ] **Step 3: Recipe screen from today.** The same recipe screen with source=today. There is no week replace button; «Другое блюдо» calls reroll. Servings come from the pick.
- [ ] **Step 4: Onboarding finish.**
  - Two buttons. «Что приготовить сегодня» saves the profile, sets the menu mode to today and opens the questions; it does NOT generate a week.
  - I1 logic stays: an existing household is not overwritten.
- [ ] **Step 5: Verify.** Run `npm run app:test`, tsc and screenshots (the today empty state, result and list, in ru). Commit.

### Task 5: Live deploy, end-to-end, delivery (controller)
- [ ] Run `npm run db:migrate` (0011) and `npm run fn:deploy`, then `npm run smoke` and `npm run app:e2e`. Extend app-e2e with today_pick → reroll → get → check item → undo via reroll(recipeId), and a week `replace` with recipeId.
- [ ] Run `eas update --channel preview --environment preview`; rebuild the APK with `eas build -p android --profile preview`. Give the author the links.
- [ ] Final whole-branch review, then a PR based on `feat/app`.
