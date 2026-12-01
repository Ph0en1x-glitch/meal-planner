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
`test/dev-seed.test.ts` checks the dev seed is idempotent and supports a default 3-slot plan plus a
replacement.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run bundle` | esbuild `packages/backend/src/index.ts` → `supabase/functions/plan/backend.js` (ESM, platform neutral, `postgres` external). Fails if the bundle imports `postgres` or a Node built-in. Commit the result. |
| `npm run db:migrate [-- --seed]` | Applies pending migrations in name order, each in one request with its tracking row and sha256 checksum. Re-running applies nothing. Exits 1 if an applied file's checksum changed. `--seed` also runs `supabase/seed/dev_seed.sql`: **dev only**, never on the live project (the next `catalog:import` deletes those rows again). |
| `npm run catalog:import [-- --purge-dev-plans]` | Imports the real catalog from `content/` (see [content.md](content.md)). Refuses to run if the content has validation errors. Idempotent: a re-run changes 0 rows. |
| `npm run auth:configure` | Enables email and anonymous sign-ins. |
| `npm run fn:deploy` | Runs the bundle, then deploys `plan` with `verify_jwt: true`. Exits 1 unless the response has status `ACTIVE` **and** `verify_jwt === true`. |
| `npm run smoke` | Fresh anonymous user → `generate` → `replace` slot 0; prints status codes, slot count, warnings and total; then deletes the throwaway user (`-- --keep-user` keeps it). Exits non-zero unless both calls return 200 and slot 0 changed or `not_enough_recipes` was returned. |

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
| Auth config | `PATCH /projects/{ref}/config/auth`, JSON `{"external_email_enabled": true, "external_anonymous_users_enabled": true}` (HTTP 200). |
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
`request.jwt.claims` set, so row-level security applies.

**Request**: `POST /functions/v1/plan`, headers `Authorization: Bearer <user access token>`,
`Content-Type: application/json`. `OPTIONS` returns 204 with CORS headers.

```jsonc
{ "action": "generate", "occasions": [{ "slot": 0, "occasion": "romantic_dinner" }] } // occasions optional
{ "action": "replace", "planId": "<uuid>", "slot": 0 }
```

Occasions: `birthday`, `guests`, `holiday`, `kids_party`, `romantic_dinner`, `movie_night`,
`picnic`, `breakfast_in_bed`. For `generate`, slots must be unique and within the household's
`cooks_per_week`.

**Response 200**: `{ "plan": PlanDto }`

```jsonc
{
  "id": "<uuid>", "createdOn": "YYYY-MM-DD",              // Prague date
  "slots": [{ "position": 0, "recipeId": "r_cz_bramboracka", "occasion": null }],
  "shopping": { "items": [/* productId, department, needed, packs, costCzk, checked */],
                "totalCzk": 526.7, "leftovers": [], "warnings": [] },
  "overBudgetCzk": 0,
  "warnings": []                                          // not_enough_recipes | repeats_allowed | missing_price
}
```

`generate` saves a new plan for the caller's household (the household its profile was read from; if the
caller switched household meanwhile, the insert is rejected and the call returns 500); `replace` swaps one slot for the next best
recipe not already in the plan or previously rejected for that slot (or returns the plan unchanged
with `not_enough_recipes`). On replace the shopping items are rebuilt (new ids); a product stays ticked
only if it was ticked before and its new `needed` is not larger than before.

Planning history (to avoid repeats) covers the last 21 days and counts only the latest plan
(by `created_at`) per `created_on` date, so discarded regenerations do not count. The planning catalog
omits recipe steps (`steps: []`); the app reads steps from `recipes` directly.

**Errors** (JSON `{ "error": code }`, plus `message` for 400): 400 `bad_request`, 401 `unauthorized`
(missing or malformed token claims; the gateway also returns 401 without a valid JWT), 404
`plan_not_found`, 405 `method_not_allowed`, 409 `no_household`, 500 `internal`.

## Client contract (for the mobile app)

The app talks to Supabase directly with the user's session (PostgREST, RPC, Realtime) and calls the
`plan` function only to generate or replace plans. Everything below runs under row-level security as
role `authenticated`; every row is scoped to the caller's household (`my_household_id()`).

### Tables the app reads and writes

| Table | Read | Write |
| --- | --- | --- |
| `households` | `id, name, mode, created_at` | `update` of `name` only |
| `household_members` | members of the caller's household | none (use the RPCs) |
| `household_profile` | all columns | `update` of `adults, children, blocked_product_ids, blocked_group_ids, favorite_product_ids, disliked_product_ids, favorite_recipe_ids, store_ids, macro_preference, kid_mode, weekly_budget_czk, cooks_per_week` |
| `pantry_items` | all columns | `insert (product_id, quantity)` (`household_id` defaults to the caller's), `update` of `quantity`, `delete` |
| `shopping_list_items` | all columns | `update` of `checked` only |
| `plans` | all columns; the shopping-list leftovers are `plans.leftovers` | normally written by the `plan` function |
| `plan_slots` | `plan_id, position, recipe_id, occasion, ingredients` (with `recipes` for recipe views) | normally written by the `plan` function |
| `recipes`, `recipe_ingredients`, `products`, `product_packs`, `allergy_groups`, `allergy_group_products`, `stores` | all columns (catalog; also readable by `anon`); recipe steps come from `recipes.steps` | none |

### Catalog columns

- `recipes.meal_types`: `text[]`, a subset of `breakfast`, `lunch`, `dinner`, `snack`, `dessert`. Every
  imported recipe has at least one; `'{}'` only on rows written outside the importer. Regular plan slots
  use `lunch`/`dinner` recipes, `breakfast_in_bed` uses `breakfast`, other occasions are unfiltered.
- `recipes.cuisine`: `international`, `slavic`, `czech` or `ukrainian` (null only outside the importer).
- `recipes.retired` (`0006_recipe_retired.sql`): `true` for a recipe that was dropped from the content but
  is kept because old plans still reference it. The planner never picks it. The app must hide retired
  recipes from browsing, search and favourites (`.eq("retired", false)`), but still show one when an old
  plan's slot points to it.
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
- **Latest plan**: `select * from plans order by created_at desc limit 1` (several plans can share a
  `created_on` date after regenerations; the latest by `created_at` is current).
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
token, `{ "action": "generate", "occasions"?: [...] }` or `{ "action": "replace", "planId", "slot" }`,
returning `{ "plan": PlanDto }`. Errors: 400 `bad_request` (with `message`), 401 `unauthorized`, 404
`plan_not_found`, 405 `method_not_allowed`, 409 `no_household`, 500 `internal`. After either call, use the
returned `PlanDto` (or refetch the plan) rather than patching local state.

### Realtime caveats

- Only `shopping_list_items` is in the `supabase_realtime` publication; `plans` and `plan_slots` are not.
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
