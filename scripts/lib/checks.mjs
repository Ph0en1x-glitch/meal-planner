// Pure checks used by the deploy and migration scripts (unit-tested in packages/backend/test/scripts.test.ts).
import { createHash } from "node:crypto";

/** Hex sha256 of a migration file's text. */
export function sha256(text) {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

/**
 * Compares local migration files with the applied rows of app_private.schema_migrations.
 * - backfill: applied rows without a checksum yet (recorded from the local file);
 * - mismatched: applied files whose local content no longer matches the recorded checksum;
 * - missing: applied rows with no local file;
 * - pending: local files not applied yet, in name order.
 */
export function planMigrations(files, applied) {
  const local = new Map(files.map((f) => [f.name, f.checksum]));
  const done = new Set(applied.map((r) => r.name));
  const backfill = [], mismatched = [], missing = [];
  for (const r of applied) {
    if (!local.has(r.name)) missing.push(r.name);
    else if (r.checksum == null) backfill.push(r.name);
    else if (r.checksum !== local.get(r.name)) mismatched.push(r.name);
  }
  const pending = files.map((f) => f.name).filter((n) => !done.has(n)).sort();
  return { backfill: backfill.sort(), mismatched: mismatched.sort(), missing: missing.sort(), pending };
}

/**
 * Why a function deploy response is unacceptable, or null. verify_jwt must be exactly true: the `plan`
 * function trusts the JWT's claims without checking the signature (SECURITY-CRITICAL, see docs/backend.md).
 */
export function deployProblem(body) {
  if (typeof body !== "object" || body === null) return "deploy response is not a JSON object";
  if (body.verify_jwt !== true) return `verify_jwt is ${JSON.stringify(body.verify_jwt)}, expected true`;
  if (body.status !== "ACTIVE") return `status is ${JSON.stringify(body.status)}, expected "ACTIVE"`;
  return null;
}
