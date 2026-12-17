# Backend (Supabase)

The backend is a Supabase project (ref `ssmrmhapfpoflqtwccgr`, eu-west-1) with SQL migrations in
`supabase/migrations/` and one edge function, `plan`, in `supabase/functions/plan/`. The function's
logic lives in `packages/backend/src` (web-standard APIs only) and is bundled into
`supabase/functions/plan/backend.js`.

> **SECURITY-CRITICAL: the `plan` function must always run with `verify_jwt = true`.**
> The function connects to the database as `postgres` and copies the JWT's `sub` claim into
> `request.jwt.claims` **without verifying the token's signature**; row-level security then trusts that
> `sub`. The Supabase gateway's JWT verification is the *only* thing that stops a forged token. If
> `verify_jwt` were ever turned off (dashboard, CLI, a deploy without the flag), anyone could act as any
> user. Guards: `supabase/config.toml` pins `[functions.plan] verify_jwt = true`, and
> `npm run fn:deploy` exits non-zero unless the deploy response reports `verify_jwt === true`.
> Follow-up (Plan 4): verify the JWT inside the function as well, and connect as a dedicated
> low-privilege database role instead of `postgres`.

## Tests

```sh
npm test -w packages/core       # planner (pure TypeScript)
npm test -w packages/backend    # migrations, RLS, loaders, handler, bundle, dev seed
npm test -w packages/content    # content validation, coverage, import SQL (its DB part uses this harness)
npm run typecheck -w packages/backend
```

