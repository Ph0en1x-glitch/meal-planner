// npm run photos:process -- [--ids a,b] [--pass N]
// PAID: background removal via fal (cached locally in .photos-cache). Uploads webp to recipe-photos.
import { join } from "node:path";
import { SpendLedger, RunState, getServiceKey } from "../packages/photos/src/index.ts";
import { parseArgs, parseIds, runProcess } from "./lib/photos-cli.mjs";
import { CACHE_DIR, PHOTOS_DIR, readJson } from "./lib/photos-env.mjs";

const a = parseArgs(process.argv.slice(2));
const r = await runProcess({
  ids: parseIds(a.ids), pass: a.pass ? Number(a.pass) : undefined, allIds: Object.keys(readJson(join(PHOTOS_DIR, "prompts.json"))),
  state: new RunState(PHOTOS_DIR), ledger: new SpendLedger(join(PHOTOS_DIR, "spend.json")),
  serviceKey: await getServiceKey(), cacheDir: CACHE_DIR,
});
if (r.fatal) { console.error(`stopped: ${r.fatal.message}`); process.exit(1); }
