// Logic for the photo pipeline CLIs (generate / process / sheets / verdicts), kept in exported functions so
// they can be tested with a fake fetch. Scripts run under vite-node, which resolves the TypeScript sources.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import sharp from "sharp";
import {
  BudgetExceeded, FalBalanceError, buildPrompt, contactSheet, downloadObject, falGenerate, falRemoveBackground,
  normalizeCutout, uploadObject,
} from "../../packages/photos/src/index.ts";

export const REJECT_REASONS = [
  "wrong_dish", "extra_ingredient", "artifact_or_text", "cropped", "not_top_down", "multiple_plates", "bad_cutout",
];

export function parseArgs(argv) {
  const o = { flags: new Set() };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) throw new Error(`unexpected argument ${a}`);
    const k = a.slice(2);
    if (k === "finalize") { o.flags.add(k); continue; }
    const v = argv[++i];
    if (v === undefined) throw new Error(`--${k} needs a value`);
    o[k] = v;
  }
  return o;
}
export const parseIds = (s) => (s ? s.split(",").map((x) => x.trim()).filter(Boolean) : undefined);
export function parsePass(v) {
  const n = Number(v);
  if (![1, 2, 3].includes(n)) throw new Error("--pass must be 1, 2 or 3");
  return n;
}

export const modelFor = (pass) => (pass === 1 ? "fal-ai/flux-2-pro" : "fal-ai/nano-banana-2");
export const modelSlug = (model) => model.replace(/^fal-ai\//, "").replace(/[^a-z0-9]+/gi, "-");
export const extFor = (mime) => (mime.includes("png") ? "png" : mime.includes("webp") ? "webp" : "jpg");
export const originalLocal = (cacheDir, key) => join(cacheDir, "originals", key);
export const cutoutPath = (cacheDir, id, pass) => join(cacheDir, "cutouts", `${id}-${pass}.png`);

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
  let ok = 0, failed = 0, fatal = null;
  await pool(todo, concurrency, () => fatal !== null, async (id) => {
    const description = overrides[id] ?? prompts[id];
    if (!description) { log(`${id} pass ${pass} FAIL no description`); failed++; return; }
    try {
      const { bytes, mime } = await falGenerate(
        model, { prompt: buildPrompt(description), ...inputFor(pass) }, ledger, fetchImpl, falOpts, id,
      );
      const key = `${id}/${pass}-${modelSlug(model)}.${extFor(mime)}`;
      // The image is paid for: persist it locally first, record it, only then try the upload.
      const local = originalLocal(cacheDir, key);
      mkdirSync(dirname(local), { recursive: true });
      writeFileSync(local, bytes);
      state.recordGenerated(id, { model, pass, originalPath: key, uploaded: false });
      ok++;
      try {
        await uploadObject("photo-originals", key, bytes, mime, serviceKey, fetchImpl);
        state.setUploaded(id);
        log(`${id} pass ${pass} OK`);
      } catch (e) {
        log(`${id} pass ${pass} OK (original upload failed, kept locally; process retries): ${e.message}`);
      }
    } catch (e) {
      if (e instanceof BudgetExceeded || e instanceof FalBalanceError) {
        fatal ??= e;
        log(`${id} pass ${pass} STOPPED ${e.message}`);
      } else {
        failed++;
        log(`${id} pass ${pass} FAIL ${e.message}`);
      }
    }
  });
  log(`ledger total $${ledger.total().toFixed(3)} (${ok} ok, ${failed} failed, ${todo.length - ok - failed} not run)`);
  return { ok, failed, fatal, todo: todo.length };
}

export async function runProcess({
  ids, pass, state, ledger, serviceKey, cacheDir, fetchImpl = fetch, falOpts = {}, log = console.log, allIds,
}) {
  const wanted = ids ?? allIds;
  const todo = state.generated(wanted).filter((id) => pass === undefined || state.run(id).pass === pass);
  let ok = 0, rejected = 0, failed = 0, fatal = null;
  for (const id of todo) {
    if (fatal) break;
    const e = state.run(id);
    const cache = cutoutPath(cacheDir, id, e.pass);
    try {
      let cutout;
      const local = originalLocal(cacheDir, e.originalPath);
      if (e.uploaded === false && existsSync(local)) {
        await uploadObject("photo-originals", e.originalPath, readFileSync(local), "application/octet-stream", serviceKey, fetchImpl);
        state.setUploaded(id);
      }
      if (existsSync(cache)) cutout = readFileSync(cache);
      else {
        const original = existsSync(local) ? readFileSync(local) : await downloadObject("photo-originals", e.originalPath, serviceKey, fetchImpl);
        const png = await sharp(original).png().toBuffer();
        cutout = await falRemoveBackground(png, ledger, fetchImpl, falOpts, id);
        mkdirSync(join(cacheDir, "cutouts"), { recursive: true });
        writeFileSync(cache, cutout);
      }
      const { full, thumb, flags } = await normalizeCutout(cutout);
      if (flags.length) {
        state.markReject(id, `bad_cutout:${flags.join(",")}`);
        rejected++;
        log(`${id} pass ${e.pass} REJECT bad_cutout:${flags.join(",")}`);
        continue;
      }
      await uploadObject("recipe-photos", `full/${id}.webp`, full, "image/webp", serviceKey, fetchImpl);
      await uploadObject("recipe-photos", `thumb/${id}.webp`, thumb, "image/webp", serviceKey, fetchImpl);
      state.record(id, {
        model: e.model, pass: e.pass, photoPath: `${id}.webp`, sha256: createHash("sha256").update(full).digest("hex"),
      });
      ok++;
      log(`${id} pass ${e.pass} OK`);
    } catch (err) {
      if (err instanceof BudgetExceeded || err instanceof FalBalanceError) {
        fatal = err;
        log(`${id} STOPPED ${err.message}`);
      } else {
        failed++;
        log(`${id} FAIL ${err.message}`);
      }
    }
  }
  log(`ledger total $${ledger.total().toFixed(3)} (${ok} ok, ${rejected} rejected, ${failed} failed)`);
  return { ok, rejected, failed, fatal };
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

/** verdicts: {id: "ok" | reason}. finalize marks every still-rejected id missing. */
export function applyVerdicts({ verdicts, state, finalize = false, allIds, log = console.log }) {
  let rejected = 0, finalized = 0;
  for (const [id, v] of Object.entries(verdicts)) {
    if (v === "ok") continue;
    const reason = String(v);
    if (!REJECT_REASONS.includes(reason.split(":")[0])) throw new Error(`${id}: unknown verdict "${reason}"`);
  }
  for (const [id, v] of Object.entries(verdicts)) {
    if (v === "ok") continue;
    state.markReject(id, String(v));
    rejected++;
  }
  if (finalize) {
    for (const id of allIds) {
      const r = state.run(id);
      if (r?.verdict === "reject") { state.markReject(id, r.reason ?? "rejected"); finalized++; }
    }
  }
  log(`${rejected} rejected${finalize ? `, ${finalized} marked missing` : ""}`);
  return { rejected, finalized };
}
