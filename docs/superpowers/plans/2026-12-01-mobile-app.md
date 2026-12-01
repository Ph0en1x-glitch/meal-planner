# Mobile App Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An Expo app (`apps/mobile`) in the variant-D style for Android (APK) and iPhone (Expo Go). It delivers the full cycle on the existing Supabase backend: onboarding, week menu, recipe and replace, a shared realtime shopping list, pantry, and family.

**Architecture:**
- A new npm workspace `apps/mobile`: Expo SDK 58, expo-router, TypeScript strict. It reuses `@meal-planner/core` for types and `layoutWeek` (minCooks).
- The data layer is supabase-js plus TanStack Query, with a persisted cache for offline use and a small offline mutation queue.
- Auth is a single module: anonymous sign-in first, then email-OTP upgrade.
- A small server migration `0010` adds member display names and `checked_by`.
- Visual checks use `expo export --platform web` plus Playwright screenshots, compared against `docs/design/variant-d/`.

**Tech Stack:**
- Expo SDK 58, expo-router, react-native-reanimated, react-native-gesture-handler, expo-image, expo-secure-store, expo-localization, expo-font, `@expo-google-fonts/unbounded` and `@expo-google-fonts/manrope`, react-native-svg, `@react-native-community/netinfo`, `@react-native-async-storage/async-storage`.
- `@supabase/supabase-js`, `@tanstack/react-query` with `@tanstack/query-async-storage-persister` and `@tanstack/react-query-persist-client`, i18next with react-i18next.
- jest-expo with `@testing-library/react-native`, Playwright (pre-installed), EAS CLI.

**Spec:** `docs/superpowers/specs/2026-12-01-mobile-app-design.md`. The server contract is `docs/backend.md`.

## Global Constraints

- **Expo Go only.** Every dependency must run in Expo Go for SDK 58. No custom native modules, no config plugins that need a dev client. Install with `npx expo install <pkg>` so versions match the SDK.
- **Design tokens** (verbatim from variant D):

  | Token | Value |
  |---|---|
  | `bg` | `#FFFFFF` |
  | `ink` | `#1D2618` |
  | `muted` | `#5B6654` |
  | `olive` | `#4E7A26` |
  | `oliveDark` | `#3B5E1C` |
  | `oliveSoft` | `#EEF4E6` |
  | `tomato` | `#D9480F` |
  | `tomatoSoft` | `#FDE8DF` |
  | `tomatoInk` | `#9A3412` |
  | `line` | `#E3E8DE` |
  | `chip` | `#F4F5F2` |
  | `plateFood` | `#F1E3CC` |

  Headings use Unbounded 600/700; body text uses Manrope 400–800. Corner radii are 18–27; the bottom nav is 84 high. The mockups in `docs/design/variant-d/*.dc.html` are the visual reference.
- **Languages:** ru, cs, en. Every UI string goes through i18next, and the key sets must be identical across the three files (test-enforced). DB content uses `name[lang]` and `steps[lang]`.
- **Supabase.** The project URL is `https://ssmrmhapfpoflqtwccgr.supabase.co`. The public anon key goes in `app.config.ts` `extra`, read via `expo-constants`; it is fetched by a script at build time, never committed by hand from chat. No service_role key ever goes in the app.
- **Photos:** `https://ssmrmhapfpoflqtwccgr.supabase.co/storage/v1/object/public/recipe-photos/{thumb|full}/{photo_path}`. Each is a transparent WebP; the app draws the shadow. A null `photo_path` shows a drawn empty plate.
- **Server rules** from `docs/backend.md`:
  - replace only through the `plan` function;
  - pantry: insert, and on `23505` update;
  - confirm before `accept_invite` or `leave_household` when the user is the sole member;
  - anonymous users get `account_required` for invites;
  - show the OFF ODbL attribution, the coeliac notice and the may-contain note, with groups shown before products.
- **Offline:** check-offs and pantry edits are queued and replayed in order when the device is online; the last write wins. `generate` and `replace` are disabled offline with a message.
- **Commits** end with:
  ```
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_017MyXshvXw7GDS6Gkz4WzJ1
  ```
  Work on branch `feat/app`. No `git stash`. Live project changes happen only in Task 9.

## Review Focus

