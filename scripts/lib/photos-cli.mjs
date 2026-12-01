// Logic for the photo pipeline CLIs (generate / process / sheets / verdicts), kept in exported functions so
// they can be tested with a fake fetch. Scripts run under vite-node, which resolves the TypeScript sources.
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import sharp from "sharp";
import {
  BudgetExceeded, FalBalanceError, UnknownPrice, buildPrompt, contactSheet, downloadObject, falGenerate, keyBackground,
  normalizeCutout, uploadObject,
} from "../../packages/photos/src/index.ts";

export const REJECT_REASONS = [
  "wrong_dish", "extra_ingredient", "artifact_or_text", "cropped", "not_top_down", "multiple_plates", "bad_cutout",
];

/** Strict parser: `spec` = {values: [keys taking a value], bools: [flag keys]}; anything else is an error. */
export function parseArgs(argv, spec = { values: [], bools: [] }) {
  const o = { flags: new Set() };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) throw new Error(`unexpected argument ${a}`);
    const k = a.slice(2);
    if (spec.bools.includes(k)) { o.flags.add(k); continue; }
    if (!spec.values.includes(k)) throw new Error(`unknown flag --${k}`);
    const v = argv[++i];
    if (v === undefined) throw new Error(`--${k} needs a value`);
    o[k] = v;
  }
  return o;
}
export const parseIds = (s) => (s ? s.split(",").map((x) => x.trim()).filter(Boolean) : undefined);
export function checkIds(ids, allIds) {
  if (!ids) return ids;
  const known = new Set(allIds);
  const bad = ids.filter((id) => !known.has(id));
  if (bad.length) throw new Error(`unknown recipe id(s): ${bad.join(", ")}`);
  return ids;
}
export function parsePass(v) {
  const n = Number(v);
  if (![1, 2, 3].includes(n)) throw new Error("--pass must be 1, 2 or 3");
  return n;
}
export function parsePositiveInt(v, name, max) {
  if (v === undefined) return undefined;
  const n = Number(v);
  if (!/^\d+$/.test(String(v)) || n < 1) throw new Error(`--${name} must be a positive integer`);
  if (max !== undefined && n > max) throw new Error(`--${name} must be <= ${max}`);
  return n;
}

/** Exclusive cross-process lock. Returns release(); also released on exit / SIGINT / SIGTERM. */
export function acquireLock(path) {
  let fd;
  try {
    fd = openSync(path, "wx");
  } catch (e) {
    if (e.code !== "EEXIST") throw e;
    let pid = "?";
    try { pid = JSON.parse(readFileSync(path, "utf8")).pid; } catch {}
    throw new Error(`another photos:* run is active (pid ${pid})`);
  }
  writeFileSync(fd, JSON.stringify({ pid: process.pid, at: new Date().toISOString() }));
  closeSync(fd);
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    try { unlinkSync(path); } catch {}
    process.off("exit", release);
  };
  process.on("exit", release);
  for (const sig of ["SIGINT", "SIGTERM"]) process.once(sig, () => { release(); process.exit(130); });
  return release;
}

export const MAX_CONSECUTIVE_FAILURES = 3;
const isFatal = (e) => e instanceof BudgetExceeded || e instanceof FalBalanceError || e instanceof UnknownPrice;

export const modelFor = (pass) => (pass === 1 ? "fal-ai/flux-2-pro" : "fal-ai/nano-banana-2");
export const modelSlug = (model) => model.replace(/^fal-ai\//, "").replace(/[^a-z0-9]+/gi, "-");
export const extFor = (mime) => (mime.includes("png") ? "png" : mime.includes("webp") ? "webp" : "jpg");
/** Content type of an original, one of the photo-originals bucket's allowed types (jpg is image/jpeg). */
export const mimeFor = (ext) => ({ png: "image/png", webp: "image/webp" }[ext] ?? "image/jpeg");
export const originalLocal = (cacheDir, key) => join(cacheDir, "originals", key);
export const cutoutPath = (cacheDir, id, pass) => join(cacheDir, "cutouts", `${id}-${pass}-k.png`);

function inputFor(pass) {
  return pass === 1 ? { image_size: { width: 960, height: 960 } } : { aspect_ratio: "1:1", resolution: "1K" };
}

/** Runs `fn` over items with a bounded pool; stops handing out work once `stop()` is true. */
async function pool(items, concurrency, stop, fn) {
  let next = 0;
  const worker = async () => {
    while (!stop() && next < items.length) await fn(items[next++]);
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, 2)) }, worker));
}

