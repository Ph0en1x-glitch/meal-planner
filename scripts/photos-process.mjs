// npm run photos:process -- [--ids a,b] [--pass N]
// PAID: background removal via fal (cached locally in .photos-cache). Uploads webp to recipe-photos.
import { join } from "node:path";
import { SpendLedger, RunState, getServiceKey } from "../packages/photos/src/index.ts";
import { checkIds, parseArgs, parseIds, parsePass, runProcess } from "./lib/photos-cli.mjs";
import { CACHE_DIR, PHOTOS_DIR, readJson, runLocked } from "./lib/photos-env.mjs";

await runLocked(async () => {
  const a = parseArgs(process.argv.slice(2), { values: ["ids", "pass"], bools: [] });
  const allIds = Object.keys(readJson(join(PHOTOS_DIR, "prompts.json")));
  return runProcess({
    ids: checkIds(parseIds(a.ids), allIds), pass: a.pass ? parsePass(a.pass) : undefined, allIds,
    state: new RunState(PHOTOS_DIR), ledger: new SpendLedger(join(PHOTOS_DIR, "spend.json")),
    serviceKey: await getServiceKey(), cacheDir: CACHE_DIR,
  });
});