1. **The week has empty slots or warnings** (`not_enough_cooks`, `not_enough_recipes`, `overBudgetCzk > 0`). The UI shows a readable message and an empty plate, never a crash or a hidden warning. Test it in Task 5.
2. **Two members check the same item at once, or one is offline.** Both end up with the same state after reconnect. Test the queue replay and the realtime merge in Task 7.
3. **Language switch mid-session.** Recipe names, steps and product names re-render in the new language without restart. Test it in Task 2 (i18n) and Task 6 (recipe).
4. **An anonymous user taps a family action.** They are routed to the account step, not shown a raw `account_required` error. Test it in Task 8.
5. **App opened with no plan, or with a legacy plan** (`servings: null`, every row `cook`). The home screen renders an invitation, or the legacy week, without crashing. Test it in Task 5.

---

### Task 1: Server: member names, `checked_by`, auth configuration

**Files:**
- Create: `supabase/migrations/0010_app_support.sql`, `supabase/templates/otp.html`
- Modify: `scripts/configure-auth.mjs`, `docs/backend.md`
- Test: `packages/backend/test/app-support.test.ts` (local PG harness, same pattern as `households.test.ts`), plus `scripts.test.ts` if it covers configure-auth

**Interfaces:**
- Produces:
  - `household_members.display_name text null` (≤ 40 chars, trimmed, non-empty when set). A member may update only their own row's `display_name` (column grant plus an RLS policy `user_id = auth.uid()`).
  - RPC `household_member_list()` returns `table(user_id uuid, display_name text, is_me boolean, joined_at timestamptz)` for the caller's household. It is SECURITY DEFINER with `search_path=''`.
  - `shopping_list_items.checked_by uuid null`. A BEFORE UPDATE trigger sets it to `auth.uid()` when `checked` becomes true and to null when it becomes false. Clients cannot write it directly (no grant).
  - The OTP email template at `supabase/templates/otp.html` shows `{{ .Token }}` and picks its language from `{{ .Data.lang }}` (`ru` | `cs` | `en`, default `en`).

- [ ] **Step 1: Failing tests** in `app-support.test.ts`:
  - `display_name` can be set by the owner; another member updating it is denied or affects 0 rows; an empty or 41-char name is rejected.
  - `household_member_list()` returns only own-household members, with `is_me` correct.
  - Checking an item sets `checked_by` to the caller; unchecking clears it; a direct `update set checked_by` is denied.
- [ ] **Step 2: Implement** `0010_app_support.sql` following the 0007 patterns (`(select public.my_household_id())`, explicit grants, `search_path=''`).
- [ ] **Step 3: Extend `scripts/configure-auth.mjs`** so it PATCHes `/projects/{ref}/config/auth` with:
  - `external_email_enabled: true` and `external_anonymous_users_enabled: true`;
  - `mailer_otp_exp: 600` and `mailer_otp_length: 6`;
  - `mailer_subjects_magic_link: "Код входа · Login code"`;
  - `mailer_templates_magic_link_content` set to the template file;
  - `smtp_admin_email` from the constant `SENDER_EMAIL` and `smtp_sender_name: "Planeat"`, from a single `SENDER` config block at the top of the file;
  - `rate_limit_email_sent: 30`.

  The script never sends or reads `smtp_pass` or `smtp_user`. It prints which fields were set and exits 1 if the response doesn't echo them. `SENDER_EMAIL` defaults to the env var `AUTH_SENDER_EMAIL`, unset by default; when it is unset the script skips the sender fields with a message. (If the Management API rejects a field name, report it; do not guess alternatives silently.)
- [ ] **Step 4: Docs.** Add to `docs/backend.md`:
  - the new column, RPC and trigger;
  - an "Email and sign-in" section: Brevo SMTP is entered by the author in the dashboard; `npm run auth:configure` applies the template, limits and sender; switching to a custom domain means verifying it in the provider, changing `SENDER`, and re-running; Apple and Google come later as extra providers.
- [ ] **Step 5: Run and commit.** Run `npm test -w packages/backend`; it should be green. Commit `feat(backend): member names, checked_by, auth config for app`.

### Task 2: App scaffold: workspace, theme, fonts, i18n, web export, screenshot harness

**Files:**
- Create: `apps/mobile/` (`package.json`, `app.config.ts`, `tsconfig.json`, `metro.config.js` for the monorepo, `babel.config.js`, `jest.config.js`)
- Create: `src/theme/tokens.ts`, `src/theme/typography.ts`, `src/i18n/{index.ts,ru.json,cs.json,en.json}`
- Create: `app/_layout.tsx` with fonts and providers, and `app/(tabs)/_layout.tsx` with four tabs (`menu`, `list`, `pantry`, `family`) as placeholder screens
- Create: `scripts/app-screens.mjs` (Playwright screenshots of the web export)
- Modify: root `package.json` (workspaces `["packages/*","apps/*"]`; scripts `app:test`, `app:web`, `app:screens`)
- Test: `apps/mobile/src/i18n/i18n.test.ts`, `apps/mobile/src/theme/tokens.test.ts`

