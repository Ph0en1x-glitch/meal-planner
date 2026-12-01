// npm run photos:generate -- --pass 1|2|3 [--limit N] [--ids a,b] [--concurrency 2] [--prompt-overrides file.json]
// PAID: calls fal. Stops cleanly (exit 1) when the budget cap or the fal balance is hit.
import { join } from "node:path";
import { SpendLedger, RunState, getServiceKey } from "../packages/photos/src/index.ts";
import { parseArgs, parseIds, parsePass, runGenerate } from "./lib/photos-cli.mjs";
import { CACHE_DIR, PHOTOS_DIR, readJson } from "./lib/photos-env.mjs";

const a = parseArgs(process.argv.slice(2));
const pass = parsePass(a.pass);
const prompts = readJson(join(PHOTOS_DIR, "prompts.json"));
const overrides = a["prompt-overrides"] ? readJson(a["prompt-overrides"]) : {};
const ledger = new SpendLedger(join(PHOTOS_DIR, "spend.json"));
const r = await runGenerate({
  pass, prompts, overrides, ledger, state: new RunState(PHOTOS_DIR),
  ids: parseIds(a.ids), limit: a.limit ? Number(a.limit) : undefined,
  concurrency: a.concurrency ? Number(a.concurrency) : 2,
  serviceKey: await getServiceKey(), cacheDir: CACHE_DIR,
});
if (r.fatal) { console.error(`stopped: ${r.fatal.message}`); process.exit(1); }
