// Bundles the backend and deploys the `plan` edge function through the Management API.
// SECURITY-CRITICAL: `plan` trusts the JWT claims without verifying the signature, so the gateway's
// verify_jwt is the only auth check. This script exits 1 unless the deployed function has verify_jwt === true.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { deployProblem } from "./lib/checks.mjs";
import { api, REF, ROOT } from "./lib/supabase.mjs";

const b = spawnSync(process.execPath, [...process.execArgv, join(ROOT, "scripts/bundle.mjs")], { stdio: "inherit" });
if (b.status !== 0) process.exit(b.status ?? 1);

const fnDir = join(ROOT, "supabase/functions/plan");
const metadata = { entrypoint_path: "index.ts", name: "plan", verify_jwt: true };
const form = new FormData();
form.append("metadata", new Blob([JSON.stringify(metadata)], { type: "application/json" }));
for (const [name, type] of [["index.ts", "application/typescript"], ["backend.js", "application/javascript"]]) {
  form.append("file", new Blob([readFileSync(join(fnDir, name))], { type }), name);
}

const { status, body } = await api(`/projects/${REF}/functions/deploy?slug=plan`, { method: "POST", body: form });
console.log(`POST functions/deploy?slug=plan -> HTTP ${status}: slug=${body.slug} version=${body.version} ` +
  `status=${body.status} verify_jwt=${body.verify_jwt}`);
const problem = deployProblem(body);
if (problem) {
  console.error(`DEPLOY NOT ACCEPTED: ${problem}`);
  process.exit(1);
}