**Interfaces:**
- Produces:
  - `tokens` (exact names and values from Global Constraints) and `font` (`heading`, `body` family names);
  - `t()` via `useTranslation`;
  - `setLanguage(lang: "ru"|"cs"|"en"): Promise<void>`, which persists to AsyncStorage;
  - `useLanguage(): "ru"|"cs"|"en"`;
  - the tab route names above;
  - `npm run app:screens -- --out <dir>`, which writes `<route>.png` at 390×844.

- [ ] **Step 1: Failing tests.**
  - `i18n.test.ts`: the three JSON files have identical deep key sets; no value is empty.
  - `tokens.test.ts`: the values equal the table.
- [ ] **Step 2: Scaffold** with `npx create-expo-app@latest apps/mobile --template blank-typescript` (SDK 58). Add the deps with `npx expo install`. Configure Metro `watchFolders` for the monorepo root and `@meal-planner/core`, and verify that `import { layoutWeek } from "@meal-planner/core"` bundles.
- [ ] **Step 3: Root layout.**
  - Load the Unbounded and Manrope fonts.
  - Initialize i18n from the persisted language, else the device locale (`cs*` → cs, `ru*` → ru, else en).
  - Show a bottom tab bar styled like `D-List`'s nav: the active tab is an olive-soft pill with a label; the others are icons only.
- [ ] **Step 4: Web export and screenshots.**
  - `npx expo export --platform web` succeeds.
  - `scripts/app-screens.mjs` serves `dist/` statically, opens each tab route in Chromium at 390×844 with DPR 1, and saves the PNGs.
  - Run it and inspect the tab bar screenshot against the mockup.
- [ ] **Step 5: Run and commit.** Run `npm run app:test` and the typecheck (`npx tsc --noEmit` in apps/mobile); both should be green. Commit `feat(app): scaffold, theme, fonts, i18n, screenshot harness`.

### Task 3: Data layer: Supabase client, auth module, query cache, offline queue, API

**Files:**
- Create: `apps/mobile/src/lib/supabase.ts`, `src/auth/auth.ts`, `src/auth/AuthProvider.tsx`, `src/data/queryClient.ts`, `src/data/offlineQueue.ts`
- Create: `src/data/api/{plan.ts,profile.ts,catalog.ts,shopping.ts,pantry.ts,family.ts}`, `src/data/photos.ts`
- Create: `scripts/app-env.mjs`, which fetches the anon key via the Management API and writes `apps/mobile/.env.local` (gitignored) as `EXPO_PUBLIC_SUPABASE_URL`/`EXPO_PUBLIC_SUPABASE_ANON_KEY`
- Test: `apps/mobile/src/**/*.test.ts` with a mocked fetch or Supabase client

**Interfaces:**
- **Auth** (`src/auth/auth.ts`, the only module that talks to `supabase.auth`):
  ```ts
  type AuthState = { status: "loading" } | { status: "signedIn"; userId: string; isAnonymous: boolean; email: string | null };
  signInAnonymously(): Promise<void>;
  sendEmailCode(email: string, lang: Lang): Promise<void>;           // anonymous user: updateUser({email}, data.lang) → OTP; otherwise signInWithOtp({email, options:{shouldCreateUser:true, data:{lang}}})
  verifyEmailCode(email: string, code: string): Promise<void>;       // verifyOtp type "email_change" when upgrading an anonymous user, else "email"
  signOut(): Promise<void>;
  useAuth(): AuthState;
  ```
  Future `signInWithApple` and `signInWithGoogle` slots go here as comments only. The session is stored in `expo-secure-store` (with a chunking adapter if the token exceeds 2 KB).
- **Plan** (`plan.ts`):
  - `generatePlan(occasions?: {day:number; meal:MealType; occasion:Occasion}[]): Promise<PlanDto>`;
  - `getPlan(args?: {date?: string; planId?: string}): Promise<PlanDto | null>`, where null means 404 `not_found`;
  - `replaceSlot(planId: string, day: number, meal: MealType): Promise<PlanDto>`;
  - typed errors `ApiError{code: "not_replaceable"|"plan_outdated"|"no_household"|"offline"|...}`.
  - `PlanDto` and `WeekSlotDto` types are re-declared from `docs/backend.md` in `src/data/types.ts`.
