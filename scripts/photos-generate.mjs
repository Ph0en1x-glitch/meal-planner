// npm run photos:generate -- --pass 1|2|3 [--limit N] [--ids a,b] [--concurrency 1|2] [--prompt-overrides file.json]
// PAID: calls fal. Stops (exit 1) on budget/balance/unknown price or 3 consecutive failures; exit 2 if any id failed.
import { join } from "node:path";
import { SpendLedger, RunState, getServiceKey } from "../packages/photos/src/index.ts";
import { checkIds, parseArgs, parseIds, parsePass, parsePositiveInt, runGenerate } from "./lib/photos-cli.mjs";
import { CACHE_DIR, PHOTOS_DIR, readJson, runLocked } from "./lib/photos-env.mjs";

await runLocked(async () => {
  const a = parseArgs(process.argv.slice(2), { values: ["pass", "limit", "ids", "concurrency", "prompt-overrides"], bools: [] });
  const pass = parsePass(a.pass);
  const prompts = readJson(join(PHOTOS_DIR, "prompts.json"));
  const ids = checkIds(parseIds(a.ids), Object.keys(prompts));
  const limit = parsePositiveInt(a.limit, "limit");
  const concurrency = parsePositiveInt(a.concurrency, "concurrency", 2) ?? 2;
  const overrides = a["prompt-overrides"] ? readJson(a["prompt-overrides"]) : {};
  return runGenerate({
    pass, prompts, overrides, ledger: new SpendLedger(join(PHOTOS_DIR, "spend.json")), state: new RunState(PHOTOS_DIR),
    ids, limit, concurrency, serviceKey: await getServiceKey(), cacheDir: CACHE_DIR,
  });
});
