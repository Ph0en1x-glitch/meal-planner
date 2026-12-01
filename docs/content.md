# Content catalog

The real catalog (products, allergen groups, recipes) lives as JSON in the repo under `content/`. It is
validated by tests, measured by a coverage report and imported into the live Supabase project by an
idempotent script. Backend contract: [backend.md](backend.md).

## Layout

```
content/
  allergy-groups.json   the 14 EU allergen groups: [{ id, name, productIds }]
  products/*.json       products by department (plus extra-*.json top-ups); each file is an array
  recipes/*.json        recipes by cuisine and authoring batch; each file is an array
```

Files in a directory are read in name order and concatenated, so splitting or renaming files changes
nothing. `packages/content` (`src/load.ts`) exports `loadContent(dir)` and `validateContent(content)`;
types are in `src/types.ts`.

- **Product:** `id`, `name` `{ru, cs, en}`, `unit` (`g`, `ml` or `pcs`), `department` (fixed enum),
  `per100` macros per 100 g or 100 ml, `pieceGrams` for `pcs` products, `packs` `[{size, priceCzk}]`
  (integer size in the base unit), optional `components` (product ids, so blocking propagates). The
  loader converts `pcs` macros to core's "per 100 base units" (= per 100 pieces).
- **Recipe:** `id` (`r_…`), `name` and every step in ru/cs/en, `minutes`, `servings`, `kidFriendly`,
  `occasions`, `mealTypes` (non-empty subset of breakfast, lunch, dinner, snack, dessert; side salads,
  aspics and cold starters are `snack`, since regular plan slots take `lunch`/`dinner` recipes and the
  simulations require at least 250 kcal per serving there), `cuisine`
  (international, slavic, czech, ukrainian), `ingredients` `[{productId, quantity}]` in base units.
- **Allergy group:** `id` (one of the 14 EU ids), `name`, `productIds`.

## Validate, coverage, import

```sh
npm test -w packages/content     # validation of content/, coverage targets, planner simulations, import SQL
npm run typecheck -w packages/content
npm run content:coverage         # prints shares by cuisine, meal type, occasion, allergen-free counts
npm run catalog:import           # imports content/ into the live project (Management API)
```

`validateContent` runs core's `validateCatalog` (locales, numbers, packs, macro/kcal agreement, unknown
ids, component cycles) plus the authored-content rules (id patterns, no `dev_` ids, departments,
cuisine, meal types, ranges, `pieceGrams`, no duplicate pack sizes within a product, no duplicate
ingredients within a recipe). The content test suite runs in two passes: plain tests with
no database, then `test/sql.test.ts` (`vitest.db.config.ts`), which applies the import SQL to the
backend's throwaway PostgreSQL 16 with all migrations.

### `npm run catalog:import [-- --purge-dev-plans]`

`scripts/import-catalog.mjs` loads `content/`, **refuses to run if `validateContent` reports any
error or `validatePhotos` reports a photo error** (`importRefusal` in `packages/content/src/load.ts`; warnings do not block, and `photoWarnings` are printed before the import), then applies the chunks from `buildImportSql` (`packages/content/src/sql.ts`) in order through
the Management API. Each chunk is one transaction (`begin; … commit;`) of at most 300 KB:

1. products: upsert, replace their `estimate` packs;
2. product components (after all products exist);
3. allergy groups: upsert, replace the members that are content products (kept stale products keep their
   memberships until they are deleted);
4. recipes (at most 100 per chunk, fewer when the chunk would exceed the size budget): upsert all
   columns including `meal_types` and `cuisine`, set `retired = false`, replace ingredients;
5. cleanup: delete `dev_` rows and catalog rows absent from the content, **except rows still
   referenced by user data** (`plan_slots`, `shopping_list_items`, `pantry_items`), by a kept recipe,
   or as a component of a kept product (packs, components and group members cascade with their
   product); mark the kept stale recipes `retired = true` (the planner skips them); drop allergy groups
   absent from the content.

Values never enter SQL text directly: each batch travels as JSON inside a dollar-quoted literal whose
tag is checked not to occur in the data, and is read back with `jsonb_to_recordset`. Updates only touch
rows whose values differ, so a re-run reports 0 changed rows.

The script prints each chunk's counts (rows upserted/deleted, and the **skipped** stale ids that are
still referenced), the total rows changed, the final catalog counts and any remaining `dev_` ids. A
failed chunk rolls back on its own; earlier chunks stay applied and a re-run finishes the job.

`--purge-dev-plans` first deletes plans that use a `dev_` recipe or list a `dev_` product, and pantry
rows on `dev_` products, so the `dev_` rows can go too. It is the only escape hatch and touches `dev_`
rows only. It deletes user data: use it only while the project has no real users. Catalog rows that real
plans reference are never deleted: a recipe dropped from the content stays, marked `retired`, until no plan
uses it, and its stale products stay with their allergen-group memberships.

### Photos

Each catalog recipe needs a description in `content/photos/prompts.json` (English, 15–45 words; the
allergen-keyword test in `packages/content/test/photo-keywords.test.ts` applies). Import refuses a catalog
recipe without one, an empty one, an `ok` manifest entry whose `photoPath` is not `{id}.webp`, or an unknown
status. A recipe with no manifest entry or `missing` imports with `photo_path` null.

