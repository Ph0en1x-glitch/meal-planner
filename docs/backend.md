# Backend (Supabase)

The backend is a Supabase project (ref `ssmrmhapfpoflqtwccgr`, eu-west-1) with SQL migrations in
`supabase/migrations/` and one edge function, `plan`, in `supabase/functions/plan/`. The function's
logic lives in `packages/backend/src` (web-standard APIs only) and is bundled into
`supabase/functions/plan/backend.js`.

## Tests

```sh
npm test -w packages/core       # planner (pure TypeScript)
npm test -w packages/backend    # migrations, RLS, loaders, handler, bundle, dev seed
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
| `npm run db:migrate [-- --seed]` | Applies pending migrations in name order, each in one request with its tracking row; `--seed` also runs `supabase/seed/dev_seed.sql`. Re-running applies nothing. |
| `npm run auth:configure` | Enables email and anonymous sign-ins. |
| `npm run fn:deploy` | Runs the bundle, then deploys `plan` with `verify_jwt: true`. Expects status `ACTIVE`. |
| `npm run smoke` | Fresh anonymous user → `generate` → `replace` slot 0; prints status codes, slot count, warnings and total; then deletes the throwaway user (`-- --keep-user` keeps it). Exits non-zero unless both calls return 200 and slot 0 changed or `not_enough_recipes` was returned. |

Set `SUPABASE_PROJECT_REF` to target another project. The scripts use Node 22's `fetch`; the npm
scripts set `NODE_USE_ENV_PROXY=1` so `fetch` honours `HTTPS_PROXY` where one is configured.
No Supabase CLI, Docker or Deno is needed.

Migration tracking lives in `app_private.schema_migrations(name text primary key, applied_at timestamptz)`.
A failed migration rolls back with its tracking row and the script exits 1 with the API's response
body (after a best-effort `rollback;` request). Fix the migration file; never hand-edit the remote database.

Observed behaviour of the query endpoint (probed 2026-11-30): `begin; create temp table _probe(x int); select 1/0; commit;`
returned HTTP 400 `{"message":"Failed to run sql query: ERROR:  22012: division by zero\n"}`; the next
requests (`select count(*) from pg_class where relname = '_probe'` → 0, `select 1` → 1) returned 201 normally,
and `pg_backend_pid()` differed between consecutive requests. So each request runs on a fresh connection, a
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

`supabase/functions/plan/index.ts` connects with `postgres(Deno.env.get("SUPABASE_DB_URL"), { prepare: false, max: 1 })`
and serves `handleRequest`; it throws at start-up with a clear message if the variable is missing.

Connection model: Supabase injects `SUPABASE_DB_URL` into edge functions. Whether it is the direct
connection (port 5432) or a pooler URL is **unverified** here (the Supabase docs were not reachable from
this environment, and the value is never printed). Each isolate creates one client with `max: 1`, so
concurrent isolates each hold one connection; `prepare: false` keeps it compatible with a
transaction-mode pooler. If load grows, revisit: if the injected URL is direct, set a custom function
secret with the transaction pooler URL (port 6543) and read that instead, so many isolates cannot
exhaust direct connections. The gateway verifies the JWT
(`verify_jwt: true`); the handler reads its claims and runs each request in one transaction as role
`authenticated` with `request.jwt.claims` set, so row-level security applies.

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
  "slots": [{ "position": 0, "recipeId": "dev_pancakes", "occasion": null }],
  "shopping": { "items": [/* productId, department, needed, packs, costCzk, checked */],
                "totalCzk": 526.7, "leftovers": [], "warnings": [] },
  "overBudgetCzk": 0,
  "warnings": []                                          // not_enough_recipes | repeats_allowed | missing_price
}
```

`generate` saves a new plan for the caller's household; `replace` swaps one slot for the next best
recipe not already in the plan or previously rejected for that slot (or returns the plan unchanged
with `not_enough_recipes`).

**Errors** (JSON `{ "error": code }`, plus `message` for 400): 400 `bad_request`, 401 `unauthorized`
(missing or malformed token claims; the gateway also returns 401 without a valid JWT), 404
`plan_not_found`, 405 `method_not_allowed`, 409 `no_household`, 500 `internal`.

## Dev seed

`supabase/seed/dev_seed.sql` holds 20 products and 10 recipes with `dev_` ids, names in cs/en/ru and
typical Czech supermarket pack prices. It is idempotent (`on conflict do nothing`). The real catalog
(Plan 3) replaces it and deletes the `dev_` rows.