The backend suite starts a throwaway PostgreSQL 16 (`/usr/lib/postgresql/16/bin`), loads
`packages/backend/test/supabase-shim.sql` (a minimal stand-in for Supabase's `auth` schema, roles and
`supabase_realtime` publication) and applies every migration. `test/bundle.test.ts` checks that the
bundle has no `postgres` or Node built-in imports and that the committed `backend.js` is up to date;
`test/dev-seed.test.ts` checks the dev seed is idempotent and supports a default week (4 dinner cooks) plus a
replacement.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run bundle` | esbuild `packages/backend/src/index.ts` → `supabase/functions/plan/backend.js` (ESM, platform neutral, `postgres` external). Fails if the bundle imports `postgres` or a Node built-in. Commit the result. |
| `npm run db:migrate [-- --seed]` | Applies pending migrations in name order, each in one request with its tracking row and sha256 checksum. Re-running applies nothing. Exits 1 if an applied file's checksum changed. `--seed` also runs `supabase/seed/dev_seed.sql`: **dev only**, never on the live project (the next `catalog:import` deletes those rows again). |
| `npm run catalog:import [-- --purge-dev-plans]` | Imports the real catalog from `content/` (see [content.md](content.md)). Refuses to run if the content has validation or photo errors (photo warnings are printed). Idempotent: a re-run changes 0 rows. |
| `npm run auth:configure` | Enables email and anonymous sign-ins and sets the OTP length and expiry (6 digits, 600 s). When `AUTH_SENDER_EMAIL` is set (custom SMTP must already be configured in the dashboard) it also applies the email templates and subjects, the sender and the email rate limit (30/h). Exits 1 unless the response echoes every field. See [Email and sign-in](#email-and-sign-in). |
| `npm run fn:deploy` | Runs the bundle, then deploys `plan` with `verify_jwt: true`. Exits 1 unless the response has status `ACTIVE` **and** `verify_jwt === true`. |
| `npm run smoke` | Fresh anonymous user (default profile: dinner only, 4 cooks) → `generate` → `get` (no args) → `replace` of the first cook slot → `get` by `planId`; prints status codes, slot counts per kind, warnings and total; then deletes the throwaway user (`-- --keep-user` keeps it). Exits non-zero unless every call returns 200, the generated week has no `not_enough_cooks` and no empty slot, the first `get` returns the generated plan's id, the replace changed the cook's recipe with its leftovers following it (or left it unchanged with a `not_enough_recipes` the generated plan did not already have), and the second `get` equals the replace response. |
| `npm run photos:generate -- --pass 1\|2\|3 [--limit N] [--ids a,b] [--concurrency 1\|2] [--prompt-overrides f.json]` | Paid. Generates recipe photos on fal.ai (pass 1 `fal-ai/flux-2-pro`, passes 2–3 `fal-ai/nano-banana-2` for QA rejects) from `content/photos/prompts.json`. Every call is reserved first in `content/photos/spend.json` and refused past the $37 cap. Each image is saved to `.photos-cache/originals` before it is uploaded to the private `photo-originals` bucket, so a crash never re-bills it. Stops on a balance error, when the next call would pass the $37 cap, or after 3 consecutive failures. |
| `npm run photos:process` | Free. Cuts the plate out of the solid blue backdrop locally, normalizes it, uploads `recipe-photos/full\|thumb/{id}.webp` and writes `ok` to `content/photos/manifest.json` (or rejects a bad cutout). |
| `npm run photos:sheets -- --pass N --out DIR` | Contact sheets plus sidecar JSON (name, ingredients, description) for visual QA. |
| `npm run photos:verdicts -- FILE --pass N [--finalize]` | Applies QA rejects (`{id: reason}`) so the next pass redoes them; `--finalize` marks every unfinished id `missing`. |
| `npm run photos:reset -- --ids a,b` | Forgets the run state, manifest entry and local cache of those ids (the ledger is never touched; their next generate is billed again). |

All `photos:*` scripts take an exclusive lock (`content/photos/.lock`). If a script was killed, delete the lock
only after checking that no photos script is running. After a photo run, `npm run catalog:import` writes
`recipes.photo_path` from the manifest. The $37 cap is `BUDGET_CAP_USD` in `packages/photos/src/prices.ts`:
raising it is a deliberate code change, and the ledger (`content/photos/spend.json`) is cumulative across runs.
Adding or retiring a recipe: see [Photos in content.md](content.md#photos).

Set `SUPABASE_PROJECT_REF` to target another project. The scripts use Node 22's `fetch`; the npm
scripts set `NODE_USE_ENV_PROXY=1` so `fetch` honours `HTTPS_PROXY` where one is configured.
No Supabase CLI, Docker or Deno is needed.

Migration tracking lives in `app_private.schema_migrations(name text primary key, applied_at timestamptz, checksum text)`.
`checksum` is the sha256 (hex) of the file; the script adds the column if missing and, on the first run
after it was introduced, backfills it from the local files for rows applied earlier. On every later run it
exits 1 if an applied file's content no longer matches: migrations are append-only, so put changes in a new
forward migration (e.g. `0004_hardening.sql`).
A failed migration rolls back with its tracking row and the script exits 1 with the API's response
body (after a best-effort `rollback;` request). Fix the migration file; never hand-edit the remote database.

Observed behaviour of the query endpoint (probed 2026-11-30): `begin; create temp table _probe(x int); select 1/0; commit;`
returned HTTP 400 `{"message":"Failed to run sql query: ERROR:  22012: division by zero\n"}`; the next
requests (`select count(*) from pg_class where relname = '_probe'` → 0, `select 1` → 1) returned 201 normally,
and `pg_backend_pid()` differed between consecutive requests. So each request runs on a different backend, a
failed batch leaves no open aborted transaction, and nothing from it persists (also checked with a regular
`public` table created inside a failing batch: absent afterwards).

## Email and sign-in

Email OTP sign-in (the app's code entry) sends a 6-digit code valid for 10 minutes.

**Email sign-in, and therefore families (an invite needs an email account), works only after Brevo SMTP is
entered in the dashboard and `npm run auth:configure` is re-run with `AUTH_SENDER_EMAIL`.** Until then the
default templates send links, not codes, and the built-in sender is heavily rate-limited.

- The SMTP provider (Brevo) is entered by the author in the Supabase dashboard (Authentication, SMTP). The
  scripts never read or send `smtp_user` / `smtp_pass`.
- `npm run auth:configure` always sets email and anonymous sign-ins and the OTP length and expiry. The Management
  API refuses email templates, the sender and the email rate limit until custom SMTP is configured, so those are
  sent only when `AUTH_SENDER_EMAIL` is set (after the author has entered SMTP in the dashboard): the template
  `supabase/templates/otp.html` (shows `{{ .Token }}`, language from `.Data.lang`: `ru`, `cs`, default `en`)
  and subject for "magic link" (`signInWithOtp`, existing user), "confirmation" (`signInWithOtp` creating a
  new user) and "email change" (an anonymous user upgrading with `updateUser({email})`), `smtp_admin_email`, `smtp_sender_name` and `rate_limit_email_sent`. The sender name and
  subject live in the `SENDER` block of `scripts/lib/auth-config.mjs`, the address in `AUTH_SENDER_EMAIL`.
- Moving to a custom domain: verify the domain in the SMTP provider, change `SENDER` (and
  `AUTH_SENDER_EMAIL`), and re-run `npm run auth:configure`.
- Apple and Google sign-in come later as extra providers; nothing here needs to change for them.

## Credentials

The scripts never read a token. They send `Authorization: Bearer proxy-injected` to
`api.supabase.com`, and the session's network proxy replaces it with a Supabase personal access
token stored as an **environment network secret** for that host. Never put a token or key in a file,
an environment variable that is committed, or command output. `smoke.mjs` fetches the project's
`anon` key at run time and keeps it in memory only; it is never printed or written to disk.

## Management API endpoints used

All under `https://api.supabase.com/v1`:

