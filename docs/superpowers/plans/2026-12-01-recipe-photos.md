# Recipe Photos Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every catalog recipe gets one recognisable top-down plate photo, cut out with transparency, stored in Supabase Storage and linked via `recipes.photo_path`. The whole part spends ≤ $37 on fal.ai.

**Architecture:**
- A new workspace package `packages/photos` holds the pure, tested pieces: prompt building, spend guard, fal client, image processing, manifest. Thin CLI scripts drive it.
- Content gains `content/photos/prompts.json` (descriptions) and `content/photos/manifest.json` (results). Both are validated by `packages/content`. `catalog:import` writes `photo_path` from the manifest.
- Migration 0008 adds the column and the buckets.
- The paid run is an operational task done by the controller, with vision QA by subagents.

**Tech Stack:**
- Node 22 ESM and TypeScript, run via vite-node like `catalog:import`.
- Vitest 2.
- `sharp` for image processing.
- fal.ai synchronous API (`https://fal.run/<model>`, `sync_mode: true`).
- Supabase Storage REST and Management API (`scripts/lib/supabase.mjs`).
- Local PG16 harness for SQL tests (`packages/backend/test/pg.ts` pattern).

**Spec:** `docs/superpowers/specs/2026-12-01-recipe-photos-design.md`

## Global Constraints

- **Hard budget.** Total part-4b spend ≤ $37.00 in the ledger, starting at $1.00 already spent. Any call that would exceed it is refused before sending.
- **Prices** (conservative constants):
  - `fal-ai/flux-2-pro` at 960×960: $0.035;
  - `fal-ai/nano-banana-2` at 1K: $0.08;
  - `fal-ai/birefnet/v2`: $0.01.
  - A model without a price may not be called.
- **fal errors.** On HTTP 402, or 403 with a balance or billing message, stop the whole run immediately. On 429, back off and retry up to 5 times. At most 2 concurrent fal requests.
- **fal auth.** Every fal request sends the header `Authorization: Key proxy-injected`; the proxy injects the real key. Images come back as `data:` URIs (`sync_mode: true`), because `*.fal.media` is blocked.
- **Prompt template** (verbatim):
  `Overhead top-down food photograph of {description}, served in a single round white ceramic plate centered on a pure white background, soft natural daylight from the top left, gentle soft shadow under the plate, appetizing, realistic home-cooked look, no text, no hands, no cutlery, no props`
- **Outputs.** WebP with alpha: `full` 768×768, `thumb` 320×320. The plate is cropped to its alpha bounding box, padded equally to a square with 4% padding, then resized.
- **Buckets:**
  - `photo-originals`: private, no client access. Raw generations go here: `{recipeId}/{pass}-{model}.png` or `.jpg`.
  - `recipe-photos`: public read, no client writes. Finished files go to `full/{recipeId}.webp` and `thumb/{recipeId}.webp`.
- **`photo_path`** is `{recipeId}.webp`, or null when missing.
- **Keys.** The Supabase service_role key comes from the Management API `/projects/{ref}/api-keys` and stays in memory only. It is never printed or written.
- **Git.** No images in git. Commit messages end with:
  ```
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_017MyXshvXw7GDS6Gkz4WzJ1
  ```
- **Live project `ssmrmhapfpoflqtwccgr`.** Only Task 5 touches it, and it stops on failure. Never hand-edit the remote.
- **Workflow.** No `git stash`. Work on branch `feat/photos`.

## Review Focus

1. **Crash mid-run** (container restart, 429 storm). Re-running resumes from the manifest and ledger without regenerating or re-billing finished recipes. Tested in Task 2 (`resumes without re-billing`).
2. **The ledger is the only budget truth, so it must be written *before* the result is used.** A call that fails after billing still counts. Tested in Task 2 (`records spend even when decode fails`).
3. **Cutout fails** (an almost-empty alpha, or the plate touching the frame edge). The recipe is flagged for QA, not silently uploaded. Tested in Task 3.
4. **Manifest and catalog drift.** If a recipe is removed or added, validation fails with the offending ids. A missing manifest entry means `photo_path` null; the import never crashes. Tested in Task 1.
5. **Description mentions an ingredient not in the recipe**, especially an allergen product name. A validator heuristic flags any allergen-group keyword in a description whose recipe lacks that group. Tested in Task 4.