- **Profile:** `getProfile(): Promise<HouseholdProfileRow>`, `updateProfile(patch: Partial<HouseholdProfileRow>): Promise<void>` (columns as in `0002`/`0007`, including `meal_types`).
- **Catalog:** `getRecipes(ids: string[], lang)` (name, steps, minutes, servings, kid_friendly, photo_path, ingredients with product names), `searchProducts(q, lang)`, `getAllergyGroups(lang)`, `getStores()`. Cache with a long staleTime.
- **Shopping:**
  - `getShoppingList(planId)`;
  - `setChecked(itemId: number, checked: boolean)`, queued offline;
  - `subscribeShopping(planId, onChange)`, using a Realtime channel on `shopping_list_items` filtered by `plan_id`.
- **Pantry:** `getPantry()`, `setPantryQuantity(productId, qty)` (insert, then update on 23505; queued offline), `removePantry(productId)`.
- **Family:** `listMembers()` (RPC `household_member_list`), `setMyName(name)`, `createInvite()`, `acceptInvite(code)` (returns status), `leaveHousehold()`, `revokeInvites()`, `isSoleMember(): Promise<boolean>`.
- **Photos:** `photoUrl(photoPath: string | null, size: "thumb"|"full"): string | null`.
- **Offline queue** (`offlineQueue.ts`): `enqueue(op: QueuedOp)`, `flush(): Promise<void>` (FIFO; stops on the first network error; drops an op on a 4xx and logs it), and `useOnline(): boolean` (NetInfo). The queue persists in AsyncStorage.

- [ ] **Step 1: Failing tests:**
  - **auth:** `sendEmailCode` for an anonymous user calls `updateUser` with the email and `data.lang`; for a signed-out user it calls `signInWithOtp` with `data.lang`. `verifyEmailCode` uses the type `email_change` vs `email` accordingly.
  - **plan:** a 404 `not_found` maps to null; 409 `plan_outdated` maps to `ApiError("plan_outdated")`; offline throws `ApiError("offline")` without fetching.
  - **pantry:** a 23505 on insert falls back to update.
  - **queue:** ops replay in order after reconnect; a network failure keeps the remaining ops; a persisted queue survives a reload.
  - **photos:** URL format exact; null maps to null.
- [ ] **Step 2: Implement** with supabase-js. The `plan` function is called via `supabase.functions.invoke("plan", { body })`, and errors are mapped from the JSON `error`.
- [ ] **Step 3: Persist the query cache** with `PersistQueryClientProvider` and the AsyncStorage persister (`maxAge` 7 days; key includes the user id).
- [ ] **Step 4: Run and commit.** Run `npm run app:test`; it should be green. Commit `feat(app): data layer, auth module, offline queue`.

### Task 4: Onboarding and profile settings

**Files:**
- Create: `apps/mobile/app/onboarding/*.tsx` (start, household, meals, allergies, tastes, budget)
- Create: `src/features/profile/ProfileForm/*`, `src/components/{Chip,Stepper,PrimaryButton,Card,ScreenHeader}.tsx`
- Test: component tests for each step and for the allergy picker

**Interfaces:**
- Consumes: Task 3 profile, catalog and auth APIs; `layoutWeek` from core.
- Produces:
  - `<ProfileForm section="household"|"meals"|"allergies"|"tastes"|"budget"/>`, reused in onboarding and in Family → Settings;
  - the `onboardingDone` flag in AsyncStorage;
  - the components above (variant-D styled), reused by later tasks.

- [ ] **Step 1: Failing tests:**
  - **start screen:** "Start" begins onboarding; "I have a family code" routes to `family/join`.
  - **meals step:** selecting lunch+dinner shows a "minimum 5 cooks" hint; dinner only shows 4. The value comes from `layoutWeek(meals, 0, []).minCooks`.
  - **allergies:** groups are listed before products; picking a group writes `blocked_group_ids`; the product search filters by the current-language name; the coeliac notice is visible when the gluten group is selected; the may-contain note is always shown.
  - **finish:** calls `updateProfile` with the collected values, then `generatePlan`, then routes to the menu tab.
- [ ] **Step 2: Implement** the screens in variant-D style: one question per screen, a progress bar, big olive primary buttons (54 high, radius 27), and chips for choices. Every step is skippable.
- [ ] **Step 3: Screenshots.** Run `npm run app:screens` and check the onboarding screenshots.
- [ ] **Step 4: Commit** `feat(app): onboarding and profile form`.