export async function runGenerate({
  pass, ids, limit, concurrency = 2, prompts, overrides = {}, ledger, state, serviceKey, cacheDir, fetchImpl = fetch,
  falOpts = {}, log = console.log,
}) {
  const model = modelFor(pass);
  let todo = state.pending(pass, ids ?? Object.keys(prompts));
  if (limit !== undefined) todo = todo.slice(0, limit);
  let ok = 0, failed = 0, fatal = null, streak = 0;
  const fail = (id, msg) => {
    failed++;
    log(`${id} pass ${pass} FAIL ${msg}`);
    if (++streak >= MAX_CONSECUTIVE_FAILURES) {
      fatal ??= new Error(`circuit breaker: ${MAX_CONSECUTIVE_FAILURES} consecutive failures (last: ${msg})`);
    }
  };
  await pool(todo, concurrency, () => fatal !== null, async (id) => {
    const description = overrides[id] ?? prompts[id];
    if (!description) { fail(id, "no description"); return; }
    let paid = false;
    try {
      const { bytes, mime } = await falGenerate(
        model, { prompt: buildPrompt(description), ...inputFor(pass) }, ledger, fetchImpl, falOpts, id,
      );
      paid = true;
      const key = `${id}/${pass}-${modelSlug(model)}.${extFor(mime)}`;
      // The image is paid for: persist it locally first, record it, only then try the upload.
      try {
        const local = originalLocal(cacheDir, key);
        mkdirSync(dirname(local), { recursive: true });
        writeFileSync(local, bytes);
        state.recordGenerated(id, { model, pass, originalPath: key, uploaded: false });
      } catch (e) {
        log(`${id} pass ${pass} PAID IMAGE LOST: ${e.message}`);
        fatal ??= new Error(`PAID IMAGE LOST for ${id}: ${e.message}`);
        failed++;
        return;
      }
      ok++;
      streak = 0;
      try {
        await uploadObject("photo-originals", key, bytes, mimeFor(extFor(mime)), serviceKey, fetchImpl);
        state.setUploaded(id);
        log(`${id} pass ${pass} OK`);
      } catch (e) {
        log(`${id} pass ${pass} OK (original upload failed, kept locally; process retries): ${e.message}`);
      }
    } catch (e) {
      if (isFatal(e)) {
        fatal ??= e;
        log(`${id} pass ${pass} STOPPED ${e.message}`);
      } else {
        fail(id, e.message);
      }
    }
  });
  if (fatal) log(`ABORTED: ${fatal.message}`);
  log(`ledger total $${ledger.total().toFixed(3)} (${ok} ok, ${failed} failed, ${todo.length - ok - failed} not run)`);
  return { ok, failed, fatal, todo: todo.length };
}

export async function runProcess({
  ids, pass, state, ledger, serviceKey, cacheDir, fetchImpl = fetch, falOpts = {}, log = console.log, allIds,
}) {
  const wanted = ids ?? allIds;
  const todo = state.generated(wanted).filter((id) => pass === undefined || state.run(id).pass === pass);
  let ok = 0, rejected = 0, failed = 0, fatal = null, streak = 0;
  for (const id of todo) {
    if (fatal) break;
    const e = state.run(id);
    const cache = cutoutPath(cacheDir, id, e.pass);
    try {
      let cutout;
      const local = originalLocal(cacheDir, e.originalPath);
      if (e.uploaded === false && existsSync(local)) {
        try {
          const mime = mimeFor(e.originalPath.split(".").pop());
          await uploadObject("photo-originals", e.originalPath, readFileSync(local), mime, serviceKey, fetchImpl);
          state.setUploaded(id);
        } catch (err) {
          log(`${id} original upload retry failed (continuing): ${err.message}`);
        }
      }
      if (existsSync(cache)) cutout = readFileSync(cache);
      else {
        const original = existsSync(local) ? readFileSync(local) : await downloadObject("photo-originals", e.originalPath, serviceKey, fetchImpl);
        cutout = await keyBackground(original);
        mkdirSync(join(cacheDir, "cutouts"), { recursive: true });
        writeFileSync(cache, cutout);
      }
      const { full, thumb, flags } = await normalizeCutout(cutout);
      if (flags.length) {
        state.markReject(id, `bad_cutout:${flags.join(",")}`);
        rejected++;
        streak = 0;
        log(`${id} pass ${e.pass} REJECT bad_cutout:${flags.join(",")}`);
        continue;
      }
      await uploadObject("recipe-photos", `full/${id}.webp`, full, "image/webp", serviceKey, fetchImpl);
      await uploadObject("recipe-photos", `thumb/${id}.webp`, thumb, "image/webp", serviceKey, fetchImpl);
      state.record(id, {
        model: e.model, pass: e.pass, photoPath: `${id}.webp`, sha256: createHash("sha256").update(full).digest("hex"),
      });
      ok++;
      streak = 0;
      log(`${id} pass ${e.pass} OK`);
    } catch (err) {
      if (isFatal(err)) {
        fatal = err;
        log(`${id} STOPPED ${err.message}`);
      } else {
        failed++;
        log(`${id} FAIL ${err.message}`);
        if (++streak >= MAX_CONSECUTIVE_FAILURES) {
          fatal = new Error(`circuit breaker: ${MAX_CONSECUTIVE_FAILURES} consecutive failures (last: ${err.message})`);
          log(`ABORTED: ${fatal.message}`);
        }
      }
    }
  }
  const remaining = state.generated(allIds ?? wanted).length;
  log(`ledger total $${ledger.total().toFixed(3)} (${ok} ok, ${rejected} rejected, ${failed} failed; ${remaining} generated ids remain unprocessed)`);
  return { ok, rejected, failed, fatal, remaining };
}

