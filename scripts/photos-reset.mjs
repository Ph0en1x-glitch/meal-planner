// npm run photos:reset -- --ids a,b   Forgets run-state, manifest entry and local cache files for those ids.
// Does not touch the spend ledger; uploaded storage objects are left (later upserts overwrite them).
import { join } from "node:path";
import { RunState } from "../packages/photos/src/index.ts";
import { checkIds, parseArgs, parseIds, resetIds } from "./lib/photos-cli.mjs";
import { CACHE_DIR, PHOTOS_DIR, readJson, runLocked } from "./lib/photos-env.mjs";

await runLocked(async () => {
  const a = parseArgs(process.argv.slice(2), { values: ["ids"], bools: [] });
  const ids = checkIds(parseIds(a.ids), Object.keys(readJson(join(PHOTOS_DIR, "prompts.json"))));
  if (!ids?.length) throw new Error("--ids a,b is required");
  resetIds({ ids, state: new RunState(PHOTOS_DIR), cacheDir: CACHE_DIR });
});