### Task 5: Home: week menu with the plate hero and swipe

**Files:**
- Create: `apps/mobile/app/(tabs)/menu.tsx`, `src/features/menu/{WeekStrip,PlateHero,Plate,MacroChips,BudgetCard,PantryBanner,Warnings,EmptyPlate}.tsx`, `src/features/menu/useWeek.ts`
- Test: `src/features/menu/*.test.tsx`

**Interfaces:**
- Consumes: `getPlan`, `generatePlan`, `getRecipes`, `photoUrl`, `getPantry`, `listMembers`.
- Produces:
  - `useWeek(): { plan: PlanDto | null; selected: {day:number; meal:MealType}; select(...): void; slots: FlatSlot[] }`, where `FlatSlot` is the week's slots flattened in grid order with the recipe attached;
  - `<Plate recipe size>`, a photo or empty plate with a soft shadow, reused by Task 6 for the shared transition (it exposes `sharedTransitionTag={`plate-${recipeId}`}`).

- [ ] **Step 1: Failing tests:**
  - **no plan** (`getPlan` → null): an invitation card with the "Make the week's menu" button.
  - **legacy plan** (all `cook`, `servings` null): renders without crash.
  - **empty slot:** the empty plate plus the hint text.
  - **warnings:** `not_enough_cooks` → the message with `minCooks`; `overBudgetCzk > 0` → the budget card in tomato with the amount; `not_enough_recipes` → its message.
  - **slot labels:** leftover shows "leftovers from {weekday} {meal}"; quick shows "quick".
  - **week strip:** today highlighted; tapping a day selects its first slot.
  - **swipe logic:** `useWeek` next/prev moves through `slots` in order and stops at the ends.
- [ ] **Step 2: Implement the plate hero.**
  - The current plate sits in the center, about 240 in diameter, with the previous and next plates peeking at the sides, scaled to 0.6 and partly off-screen.
  - Macro chips float around the plate as in `D-Home`.
  - A pan gesture (gesture-handler) drives a Reanimated shared value: the plates translate and the outgoing plate rotates up to 25°.
  - On release past a threshold or velocity, it springs to the neighbor and updates `selected`.
  - Light haptics on change come from `expo-haptics`.
- [ ] **Step 3: Implement the rest of the screen.**
  - The 7 mini plates show the days of the plan.
  - The budget card shows a progress bar (total vs budget).
  - The "Есть дома" banner links to the pantry tab.
  - The "New menu for the week" button opens a sheet with optional occasions (day + meal + occasion from the core `OCCASIONS` list; `breakfast_in_bed` only on breakfast), then confirms and calls `generatePlan(occasions)`. It is disabled offline. Test: the sheet passes the chosen occasions to `generatePlan`.
- [ ] **Step 4: Screenshots and commit.** Run `npm run app:screens` and compare the home screen with `D-Home` side by side. Commit `feat(app): week menu with plate hero and swipe`.

### Task 6: Recipe screen and replace

**Files:**
- Create: `apps/mobile/app/recipe/[day]/[meal].tsx`, `src/features/recipe/{RecipeHeader,IngredientList,StepList,ReplaceButton,FavoriteButton}.tsx`
- Test: `src/features/recipe/*.test.tsx`

**Interfaces:**
- Consumes: `useWeek`, `getRecipes`, `replaceSlot`, `updateProfile` (`favorite_recipe_ids`), `getPantry`, and `<Plate>` (shared tag).

- [ ] **Step 1: Failing tests:**
  - **ingredients:** scaled to the slot's servings (`quantity × servings / recipe.servings`, rounded sensibly per unit: g and ml to 5, pcs to 0.5); pantry items marked "есть дома".
  - **replace on a cook:** calls `replaceSlot` and shows the new recipe.
  - **leftover:** the button is disabled with the "changes with the cook" text.
  - **`plan_outdated`:** a dialog offering to regenerate.
  - **offline:** the button is disabled with a message.
  - **favorite:** toggles the id in `favorite_recipe_ids`.
  - **language switch:** name and steps change language.
- [ ] **Step 2: Implement** per `D-Recipe`: a big plate with the shared transition from the home plate (Reanimated `sharedTransitionTag`; if it is unreliable on web, fall back to a fade-and-scale on web only), macro chips, info chips, and the Ingredients and Steps tabs. The two bottom buttons are "Другой вариант" (outline) and "Готовить" (filled; scrolls to the steps).
- [ ] **Step 3: Screenshots and commit.** Run `npm run app:screens` and compare with `D-Recipe`. Commit `feat(app): recipe screen and replace`.