---

### Task 1: Schema, manifest validation, import of `photo_path`

**Files:**
- Create: `supabase/migrations/0008_recipe_photos.sql`
- Modify: `packages/content/src/types.ts`, `load.ts`, `sql.ts`
- Create: `content/photos/manifest.json` (`{}`) and `content/photos/prompts.json` (`{}`)
- Test: `packages/content/test/photos.test.ts`, a new db test in the content db suite, and `packages/backend/test/catalog-schema.test.ts` (grants)

**Interfaces:**
- Produces:
  - `type PhotoEntry = { status: "ok" | "missing"; model?: string; pass?: 1 | 2 | 3; photoPath?: string; sha256?: string }`;
  - `Content.photos: Record<string, PhotoEntry>` and `Content.photoPrompts: Record<string, string>`;
  - `validatePhotos(c: Content): string[]` (error messages).

- [ ] **Step 1: Migration 0008.** Add `recipes.photo_path text null`, checked to match `^[a-z0-9_]+\.webp$`. Create the buckets and policies:
  - Bucket rows: `insert into storage.buckets (id, name, public) values ('recipe-photos','recipe-photos',true),('photo-originals','photo-originals',false) on conflict do nothing`.
  - Add no insert, update or delete policies for anon or authenticated on `storage.objects` for these buckets; service_role bypasses RLS.
  - Guard the bucket inserts with `if exists (select 1 from pg_namespace where nspname='storage')` so the local harness without storage still applies.
  - Grants: `photo_path` is select-only for clients, matching the existing recipe columns.
- [ ] **Step 2: Failing tests** in `photos.test.ts`:
  - `validatePhotos` returns errors naming an id in the manifest that is not in the catalog, a catalog id missing from `prompts.json`, an empty description, an `ok` entry without `photoPath === id + ".webp"`, and an unknown `status`.
  - A catalog with matching entries returns `[]`.
  - With both files at `{}`, `validatePhotos` reports only "missing prompt" errors. The real-catalog test asserts zero errors only after Task 4; until then mark it `it.todo`.
- [ ] **Step 3: Failing SQL test** in the db suite:
  - after import, `photo_path` equals `{id}.webp` for `ok` entries and null for `missing` or absent entries;
  - re-import changes 0 rows;
  - a non-catalog row's `photo_path` is untouched.
- [ ] **Step 4: Implement.**
  - `load.ts` reads the two JSON files (absent file → `{}`).
  - `recipeChunks` adds `photo_path` to the row, the upsert and the is-distinct-from tuple.
  - `catalog.test.ts` (or the loader) calls `validatePhotos` so `npm test` fails on drift. Prompt-missing errors stay non-fatal until Task 4 flips the switch: export `const PHOTOS_REQUIRED = false`, which Task 4 sets to true.
- [ ] **Step 5: Run.** Run `npm test -w packages/content` and `npm test -w packages/backend`; all should pass. Then commit `feat(photos): schema, manifest validation, photo_path import`.

### Task 2: `packages/photos` core: spend guard, fal client, manifest store

**Files:**
- Create: `packages/photos/package.json` (deps `sharp`; dev `vitest`, `typescript`, `@types/node`), `tsconfig.json`
- Create: `src/prices.ts`, `src/spend.ts`, `src/fal.ts`, `src/prompt.ts`, `src/state.ts`
- Create: `content/photos/spend.json` (`{"entries":[{"at":"2026-12-01","model":"bake-off","usd":1.00,"note":"model comparison"}]}`)
- Test: `packages/photos/test/*.test.ts`