| Purpose | Request |
| --- | --- |
| Run SQL (as `postgres`) | `POST /projects/{ref}/database/query`, JSON `{"query": "<sql>"}`; returns the rows of the last statement (HTTP 201). Each migration is sent as `begin; <file>; insert into app_private.schema_migrations(name) values ('<file>'); commit;`. |
| Auth config | `PATCH /projects/{ref}/config/auth`, JSON with `external_email_enabled`, `external_anonymous_users_enabled`, `mailer_otp_exp`, `mailer_otp_length`; and, with a sender (the API refuses the rest without custom SMTP), `mailer_subjects_confirmation`, `mailer_templates_confirmation_content`, `mailer_subjects_magic_link`, `mailer_templates_magic_link_content`, `mailer_subjects_email_change`, `mailer_templates_email_change_content`, `rate_limit_email_sent`, `smtp_admin_email`, `smtp_sender_name` (HTTP 200). The base fields are accepted and echoed by the live API. The sender-gated fields have not been sent yet (no custom SMTP so far); the script's echo check confirms them on the first run with `AUTH_SENDER_EMAIL` and exits 1 if one is not echoed. SMTP credentials are never sent. |
| Deploy function | `POST /projects/{ref}/functions/deploy?slug=plan`, multipart: part `metadata` = `{"entrypoint_path":"index.ts","name":"plan","verify_jwt":true}`, then one `file` part per source file with the file name as its path (`index.ts`, `backend.js`) (HTTP 201, body has `status: "ACTIVE"`). |
| API keys | `GET /projects/{ref}/api-keys`; the smoke test uses the entry named `anon`. |
| List functions | `GET /projects/{ref}/functions` (for checking status). |

Project endpoints used by the smoke test: `POST https://{ref}.supabase.co/auth/v1/signup` with
header `apikey` and body `{}` (anonymous sign-up, returns `access_token`), and
`POST https://{ref}.supabase.co/functions/v1/plan`.

## The `plan` function

`supabase/functions/plan/index.ts` (comments trimmed):

```ts
import postgres from "npm:postgres@3.4.5";
import { handleRequest } from "./backend.js";

const dbUrl = Deno.env.get("SUPABASE_DB_URL");
if (!dbUrl) throw new Error("plan: SUPABASE_DB_URL is not set (Supabase injects it into edge functions)");
const sql = postgres(dbUrl, { prepare: false, max: 1 });

Deno.serve((req) => handleRequest(req, { sql, now: () => new Date(), rng: Math.random }));
```

Connection model: Supabase injects `SUPABASE_DB_URL` into edge functions. Whether it is the direct
connection (port 5432) or a pooler URL is **unverified** here (the Supabase docs were not reachable from
this environment, and the value is never printed). Each isolate creates one client with `max: 1`, so
concurrent isolates each hold one connection; `prepare: false` keeps it compatible with a
transaction-mode pooler. If load grows, revisit: if the injected URL is direct, set a custom function
secret with the transaction pooler URL (port 6543) and read that instead, so many isolates cannot
exhaust direct connections. The gateway verifies the JWT
(`verify_jwt: true`, see the SECURITY-CRITICAL note at the top); the handler reads its claims without
re-verifying them and runs each request in one transaction as role `authenticated` with
`request.jwt.claims` set, so row-level security applies. The one exception is the dish of the day: clients have no
write grant on `day_picks` / `day_pick_items` / `day_pick_history`, so the `today_*` actions lock and write them as the
session user (`set local role none`, i.e. `postgres`, their owner), filtering every statement by the caller's
household id read under RLS, and switch back to `authenticated` for everything else. The planned move to a
low-privilege connection role must grant that role select/insert/update/delete on these three tables.

**Request**: `POST /functions/v1/plan`, headers `Authorization: Bearer <user access token>`,
`Content-Type: application/json`. `OPTIONS` returns 204 with CORS headers.

```jsonc
{ "action": "generate", "occasions": [{ "day": 1, "meal": "dinner", "occasion": "romantic_dinner" }] } // occasions optional
{ "action": "replace", "planId": "<uuid>", "day": 0, "meal": "dinner" }
{ "action": "replace", "planId": "<uuid>", "day": 0, "meal": "dinner", "recipeId": "<id>" } // undo of a swipe
{ "action": "get" }                       // the plan to show today (see below)
{ "action": "get", "date": "2026-12-03" } // the plan covering that date
{ "action": "get", "planId": "<uuid>" }   // that plan
{ "action": "today_pick", "meal": "dinner", "maxMinutes": 40, "occasion": "guests" } // see "Dish of the day"
{ "action": "today_reroll" }                    // another dish
{ "action": "today_reroll", "recipeId": "<id>" } // undo: back to a dish already shown
{ "action": "today_get" }
```

A plan is a week: day 0 is the day after the request (Prague calendar), days run 0..6. Each day has one slot per
meal of the plan's `mealTypes` (the household's `household_profile.meal_types` at creation, a non-empty subset of
`breakfast`, `lunch`, `snack`, `dinner`), in that grid order.

