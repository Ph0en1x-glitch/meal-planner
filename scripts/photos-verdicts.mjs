// npm run photos:verdicts -- <verdicts.json> [--finalize]   verdicts: {id: "ok" | reject reason}
import { join } from "node:path";
import { RunState } from "../packages/photos/src/index.ts";
import { applyVerdicts } from "./lib/photos-cli.mjs";
import { PHOTOS_DIR, readJson } from "./lib/photos-env.mjs";

const args = process.argv.slice(2);
const file = args.find((x) => !x.startsWith("--"));
const finalize = args.includes("--finalize");
if (!file && !finalize) throw new Error("usage: photos-verdicts.mjs <verdicts.json> [--finalize]");
applyVerdicts({
  verdicts: file ? readJson(file) : {}, state: new RunState(PHOTOS_DIR), finalize,
  allIds: Object.keys(readJson(join(PHOTOS_DIR, "prompts.json"))),
});
