import { join } from "node:path";
import { readFileSync } from "node:fs";
import { ROOT } from "./supabase.mjs";

export const PHOTOS_DIR = join(ROOT, "content/photos");
export const CACHE_DIR = join(ROOT, ".photos-cache");
export const readJson = (p) => JSON.parse(readFileSync(p, "utf8"));

export const LOCK_PATH = join(PHOTOS_DIR, ".lock");

/** Takes the exclusive photos lock, runs main(), maps results to an exit code: 1 fatal, 2 some ids failed. */
export async function runLocked(main) {
  const { acquireLock } = await import("./photos-cli.mjs");
  let release;
  try {
    release = acquireLock(LOCK_PATH);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
  try {
    const r = await main();
    if (r?.fatal) { console.error(`stopped: ${r.fatal.message}`); process.exitCode = 1; }
    else if (r?.failed > 0) { console.error(`${r.failed} id(s) failed`); process.exitCode = 2; }
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  } finally {
    release();
  }
}