Validation (400 `bad_request`, with a `message` that names the field and never echoes input):
- `day`: an integer 0..6; `meal`: `breakfast`, `lunch`, `snack` or `dinner`; for `replace` also one of the plan's meals.
- `planId`: a UUID. `get`'s `date`: a real calendar date `YYYY-MM-DD`; `get` takes `planId` or `date`, not both.
- `recipeId` (`replace`, `today_reroll`): a non-empty string of at most 200 characters.
- Occasions: `birthday`, `guests`, `holiday`, `kids_party`, `romantic_dinner`, `movie_night`, `picnic`,
  `breakfast_in_bed`. At most one per (day, meal); the meal must be one of the household's `meal_types`; never on a
  `snack`; `breakfast_in_bed` only on `breakfast`, and `breakfast` takes no other occasion. On `lunch`/`dinner` the
  slot becomes a cook of a recipe with that occasion; `breakfast_in_bed` makes a quick breakfast.

**Response 200**: `{ "plan": PlanDto }`

```ts
interface WeekSlotDto {
  day: number; date: string;              // date = startsOn + day
  meal: "breakfast" | "lunch" | "snack" | "dinner";
  kind: "cook" | "leftover" | "quick" | "empty";
  recipeId: string | null;                // leftover: its cook's recipe; empty: null
  servings: number | null;                // cook: household × (1 + its leftovers); quick: household; else null
  cookOf: { day: number; meal: MealType } | null; // leftover: the slot of its cook; else null
  occasion: Occasion | null;
}
interface PlanDto {
  id: string; createdOn: string;          // Prague date of the request
  startsOn: string;                       // createdOn + 1 day
  mealTypes: MealType[]; minCooks: number;
  days: { day: number; date: string; slots: WeekSlotDto[] }[]; // 7 days, slots in grid order
  shopping: { items: /* productId, department, needed, packs, costCzk, checked */ []; totalCzk: number;
              leftovers: []; warnings: [] };
  overBudgetCzk: number;
  warnings: string[];                     // not_enough_recipes | repeats_allowed | missing_price | not_enough_cooks
}
```

Slot kinds:
- **cook**: lunch or dinner, cooked that day. It may cover up to 2 following lunch/dinner slots on its own day or
  the next one as **leftover** slots (none for a day-6 cook); its servings and ingredients include them.
- **leftover**: eats its cook's dish (`cookOf`); it adds nothing to the shopping list or the history.
- **quick**: breakfast or snack, a recipe of that meal taking at most 20 minutes; the same one at most twice a week,
  never twice on one day and never on adjacent days, whatever the meal (a recipe tagged both breakfast and snack
  counts across both). If the pool is too small this is relaxed with `repeats_allowed`: adjacent days first, then a
  third use, then (last resort) the same day; before the last resort a recipe is never on three days in a row.
- **empty**: nothing planned. A lunch/dinner the household's `cooks_per_week` cannot cover is empty, with warning
  `not_enough_cooks`; `minCooks` is the smallest number of cooks that would cover every lunch/dinner (occasion
  slots fixed as cooks). A slot no recipe fits is also empty, with `not_enough_recipes`.