export async function buildSheets({ pass, outDir, per = 12, state, recipes, products, ids, cacheDir, log = console.log }) {
  const byId = new Map(recipes.map((r) => [r.id, r]));
  const pname = new Map(products.map((p) => [p.id, p.name.en]));
  const prompts = ids.prompts;
  const items = [];
  for (const id of ids.list) {
    const run = state.run(id);
    const path = cutoutPath(cacheDir, id, pass);
    if (!run || run.pass !== pass || !existsSync(path)) continue;
    const r = byId.get(id);
    const name = r?.name.en ?? id;
    const grey = await sharp(readFileSync(path)).flatten({ background: "#EEEEEE" }).png().toBuffer();
    items.push({
      id, title: name, image: grey,
      meta: { id, name, ingredients: (r?.ingredients ?? []).map((i) => pname.get(i.productId) ?? i.productId), description: prompts[id] ?? "" },
    });
  }
  mkdirSync(outDir, { recursive: true });
  const files = [];
  for (let s = 0; s * per < items.length; s++) {
    const chunk = items.slice(s * per, (s + 1) * per);
    const base = join(outDir, `pass${pass}-sheet${String(s + 1).padStart(2, "0")}`);
    writeFileSync(`${base}.jpg`, await contactSheet(chunk.map(({ id, title, image }) => ({ id, title, image }))));
    writeFileSync(`${base}.json`, JSON.stringify(chunk.map((c) => c.meta), null, 2) + "\n");
    files.push(`${base}.jpg`);
    log(`wrote ${base}.jpg (${chunk.length})`);
  }
  return files;
}

/**
 * verdicts: {id: "ok" | reason}, all for processed (verdict "ok") ids of `pass`. Validates everything before writing.
 * finalize marks every still-rejected, unprocessed or never-run catalog id as missing.
 */
export function applyVerdicts({ verdicts, pass, state, finalize = false, allIds = [], log = console.log }) {
  const entries = Object.entries(verdicts);
  if (entries.length && pass === undefined) throw new Error("--pass N is required with a verdicts file");
  const known = new Set(allIds);
  const problems = [];
  const toReject = [];
  for (const [id, v] of entries) {
    const run = state.run(id);
    if (known.size && !known.has(id)) { problems.push(`${id}: unknown recipe id`); continue; }
    if (!run) { problems.push(`${id}: never generated`); continue; }
    if (run.pass !== pass) { problems.push(`${id}: run pass is ${run.pass}, not ${pass}`); continue; }
    if (run.verdict === "reject" && String(run.reason).startsWith("bad_cutout")) {
      log(`${id}: QA verdict "${v}" ignored, already rejected as ${run.reason}`);
      continue;
    }
    if (run.verdict !== "ok") { problems.push(`${id}: not processed (state ${run.verdict})`); continue; }
    if (v === "ok") continue;
    const reason = String(v);
    if (!REJECT_REASONS.includes(reason.split(":")[0])) { problems.push(`${id}: unknown verdict "${reason}"`); continue; }
    toReject.push([id, reason]);
  }
  if (problems.length) throw new Error(`verdicts refused, nothing written:\n  ${problems.join("\n  ")}`);
  for (const [id, reason] of toReject) state.markReject(id, reason);
  let finalized = 0;
  if (finalize) {
    for (const id of allIds) {
      const r = state.run(id);
      if (!r) { state.markReject(id, "never_generated"); finalized++; }
      else if (r.verdict === "generated") { state.markReject(id, "unprocessed"); finalized++; }
      else if (r.verdict === "reject") { state.markReject(id, r.reason ?? "rejected"); finalized++; }
    }
  }
  log(`${toReject.length} rejected${finalize ? `, ${finalized} marked missing` : ""}`);
  return { rejected: toReject.length, finalized };
}

/** Forgets ids so generate treats them as new: run record, manifest entry, local originals and cutouts. Ledger untouched. */
export function resetIds({ ids, state, cacheDir, log = console.log }) {
  for (const id of ids) {
    state.forget(id);
    rmSync(join(cacheDir, "originals", id), { recursive: true, force: true });
    const dir = join(cacheDir, "cutouts");
    if (existsSync(dir)) for (const f of readdirSync(dir)) if (f.startsWith(`${id}-`) && /^\d(-k)?\.png$/.test(f.slice(id.length + 1))) rmSync(join(dir, f));
    log(`${id} reset`);
  }
}
