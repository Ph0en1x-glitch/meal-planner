// npm run photos:sheets -- --pass N --out <dir> [--per 12]   (free: reads the local cutout cache)
import { join } from "node:path";
import { RunState } from "../packages/photos/src/index.ts";
import { loadContent } from "../packages/content/src/load.ts";
import { buildSheets, parseArgs, parsePass, parsePositiveInt } from "./lib/photos-cli.mjs";
import { CACHE_DIR, PHOTOS_DIR, runLocked } from "./lib/photos-env.mjs";
import { ROOT } from "./lib/supabase.mjs";

await runLocked(async () => {
  const a = parseArgs(process.argv.slice(2), { values: ["pass", "out", "per"], bools: [] });
  if (!a.out) throw new Error("--out <dir> is required");
  const c = loadContent(join(ROOT, "content"));
  await buildSheets({
    pass: parsePass(a.pass), outDir: a.out, per: parsePositiveInt(a.per, "per") ?? 12, state: new RunState(PHOTOS_DIR),
    recipes: c.recipes, products: c.products, cacheDir: CACHE_DIR,
    ids: { list: Object.keys(c.photoPrompts), prompts: c.photoPrompts },
  });
});
