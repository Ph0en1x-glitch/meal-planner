// npm run photos:verdicts -- <verdicts.json> --pass N [--finalize]   verdicts: {id: "ok" | reject reason}
// --finalize alone (no file) marks every still-rejected, unprocessed or never-run catalog id as missing.
import { join } from "node:path";
import { RunState } from "../packages/photos/src/index.ts";
import { applyVerdicts, parseArgs, parsePass } from "./lib/photos-cli.mjs";
import { PHOTOS_DIR, readJson, runLocked } from "./lib/photos-env.mjs";

await runLocked(async () => {
  const argv = process.argv.slice(2);
  const file = argv[0] && !argv[0].startsWith("--") ? argv.shift() : undefined;
  const a = parseArgs(argv, { values: ["pass"], bools: ["finalize"] });
  if (!file && !a.flags.has("finalize")) throw new Error("usage: photos-verdicts.mjs <verdicts.json> --pass N [--finalize]");
  applyVerdicts({
    verdicts: file ? readJson(file) : {}, pass: a.pass ? parsePass(a.pass) : undefined, state: new RunState(PHOTOS_DIR),
    finalize: a.flags.has("finalize"), allIds: Object.keys(readJson(join(PHOTOS_DIR, "prompts.json"))),
  });
});