### Task 7: Shopping list (realtime) and pantry

**Files:**
- Create: `apps/mobile/app/(tabs)/list.tsx`, `app/(tabs)/pantry.tsx`, `src/features/list/{ListProgress,DepartmentSection,ListItem}.tsx`, `src/features/pantry/{PantryItem,AddProductSheet}.tsx`
- Test: `src/features/list/*.test.tsx`, `src/features/pantry/*.test.tsx`

**Interfaces:**
- Consumes: shopping, pantry and family APIs, `offlineQueue`.

- [ ] **Step 1: Failing tests:**
  - **grouping:** items grouped by department in a fixed order, with localized department names.
  - **progress:** "Осталось N позиций · ≈ X Kč" over the unchecked items; the progress bar shows the checked share.
  - **checking:** updates optimistically, and the item shows "{name} взял(а)" from `checked_by` → member name (initial if no name).
  - **realtime:** a realtime update event changes another item's state without a refetch.
  - **offline:** a check while offline is queued and applied after reconnect; on conflict the server state after the flush wins.
  - **pantry:** adding an existing product updates its quantity (the 23505 path); removing deletes it.
- [ ] **Step 2: Implement** per `D-List`: header with member avatars, a progress card, the "Есть дома" banner, department headers in uppercase muted text, and 52-high rows with checkbox, name, packs and price. Pantry is a list with a stepper per item and a search sheet to add.
- [ ] **Step 3: Screenshots and commit.** Run `npm run app:screens`. Commit `feat(app): realtime shopping list and pantry`.

### Task 8: Family, account, settings, about

**Files:**
- Create: `apps/mobile/app/(tabs)/family.tsx`, `app/family/{account,join,settings,about}.tsx`, `src/features/family/{MemberAvatars,InviteCard,CodeInput}.tsx`
- Test: `src/features/family/*.test.tsx`

**Interfaces:**
- Consumes: the auth module, family APIs and `<ProfileForm>`.

- [ ] **Step 1: Failing tests:**
  - **anonymous user, "Invite":** routes to the account step (email → code); after verify, the invite is created and the code is shown with a share action.
  - **join with code:** for a sole member, a confirm dialog warns that their own settings and menu will be deleted. Statuses `invite_not_found` and `invite_expired` and the error `too_many_attempts` show localized messages.
  - **leave:** confirm, then `leaveHousehold`, then caches reset.
  - **name:** editing saves `setMyName`; avatars show initials.
  - **settings:** opens `<ProfileForm>` sections; the language switch applies immediately.
  - **about:** shows "Data from Open Food Facts (ODbL)" with both links.
- [ ] **Step 2: Implement** in variant-D style. The account step is two screens: an email field, then a 6-digit code input with a resend timer of 60 s.
- [ ] **Step 3: Screenshots and commit.** Run `npm run app:screens`. Commit `feat(app): family, account, settings, about`.

### Task 9: Live: deploy, end-to-end, delivery (controller-operated)

**Files:**
- Create: `scripts/app-e2e.mjs`, `apps/mobile/eas.json` (profiles: `preview` Android APK `buildType: "apk"`; channel `preview` for updates)
- Modify: `docs/backend.md` and `README` (how to install: APK link, Expo Go link)

- [ ] **Step 1: Deploy the server changes.** Run `npm run db:migrate` (0010) and `npm run auth:configure` (sender fields skipped until the author sets Brevo). Verify both.
- [ ] **Step 2: End-to-end test.** `scripts/app-e2e.mjs`, modeled on `smoke.mjs`, uses the app's own `src/data/api` modules via vite-node or tsx. It creates an anonymous user, updates the profile, generates a plan, gets it, checks a shopping item and verifies `checked_by`, then deletes the user. It must pass.
- [ ] **Step 3: Author steps.** The author creates a Brevo account, verifies the sender, and enters SMTP in the Supabase dashboard (Authentication → SMTP). The controller then re-runs `auth:configure` with `AUTH_SENDER_EMAIL` set and tests a real OTP email to the author's address, with the author confirming receipt.
- [ ] **Step 4: Expo account.** The author creates a free Expo account; the token goes in via `request_credential` (host `api.expo.dev`). Then run `eas init`, `eas build -p android --profile preview` (APK) and `eas update --channel preview`.
- [ ] **Step 5: Hand over.** Give the author the APK download link and the Expo Go link/QR for the iPhone. Document both in README.