**Interfaces:**
- Produces:
  - `PRICES: Record<string, number>`;
  - `class SpendLedger { constructor(path: string, capUsd = 37); total(): number; reserve(model: string, note: string): void }`. `reserve` throws `BudgetExceeded` if `total + PRICES[model] > cap`, throws `UnknownPrice` if the model has no price, and otherwise appends and saves synchronously *before* the call.
  - `buildPrompt(description: string): string`, which fills the template.
  - `falGenerate(model, input, ledger, fetchImpl = fetch): Promise<{ bytes: Buffer; mime: string }>`. It sends `sync_mode: true` and the auth header, and throws `FalBalanceError` on 402, or on 403 with a billing message.
  - `falRemoveBackground(png: Buffer, ledger, fetchImpl): Promise<Buffer>`, which posts the image to `fal-ai/birefnet/v2` as a `data:` URI.
  - `class RunState` over `content/photos/manifest.json` plus `content/photos/run-state.json` (QA verdicts and pass per id; committed): `pending(pass)`, `record(id, …)`, `markReject(id, reason)`.

- [ ] **Step 1: Failing tests:**
  - `spend.test.ts`:
    - `reserve` past the cap throws and does not write;
    - an unknown model throws;
    - the total includes the seeded $1.00;
    - entries survive reload.
  - `fal.test.ts`, with a fake fetch:
    - decodes the data URI to bytes;
    - 429 is retried, then succeeds;
    - 402 → `FalBalanceError`;
    - `records spend even when decode fails`;
    - the request has the `Authorization: Key proxy-injected` header and `sync_mode:true`;
    - flux input contains `image_size:{width:960,height:960}`.
  - `prompt.test.ts`: the template is exact.
  - `state.test.ts`: `resumes without re-billing`. After `record` and a reload, `pending(1)` excludes the id, and a fake fetch is never called for it.
- [ ] **Step 2: Implement** to pass. Run `npm test -w packages/photos`; it should pass. Add `photos` to the root workspaces if it is not already globbed. Commit `feat(photos): spend ledger, fal client, run state`.

### Task 3: Processing and storage upload

**Files:**
- Create: `packages/photos/src/process.ts`, `src/storage.ts`, `src/sheet.ts`
- Test: `packages/photos/test/process.test.ts`, `sheet.test.ts`

**Interfaces:**
- Produces:
  - `normalizeCutout(rgba: Buffer): Promise<{ full: Buffer; thumb: Buffer; flags: string[] }>`. It crops to the alpha bounding box (alpha > 16), pads 4% to a square and resizes to 768 and 320 WebP (quality 82, alpha kept). Flags:
    - `"empty_alpha"` if the opaque area is under 15% of the frame;
    - `"touches_edge"` if the bbox touches the source frame edge;
    - `"not_round"` if the bbox aspect is outside 0.85–1.18.
  - `uploadObject(bucket, path, bytes, contentType, serviceKey): Promise<void>`. It uses `PUT {PROJECT_URL}/storage/v1/object/{bucket}/{path}` with `x-upsert: true`.
  - `getServiceKey(): Promise<string>`, from the Management API; never logged.
  - `contactSheet(items: {id, title, image: Buffer}[], cols = 4): Promise<Buffer>`, a JPEG grid with id and title captions.

- [ ] **Step 1: Failing tests**, using synthetic images built with sharp:
  - a centered opaque disc on a transparent 960² image → output 768² and 320², no flags, and the disc's diameter is about 92% of the output;
  - a disc touching the left edge → `touches_edge`;
  - a tiny dot → `empty_alpha`;
  - a 2:1 ellipse → `not_round`;
  - `contactSheet` with 5 items returns a JPEG whose width is 4 × cell.
- [ ] **Step 2: Implement** to pass. Commit `feat(photos): cutout normalization, storage upload, contact sheets`.

### Task 4: Descriptions for all recipes

**Files:**
- Modify: `content/photos/prompts.json` (483 entries)
- Modify: `packages/content/src/load.ts` (`PHOTOS_REQUIRED = true`) and the photos test (todo → real)
- Test: `packages/content/test/photos.test.ts`