How many cooks a week gets:
- Exactly `cooks_per_week`, capped at the number of lunch/dinner slots. When both lunch and dinner are planned, the
  cooks go on dinners where possible (a dinner feeds the next day's lunch), and leftovers are spread as evenly as
  the freshness rule allows.
- Every occasion on a lunch/dinner is a cook, so more occasions than `cooks_per_week` raise the cook count to the
  number of occasions.
- When the household can eat fewer distinct lunch/dinner recipes than `cooks_per_week` (many allergies, kid mode),
  the week gets that many cooks (never fewer than `minCooks`) with more leftovers, and warns `not_enough_recipes`.
- `minCooks` depends only on the meals and the occasions, so the app can compute it offline with core's
  `layoutWeek(mealTypes, cooksPerWeek, occasions).minCooks` to suggest a `cooks_per_week` when the user changes
  `meal_types`. For example the default 4 cooks with lunch+dinner give `not_enough_cooks` (`minCooks` 5); dinner
  only needs 4, lunch only 4.
- An occasion is lost if its slot ends up empty (rare: no recipe of that meal is left at all). The slot then has
  `occasion: null` and the week warns `not_enough_recipes`. If only the occasion's own recipes run out, a plain
  recipe of the meal is used and the slot keeps its occasion (also with `not_enough_recipes`).

The shopping list covers every cook and quick slot. `generate` saves a new plan for the caller's household (the
household its profile was read from; if the caller switched household meanwhile, the insert is rejected and the
call returns 500). `replace` swaps the recipe of one **cook** or **quick** slot for the next best recipe not
already in the week or previously rejected for that slot (or returns the plan unchanged with
`not_enough_recipes`); a cook's leftovers follow the new recipe and its servings stay. Replacing a leftover or an
empty slot returns 400 `not_replaceable`. With `recipeId` (the app's undo of a swipe-down), `replace` puts exactly
that recipe in the slot instead: it must fit the slot's meal (a quick slot also takes at most 20 minutes) and the
household's current allergens and kid mode, else 400 `not_eligible` and nothing changes; it need not be new to the
week or unrejected. Leftovers follow, servings stay, and the recipe being replaced joins the slot's rejects as on
any replace (so after an undo, the next swipe offers neither). The slot's current recipe, if still eligible, returns the plan
unchanged. On replace the shopping items are rebuilt (new ids); a product stays
ticked only if it was ticked before and its new `needed` is not larger than before.

Planning history (to avoid repeats) is built, for each `created_on` date in the last 28 days, from the latest plan
created that day (by `created_at`); earlier plans of the same day, already replaced by a regeneration, do not count.
The plan that is current when you regenerate is the latest of its day, so it **does** count: a regeneration avoids
the recipes of the plan it replaces (with `repeats_allowed` if the pool is too small). Each cook and quick slot of
those plans counts on its own date (`starts_on + day`) when that date is fewer than 21 days before the new plan's
first day, or later (dates on or after the new start count too). Leftovers do not count. Dishes of the day count too:
`day_pick_history` keeps the last dish shown on each Prague date (written on every pick, reroll and undo), and an entry
counts within the same 21-day window when its date is before a cutoff. For `generate` the cutoff is the new week's
first day (so a week planned today avoids today's dish), for `replace` the later of the plan's first day and today
(a plan that started days ago still avoids the dishes of those days), for `today_*` today (a new dish avoids
yesterday's, but a re-pick on the same day does not treat the dish it replaces as eaten). The planning catalog
omits recipe steps (`steps: []`); the app reads steps from `recipes` directly.

Warnings are plan-level and accumulate: `replace` keeps the plan's earlier warnings (dropping only a stale
`missing_price`) and adds its own, so the app cannot tell from `warnings` what one call changed. Compare the slot
before and after instead.

### `get`: which plan to show

`get` returns the same `PlanDto` as `generate` and `replace`, read from the stored plan, for the caller's household
only. A plan covers date D when `startsOn <= D <= startsOn + 6`.
- `{ "action": "get" }`: the plan covering today (Prague calendar); if several do (regenerations, overlapping
  weeks), the latest created. If none covers today, the latest created plan. A plan generated today starts
  tomorrow, so until then `get` shows the previous week's plan if it still covers today, else the new one.
- `{ "action": "get", "date": "YYYY-MM-DD" }`: the latest created plan covering D, or 404 `not_found`. This is
  the rule for "which plan to show for date D".
- `{ "action": "get", "planId": "<uuid>" }`: that plan, or 404 `not_found` if it does not exist or belongs to
  another household.
- No plan at all: 404 `not_found`. No household: 409 `no_household`.

Legacy plans (stored before `0007_meals_per_day.sql`) come back through the same DTO with: `startsOn = createdOn`
(day 0 is the creation day), `minCooks` 0, cooks with `servings: null`, and every row as `kind: "cook"`, including
the breakfast and lunch rows such plans stored (they show as cooks on those meals, and `mealTypes` lists every meal
a row has).

**Errors** (JSON `{ "error": code }`, plus `message` for `bad_request`): 400 `bad_request`, 400
`not_replaceable` (replace of a leftover or empty slot), 400 `not_eligible` (replace or today_reroll with a
`recipeId` that does not fit), 404 `not_found` (today_get / today_reroll without a dish of the day), 409
`no_recipes` (today_pick / today_reroll: no recipe of that meal passes the allergens and kid mode), 409 `plan_outdated` (replace on a plan that uses a
recipe since retired from the catalog: nothing is changed; the app should offer to regenerate the plan), 401
`unauthorized`
(missing or malformed token claims; the gateway also returns 401 without a valid JWT), 404
`plan_not_found` (replace), 404 `not_found` (get), 405 `method_not_allowed`, 409 `no_household`, 500 `internal`.

### Dish of the day (`today_*`)

"What to cook today" is separate from the week: one dish per household, kept until the next `today_pick`
(whatever its date), with its own shopping list. All three actions return `{ "pick": DayPickDto }`.

```ts
interface DayPickDto {
  pickedOn: string;                       // Prague date of the last today_pick / today_reroll
  createdAt: string;                      // ISO timestamp of the same
  meal: "breakfast" | "lunch" | "dinner";
  maxMinutes: 20 | 40 | null; occasion: Occasion | null; // the questions of the last today_pick
  recipeId: string;
  servings: number;                       // the household's servings
  seen: string[];                         // dishes shown in this pick, oldest first, the current one included
  shopping: { items: { productId, department, needed, packs, costCzk, checked, checkedBy }[]; totalCzk: number };
  warnings: string[];                     // repeats_allowed | missing_price
  relaxed: ("recent" | "time" | "occasion")[]; // questions given up to find the dish
}
```

- **`today_pick`** `{ meal, maxMinutes?, occasion? }`: `meal` is `breakfast`, `lunch` or `dinner`; `maxMinutes` is
  20, 40, or absent/null (any time); `occasion` absent/null or a known occasion, where `breakfast_in_bed` is only for
  breakfast and breakfast takes no other occasion (400 `bad_request` otherwise). Picks with core's `suggestDish`
  (the week's filters and score; the household's allergens, kid mode, favourites, pantry and 21-day history) and
  replaces the household's dish of the day; `seen` restarts as `[recipeId]`. When nothing fits all the questions,
  they are given up in core's order and listed in `relaxed`. 409 `no_recipes` if no recipe of the meal passes the
  allergens and kid mode.
- **`today_reroll`** `{}`: another dish for the same questions, not in `seen` while such a dish exists, appended
  to `seen`. Once every dish was shown the cycle restarts with warning `repeats_allowed`: `seen` becomes
  `[the dish replaced, the new one]`, and the new one is never the dish on screen unless it is the only one.
  404 `not_found` without a dish of the day.
- **`today_reroll`** `{ recipeId }` (undo): makes that dish current again if it is in `seen` and still fits the meal,
  allergens and kid mode (else 400 `not_eligible`). `seen` is unchanged; `relaxed` lists the questions the dish
  does not meet; the list is rebuilt.
- **`today_get`**: the dish of the day, or 404 `not_found`. The app shows a dish with `pickedOn` before today
  (Prague) and offers a new pick.
- Each pick and reroll locks the household's `day_picks` row first, so concurrent calls run one after another. The
  very first pick of a household has no row to lock yet: two concurrent first picks both compute a dish, and the
  second one's write waits on the first one's insert of the row (the row is upserted before the list), then
  overwrites it; the result is the second pick with a consistent list.
- **The list** is this dish alone at household servings, minus the pantry. On every pick, reroll or undo, a product
  the new dish still needs keeps its row (same `id`), `checked` and `checkedBy` (even if its quantity grew);
  products no longer needed are deleted; new ones start unchecked.

## Client contract (for the mobile app)

The app talks to Supabase directly with the user's session (PostgREST, RPC, Realtime) and calls the
`plan` function to generate, replace and read (`get`) plans. Everything below runs under row-level security as
role `authenticated`; every row is scoped to the caller's household (`my_household_id()`).

### Tables the app reads and writes

| Table | Read | Write |
| --- | --- | --- |
| `households` | `id, name, mode, created_at` | `update` of `name` only |
| `household_members` | members of the caller's household (`display_name` is null until set) | `update` of `display_name` on the caller's own row (trimmed, 1 to 40 characters); otherwise use the RPCs |
| `household_profile` | all columns | `update` of `adults, children, blocked_product_ids, blocked_group_ids, favorite_product_ids, disliked_product_ids, favorite_recipe_ids, store_ids, macro_preference, kid_mode, weekly_budget_czk, cooks_per_week, meal_types` |
| `pantry_items` | all columns | `insert (product_id, quantity)` (`household_id` defaults to the caller's), `update` of `quantity`, `delete` |
| `shopping_list_items` | all columns; `checked_by` is the user who last checked the item (null when unchecked) | `update` of `checked` only; a trigger sets `checked_by` to the caller on check and clears it on uncheck, clients cannot write it |
| `plans` | all columns; the shopping-list leftovers are `plans.leftovers`; `starts_on` (day 0), `meal_types` (the meals at creation), `min_cooks` | normally written by the `plan` function |
| `plan_slots` | `plan_id, position, day, meal, kind, recipe_id, occasion, cook_position, servings, ingredients` (with `recipes` for recipe views); one row per non-empty slot | normally written by the `plan` function |
| `day_picks` | the household's dish of the day (one row, `household_id` primary key): `picked_on, meal, max_minutes, occasion, recipe_id, servings, seen_recipe_ids, total_czk, warnings, relaxed, created_at` | none (written by the `plan` function) |
| `day_pick_items` | its shopping list: `id, pick_household_id, product_id, department, needed, packs, cost_czk, checked, checked_by` | `update` of `checked` only; `checked_by` is set by the same trigger as `shopping_list_items` |
| `day_pick_history` | `household_id, picked_on, recipe_id`: the last dish of the day shown on each date (planning history) | none |
| `recipes`, `recipe_ingredients`, `products`, `product_packs`, `allergy_groups`, `allergy_group_products`, `stores` | all columns (catalog; also readable by `anon`); recipe steps come from `recipes.steps` | none |

### Meals and week slots

- `household_profile.meal_types` (`0007_meals_per_day.sql`): `text[]`, a non-empty subset of `breakfast`, `lunch`,
  `snack`, `dinner` without duplicates (default `{dinner}`); the app edits it like the other profile columns. It
  applies from the next `generate`. New profiles default to `cooks_per_week = 4`, the 4 cooks that cover the 7
  default dinners (a cook feeds its own day and the next); with fewer, the week has empty dinners and
  `not_enough_cooks`.
- `plan_slots` rows: `position = day * 4 + index in [breakfast, lunch, snack, dinner]`, `kind` is `cook`, `leftover`
  or `quick`. Empty slots have no row: every (day, meal of `plans.meal_types`) without one is empty. A leftover row
  stores its cook's `recipe_id`, the cook's `position` in `cook_position`, `servings` null and `ingredients` `[]`.
  Cook and quick rows store `servings` and the scaled `ingredients`. Plans stored before 0007 have only `cook`
  rows (dinners on positions 0..6, lunches 7..13, breakfasts 14..20) without `servings`, and `meal_types` `{dinner}`;
  the `plan` function also shows the meals their rows have.
- Clients have no update grant on `plans.starts_on, meal_types, min_cooks` or `plan_slots.day, meal, kind,
  cook_position, servings`.

### Catalog columns

- `recipes.meal_types`: `text[]`, a subset of `breakfast`, `lunch`, `dinner`, `snack`, `dessert`. Every
  imported recipe has at least one; `'{}'` only on rows written outside the importer (such a recipe fits every
  meal). A plan slot uses a recipe with its own meal (a lunch cook a `lunch` recipe, a quick snack a `snack`
  recipe of at most 20 minutes), occasion slots included.
- `recipes.cuisine`: `international`, `slavic`, `czech` or `ukrainian` (null only outside the importer).
- `recipes.retired` (`0006_recipe_retired.sql`): `true` for a recipe that was dropped from the content but
  is kept because old plans still reference it. The planner never picks it. The app must hide retired
  recipes from browsing, search and favourites (`.eq("retired", false)`), but still show one when an old
  plan's slot points to it.
- `recipes.photo_path` (`0008_recipe_photos.sql`): the recipe's photo file name, `{recipeId}.webp`, or null
  (show a placeholder). Public URLs, no auth needed:
  `https://<ref>.supabase.co/storage/v1/object/public/recipe-photos/full/{photo_path}` (768×768) and
  `.../recipe-photos/thumb/{photo_path}` (320×320). Both are WebP with a **transparent background**: a
  top-down white plate cut out, centred with equal padding, so every plate has the same size in the frame.
  The app draws its own background and shadow. A photo is replaced in place under the same path when it is
  regenerated, so cache by URL with revalidation, not forever. Clients cannot write `photo_path` or the
  buckets; the private `photo-originals` bucket holds the raw generations and is not readable by clients.
- `products.protein, fat, carbs, kcal` are **per 100 base units** of `products.unit`: per 100 g for `g`,
  per 100 ml for `ml`, and **per 100 pieces** for `pcs` (divide by 100 for one piece). The piece weight
  (`pieceGrams` in the content) is not stored. Quantities in `recipe_ingredients`, `plan_slots.ingredients`,
  `pantry_items` and `shopping_list_items` use the same base unit.

### App obligations (Plan 4)

- **Open Food Facts attribution:** show «Data from Open Food Facts (ODbL)» with links to
  [openfoodfacts.org](https://world.openfoodfacts.org) and the licence,
  [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/), e.g. on the about or nutrition screen.
- **Coeliac notice:** next to gluten filtering, tell users with coeliac disease to check the labels of what
  they buy: naturally gluten-free grains (buckwheat, millet, rice) are not in the `gluten` group although
  Czech packs often carry a gluten trace warning.
- **May-contain policy:** allergen groups also list processed products whose labels warn of traces, so
  blocking a group over-blocks on purpose. Say so where users pick allergens.
- **Groups before single products:** offer allergen groups first and single products second. Blocking a
  group covers its trace products and everything made from them; blocking one product only reaches the
  products that list it as a component (`product_components`), not traces.

### Notes

- **Pantry upsert does not work**: `product_id` has no UPDATE grant, and PostgREST's upsert
  (`insert ... on conflict do update`) updates every inserted column. Insert, and on a unique violation
  (`23505`) update `quantity` with `.eq("product_id", id)`.
- **Which plan to show**: call `plan` with `{ "action": "get" }` (today) or `{ "action": "get", "date" }`; it
  returns the full `PlanDto`, empty slots and legacy plans included. Querying `plans` directly needs the same rule:
  the latest by `created_at` among the plans with `starts_on <= D <= starts_on + 6`.
- **Replace through the function only**: never change a recipe by updating `plan_slots.recipe_id` directly. A
  cook's leftovers store the cook's recipe too, so a direct write desyncs them, and the shopping list, totals,
  servings and rejected recipes are not updated.
- **Members can write their own household's plan rows directly** (`plans`, `plan_slots`,
  `shopping_list_items` insert/delete and the column updates granted in `0003_plans.sql`). This is by
  design: a household member may already change the household's profile and allergies, so there is
  nothing to protect from them. Other households' rows are invisible and unwritable.

### RPCs

Errors are raised as Postgres exceptions whose message is exactly the token (SQLSTATE `P0001`).

| RPC | Returns | Raises |
| --- | --- | --- |
| `my_household_id()` | `uuid` or null | none |
| `create_invite()` | `text`, an 8-character code valid for 7 days | `not_authenticated`, `account_required` (anonymous user), `no_household` |
| `accept_invite(p_code text)` | `jsonb`: `{"status":"joined","household_id":"<uuid>"}`, or `{"status":"invite_not_found"}` / `{"status":"invite_expired"}` | `not_authenticated`, `account_required`, `too_many_attempts` (10 or more failed attempts in the last hour) |
| `household_member_list()` | `table(user_id uuid, display_name text, is_me boolean, joined_at timestamptz)`, the caller's household members (SECURITY DEFINER, `authenticated` only) | none |
| `leave_household()` | `uuid` of the caller's new solo household | `not_authenticated` |
| `revoke_invites()` | `integer`, number of the household's invites deleted | `not_authenticated`, `no_household` |

`accept_invite` *returns* `invite_not_found` / `invite_expired` instead of raising them: every failed
attempt is recorded in `public.invite_attempts` for throttling, and a raise would roll that row back.
Codes are case-insensitive and trimmed. Accepting an invite to one's own household returns `joined` and
changes nothing. Use `revoke_invites()` when a code may have leaked.

**Confirm in the UI before `accept_invite` or `leave_household`** when the caller is the only member of
their household: joining another household or leaving deletes the old solo household with its profile,
plans, shopping list and pantry.

Family features need a full account (spec §7): anonymous users get `account_required` from
`create_invite` and `accept_invite`; they can still use everything else, including the `plan` function.

### The `plan` function

See [The `plan` function](#the-plan-function) above: `POST /functions/v1/plan` with the user's access
token, `{ "action": "generate", "occasions"?: [{ day, meal, occasion }] }` or
`{ "action": "replace", "planId", "day", "meal", "recipeId"? }` or `{ "action": "get", "planId"?, "date"? }`,
returning `{ "plan": PlanDto }`; and `today_pick`, `today_reroll`, `today_get`, returning `{ "pick": DayPickDto }`
(see [Dish of the day](#dish-of-the-day-today_)). Errors: 400 `bad_request` (with `message`), 400 `not_replaceable`,
400 `not_eligible`, 409 `no_recipes`, 409 `plan_outdated` (offer
to regenerate), 401 `unauthorized`, 404 `plan_not_found` (replace), 404 `not_found` (get), 405
`method_not_allowed`, 409 `no_household`, 500 `internal`; `today_*` answer 404 `not_found` without a dish of the
day. After any call, use the returned `PlanDto` (or `get` the
plan again) rather than patching local state.

### Realtime caveats

- `shopping_list_items`, `day_picks` and `day_pick_items` are in the `supabase_realtime` publication; `plans` and
  `plan_slots` are not.
- Dish of the day: subscribe to `day_pick_items` with the filter `pick_household_id=eq.<household id>` (and to
  `day_picks` with `household_id=eq.<household id>` to see a partner's new pick or reroll). Key items by
  `(pick_household_id, product_id)`; a product that stays across a reroll keeps its row and `id` (an `UPDATE`
  event), others come and go as `DELETE` / `INSERT`. On a `day_picks` change, call `today_get` rather than
  patching the list.
- Key items by `(plan_id, product_id)`, not by `id`: `replace` deletes and re-inserts the plan's items,
  so ids change.
- `DELETE` events carry only the primary key (`id`), so map ids to `(plan_id, product_id)` locally to
  drop the right row.
- When an item set changes (a burst of deletes and inserts for one plan), refetch that plan (`plans`,
  `plan_slots`, `shopping_list_items`), since the slot and total changes are not published.

## Dev seed

`supabase/seed/dev_seed.sql` holds 20 products and 10 recipes with `dev_` ids, names in cs/en/ru and
typical Czech supermarket pack prices. It is idempotent (`on conflict do nothing`). It is for local
development and the backend tests only. The live catalog comes from `npm run catalog:import`, which
deletes every `dev_` row that no plan, shopping list or pantry references (see [content.md](content.md)).
The live project has had no `dev_` rows since the first import (2026-11-30).