Adding a recipe: write its prompt, then `photos:generate --pass 1` → `photos:process` → `photos:sheets` plus
visual QA → `photos:verdicts` → `photos:generate` pass 2/3 for the rejects → `photos:verdicts --finalize` →
`catalog:import`. See [backend.md](backend.md#scripts) for the commands.

Retiring a recipe leaves its manifest and prompt entries behind as **warnings** (printed by the import, never
blocking), and the retired row keeps its `photo_path`. To clean up, run `photos:reset --ids a,b`, then delete
the prompt. An absent `content/photos/manifest.json` prints "no photo manifest: every photo_path will be
cleared".

The first live import ran on 2026-11-30 (373 products, 14 allergen groups, 480 recipes). It removed all
20 `dev_` products and 10 `dev_` recipes; no purge was needed.

## Allergen rules (conservative)

- **"May contain" counts.** Processed products whose Czech labels list an allergen as a possible trace
  (sausages, bouillon, chocolate, biscuits, toast bread, dry pasta with "může obsahovat vejce", breads
  with sesame traces, chips…) are listed directly in that allergen's group. Over-blocking is the safe
  side; the cost is fewer processed-food recipes for allergic users.
- Allergens are listed in the group's `productIds` directly; composite products also list their
  `components` (e.g. a pizza made with salami), so blocking an allergen blocks every product that
  contains a member.
- **Derived products list their base product** in `components`, so blocking a single product (not only a
  group) reaches what is made from it: dairy products ← `milk`, `tahini`/`sesame_oil` ← `sesame_seeds`,
  `crab_sticks` ← `pollock_fillet`, `eggs`, `wheat_flour`, `smoked_salmon` ← `salmon_fillet`, stock cubes and
  `veg_seasoning` ← `celeriac`, `semolina`/`bulgur` ← `wheat_flour` (the stand-in for wheat; pasta and
  couscous reach it through `semolina`). Do not create cycles (`butter` ← `whipping_cream` ← `milk`).
- `gluten_free_flour` is in `lupin` (it may contain lupin flour).
- **Naturally gluten-free grains are not in `gluten`** (buckwheat/pohanka, millet, rice, rice cakes),
  even though Czech packs often carry a "may contain gluten" trace warning. Listing them would leave too
  few gluten-free recipes. **People with coeliac disease must check the labels of what they buy**; the
  app must say so next to gluten filtering.
- Recipe steps never mention foods that are not in the ingredient list, so allergen filtering by
  ingredients is complete.

## Prices

Pack prices are **estimates** of typical 2026 prices at Albert, Lidl, Kaufland, Billa and Penny in
Czechia (`product_packs.source = 'estimate'`). They are good enough for a weekly budget, not for exact
receipts. Real prices may later be stored under another `source`; the importer only replaces `estimate`
packs.

## Open Food Facts cross-check

Product nutrition is cross-checked against Open Food Facts (OFF) with `npm run off:check`
(`scripts/off-check.mjs`).

**Attribution:** «Data from Open Food Facts (ODbL)», see [openfoodfacts.org](https://world.openfoodfacts.org),
licence [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/).
The ODbL licence applies to the Open Food Facts database, so any numbers derived from it carry the
attribution. The app must show it (see "App obligations" in [backend.md](backend.md)).
`content/off-cache.json` is an extract of the Open Food Facts database and is itself under the ODbL: if it is
ever published (for example in a public repository), it must be published under the ODbL with this
attribution (share-alike).

- **How to run:** `npm run off:check`. It is resumable: results are cached in `content/off-cache.json`
  after every lookup, so an interrupted run continues where it stopped (products cached as `error` are
  retried). A full run takes about 17 minutes. It then writes `content/off-report.md`. Resolutions typed in
  the report's last column are preserved on re-runs.
- **Endpoint:** the search-a-licious API, `https://search.openfoodfacts.org/search?q=<name>&fields=code,nutriments,countries_tags`.
  The product's `cs` name is queried first (the `en` name if that gives no usable hit). Hits without kcal are
  ignored; hits tagged `en:czech-republic` are preferred; the median of up to 5 hits is compared. The
  request uses `page_size=20` (not 5) because many OFF records lack nutriments; the first 5 usable hits
  are kept.
- **Throttle:** at most 30 requests per minute, with User-Agent `meal-planner-catalog-check/1.0`. On
  429/5xx it backs off exponentially (5 s, 10 s, 20 s) and gives up after 3 retries (product marked `error`).
- **Network:** Node needs `NODE_USE_ENV_PROXY=1` (the npm script sets it); only `search.openfoodfacts.org`
  must be reachable.
- **What is cached:** only numbers (per 100 g or ml) and OFF product codes, never OFF text (ODbL).
- **Offline mode:** `npm run off:check -- --report-only` rebuilds the report from the cache with no network
  calls. Missing OFF macros are stored as `null` and skipped by the flag rule.
- **Report:** lists products whose kcal differs by more than 25%, or protein/fat/carbs by more than 5 g per
  100 g, or that have no match. Composite products are skipped. Every row carries a resolution
  (`fixed`, `kept: wrong match`, `no match`).
- **Caveat:** OFF text search is noisy for generic items; it often returns dried, prepared or branded
  variants. Flags are a prompt for review, not automatic corrections.