- [ ] **Step 1: Failing test, `allergen keyword heuristic`.** For each description, flag a keyword from a fixed map (shrimp/prawn → crustaceans; nut/almond/walnut/hazelnut/cashew/pistachio → tree nuts; peanut; cheese/cream/butter/milk/yogurt → milk; egg → eggs; fish/salmon/tuna/cod → fish; sesame; soy/tofu; mussel/squid → molluscs; wheat/bread/pasta/noodle/dumpling/flour → gluten) when the recipe has no product in the matching allergy group.
  - The test reports offending ids.
  - Exceptions are allowed only through an explicit `content/photos/allowed-keywords.json` list `{id: [keyword]}`, with a reason, for words like "cream-coloured".
- [ ] **Step 2: Write descriptions.**
  - **Language:** English.
  - **Length:** 15–45 words.
  - **Content:** what is visibly on the plate, shapes and colours, the serving vessel if not a flat plate (soup → deep plate, drink/smoothie → glass), and garnish only if it is in the ingredients.
  - **Source:** the recipe's `name.en` plus its ingredient product names.
  - **No brand names, no text.**
- [ ] **Step 3: Flip the switch.** Set `PHOTOS_REQUIRED = true`. Run `npm test -w packages/content`; it should pass with 0 photo errors. Commit `content(photos): visual descriptions for all recipes`.

### Task 5: Paid run, QA, upload, live import, docs (controller-operated)

**Files:**
- Create: `scripts/photos-generate.mjs`, `scripts/photos-process.mjs`, `scripts/photos-sheets.mjs`
- Modify: root `package.json` scripts (`photos:generate`, `photos:process`, `photos:sheets`; run with vite-node, `NODE_USE_ENV_PROXY=1`), `docs/backend.md`
- Updated during the run: `content/photos/manifest.json`, `run-state.json`, `spend.json`

**Interfaces:**
- Consumes everything from Tasks 1–4.
- CLI:
  - `photos:generate --pass 1|2|3 [--limit N] [--ids a,b]`:
    - pass 1 uses flux-2-pro on all pending ids;
    - passes 2 and 3 use nano-banana-2 on rejected ids;
    - each original is uploaded to `photo-originals` immediately, then the state is recorded.
  - `photos:process [--ids]`: downloads originals, removes the background (birefnet, billed via the ledger), normalizes, uploads to `recipe-photos`, and writes `ok` entries with sha256. Flagged ids become rejects.
  - `photos:sheets --pass N --out <scratchpad dir>`: writes contact sheets of processed results, cutouts shown on a light grey background.

- [ ] **Step 1: Write the scripts.** Smoke-test them against a fake fetch only, with no paid calls. Commit.
- [ ] **Step 2: Migrate live.** Run `npm run db:migrate`, which applies 0008. Verify the buckets exist with `runSql` and that the column exists.
- [ ] **Step 3: First batch.** Run `npm run photos:generate -- --pass 1 --limit 24`, then `photos:process`, then `photos:sheets`. The controller inspects the sheets. If style or cutout is systematically bad, fix the template or processing before continuing; this costs no extra money.
- [ ] **Step 4: Pass 1, the rest.** Run `npm run photos:generate -- --pass 1`, then process.
- [ ] **Step 5: QA.** Vision subagents in parallel batches of about 60 photos each read the sheets, together with each recipe's name and ingredients. They write a verdict per id to `run-state.json`, with these reject reasons:
  - `wrong_dish`;
  - `extra_ingredient`;
  - `artifact_or_text`;
  - `cropped`;
  - `not_top_down`;
  - `multiple_plates`;
  - `bad_cutout`.
- [ ] **Step 6: Passes 2 and 3.** Run `photos:generate -- --pass 2` for the rejects, then process and QA. Then `--pass 3` for the remaining rejects. A recipe that is still rejected becomes `missing`. Stop at any point the ledger refuses; the remaining ids become `missing`.
- [ ] **Step 7: Live import.** Run `npm run catalog:import`. Verify `select count(*) filter (where photo_path is not null) from recipes` matches the `ok` count. Fetch one public URL and check for HTTP 200 and `image/webp`.
- [ ] **Step 8: Docs.** Update `docs/backend.md` with the public URL format (`https://<ref>.supabase.co/storage/v1/object/public/recipe-photos/{full|thumb}/{photo_path}`), the meaning of null (show a placeholder), and the transparent background (the app draws the shadow). Commit the manifest, state, ledger and docs. Push.
