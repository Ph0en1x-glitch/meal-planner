import { mkdtempSync, writeFileSync, readdirSync, existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { RunState } from "../src/state.js";
import { SpendLedger, UnknownPrice as UnknownPriceCls } from "../src/spend.js";
// @ts-expect-error untyped mjs
import { runGenerate, runProcess, buildSheets, applyVerdicts, acquireLock, resetIds, parseArgs, parsePositiveInt, checkIds } from "../../../scripts/lib/photos-cli.mjs";

const dataUri = (mime: string, b: Buffer) => `data:${mime};base64,${b.toString("base64")}`;

async function plate(): Promise<Buffer> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400"><rect width="400" height="400" fill="#3B6EA5"/><circle cx="200" cy="200" r="150" fill="#f4f1ea"/></svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

function setup(capUsd = 37) {
  const dir = mkdtempSync(join(tmpdir(), "photos-cli-"));
  writeFileSync(join(dir, "spend.json"), JSON.stringify({ entries: [] }));
  return { dir, state: new RunState(dir), ledger: new SpendLedger(join(dir, "spend.json"), capUsd), cache: join(dir, "cache") };
}

const falBodies: any[] = [];
function fakeFetch(img: Buffer, store: Map<string, Buffer>, calls: string[]) {
  return (async (url: string, init?: RequestInit) => {
    calls.push(`${init?.method ?? "GET"} ${url}`);
    if (url.startsWith("https://fal.run/")) {
      falBodies.push(JSON.parse(init!.body as string));
      return new Response(JSON.stringify({ images: [{ url: dataUri("image/jpeg", img) }] }));
    }
    const path = url.split("/object/")[1]!;
    if (init?.method === "PUT") { store.set(path, Buffer.from(init.body as Uint8Array)); return new Response("{}"); }
    const b = store.get(path);
    return b ? new Response(new Uint8Array(b)) : new Response("nf", { status: 404 });
  }) as unknown as typeof fetch;
}

describe("photo CLI logic", () => {
  it("generates, uploads original, processes, and writes the manifest", async () => {
    const { dir, state, ledger, cache } = setup();
    const img = await plate();
    const store = new Map<string, Buffer>(); const calls: string[] = [];
    const f = fakeFetch(img, store, calls);
    const prompts = { a: "dish a", b: "dish b" };
    const g = await runGenerate({ pass: 1, prompts, ledger, state, serviceKey: "k", cacheDir: cache, fetchImpl: f, log: () => {} });
    expect(g.ok).toBe(2);
    expect([...store.keys()].sort()).toEqual(["photo-originals/a/1-flux-2-pro.jpg", "photo-originals/b/1-flux-2-pro.jpg"]);
    expect(state.pending(1, ["a", "b"])).toEqual([]);
    expect(state.entry("a")).toBeUndefined();
    expect(state.generated(["a", "b"])).toEqual(["a", "b"]);
    const p = await runProcess({ allIds: ["a", "b"], state, ledger, serviceKey: "k", cacheDir: cache, fetchImpl: f, log: () => {} });
    expect(p.ok).toBe(2);
    expect(store.has("recipe-photos/full/a.webp") && store.has("recipe-photos/thumb/b.webp")).toBe(true);
    const e = state.entry("a")!;
    expect(e).toMatchObject({ status: "ok", pass: 1, photoPath: "a.webp" });
    expect(e.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(ledger.total()).toBeCloseTo(0.035 * 2);
    expect(falBodies[0].image_size).toEqual({ width: 960, height: 960 });
    // reprocess costs nothing; cutouts cached
    expect(existsSync(join(cache, "cutouts", "a-1-k.png"))).toBe(true);
    const out = join(dir, "sheets");
    const files = await buildSheets({
      pass: 1, outDir: out, per: 1, state, cacheDir: cache,
      recipes: [{ id: "a", name: { en: "A dish" }, ingredients: [{ productId: "p1" }] }], products: [{ id: "p1", name: { en: "Potato" } }],
      ids: { list: ["a", "b"], prompts }, log: () => {},
    });
    expect(files).toHaveLength(2);
    expect(readdirSync(out).filter((x) => x.endsWith(".json"))).toHaveLength(2);
  });

  it("stops on budget exceeded", async () => {
    const { state, ledger, cache } = setup(0.05);
    const img = await plate();
    const logs: string[] = [];
    const g = await runGenerate({
      pass: 1, prompts: { a: "x", b: "y", c: "z" }, ledger, state, serviceKey: "k", cacheDir: cache, concurrency: 1,
      fetchImpl: fakeFetch(img, new Map(), []), log: (l: string) => logs.push(l),
    });
    expect(g.fatal?.name).toBe("BudgetExceeded");
    expect(g.ok).toBe(1);
  });

  it("keeps a paid image when the upload fails; rerun does not call fal; process retries the upload", async () => {
    const { state, ledger, cache } = setup();
    const img = await plate();
    const store = new Map<string, Buffer>(); const calls: string[] = [];
    const inner = fakeFetch(img, store, calls);
    let failUploads = true;
    const f = (async (url: string, init?: RequestInit) =>
      failUploads && init?.method === "PUT" ? new Response("no", { status: 400 }) : inner(url as any, init)) as unknown as typeof fetch;
    const g = await runGenerate({ pass: 1, prompts: { a: "x" }, ledger, state, serviceKey: "k", cacheDir: cache, fetchImpl: f, log: () => {} });
    expect(g.ok).toBe(1);
    expect(existsSync(join(cache, "originals", "a", "1-flux-2-pro.jpg"))).toBe(true);
    expect(state.run("a")).toMatchObject({ verdict: "generated", uploaded: false });
    const falCalls = () => calls.filter((c) => c.includes("fal.run")).length;
    expect(falCalls()).toBe(1);
    await runGenerate({ pass: 1, prompts: { a: "x" }, ledger, state, serviceKey: "k", cacheDir: cache, fetchImpl: f, log: () => {} });
    expect(falCalls()).toBe(1);
    failUploads = false;
    const p = await runProcess({ allIds: ["a"], state, ledger, serviceKey: "k", cacheDir: cache, fetchImpl: f, log: () => {} });
    expect(p.ok).toBe(1);
    expect(store.has("photo-originals/a/1-flux-2-pro.jpg")).toBe(true);
    expect(state.entry("a")?.status).toBe("ok");
  });

  it("applies verdicts for processed ids of the pass and finalizes", async () => {
    const { state } = setup();
    for (const id of ["a", "b"]) state.record(id, { model: "m", pass: 1, photoPath: `${id}.webp`, sha256: "x" });
    state.recordGenerated("c", { pass: 1, model: "m", originalPath: "c/1.jpg", uploaded: true });
    const log = () => {};
    applyVerdicts({ verdicts: { a: "ok", b: "cropped" }, pass: 1, state, log });
    expect(state.run("b")).toMatchObject({ verdict: "reject", reason: "cropped" });
    expect(state.pending(2, ["a", "b"])).toEqual(["b"]);
    // validation: nothing is written when any id is bad
    const before = JSON.stringify([state.run("a"), state.run("b")]);
    for (const [v, pass] of [[{ a: "bogus" }, 1], [{ a: "cropped", zz: "cropped" }, 1], [{ c: "cropped" }, 1], [{ a: "cropped" }, 2], [{ a: "cropped" }, undefined]] as const)
      expect(() => applyVerdicts({ verdicts: v, pass: pass as any, state, allIds: ["a", "b", "c"], log })).toThrow();
    expect(JSON.stringify([state.run("a"), state.run("b")])).toBe(before);
    // QA ok on a bad_cutout reject is ignored with a log
    state.markReject("a", "bad_cutout:empty_alpha");
    const logs: string[] = [];
    applyVerdicts({ verdicts: { a: "ok" }, pass: 1, state, log: (l: string) => logs.push(l) });
    expect(logs.join("\n")).toMatch(/ignored/);
    expect(state.run("a")?.verdict).toBe("reject");
    // a reject verdict for an id already rejected as bad_cutout is ignored too, not a refusal of the file
    logs.length = 0;
    applyVerdicts({ verdicts: { a: "cropped" }, pass: 1, state, log: (l: string) => logs.push(l) });
    expect(logs.join("\n")).toMatch(/a: .*ignored.*bad_cutout/);
    expect(state.run("a")).toMatchObject({ verdict: "reject", reason: "bad_cutout:empty_alpha" });
    applyVerdicts({ verdicts: {}, state, finalize: true, allIds: ["a", "b", "c", "d"], log });
    for (const id of ["a", "b", "c", "d"]) expect(state.entry(id)).toEqual({ status: "missing" });
  });

  it("holds an exclusive lock and releases it", () => {
    const { dir } = setup();
    const lock = join(dir, ".lock");
    const release = acquireLock(lock);
    expect(JSON.parse(readFileSync(lock, "utf8")).pid).toBe(process.pid);
    expect(() => acquireLock(lock)).toThrow(/another photos:\* run is active \(pid \d+\)/);
    release();
    expect(existsSync(lock)).toBe(false);
    acquireLock(lock)();
  });

  it("opens a circuit breaker after 3 consecutive failures", async () => {
    const { state, ledger, cache } = setup();
    const f = (async () => new Response("boom", { status: 500 })) as unknown as typeof fetch;
    const prompts = Object.fromEntries(["a", "b", "c", "d", "e"].map((i) => [i, i]));
    const g = await runGenerate({ pass: 1, prompts, ledger, state, serviceKey: "k", cacheDir: cache, concurrency: 1, fetchImpl: f, log: () => {} });
    expect(g.fatal?.message).toMatch(/circuit breaker/);
    expect(g.failed).toBe(3);
  });

  it("treats an unknown price as fatal", async () => {
    const { state, ledger, cache } = setup();
    (ledger as any).reserve = () => { throw new UnknownPriceCls("x"); };
    const g = await runGenerate({ pass: 1, prompts: { a: "a" }, ledger, state, serviceKey: "k", cacheDir: cache, log: () => {} });
    expect(g.fatal?.name).toBe("UnknownPrice");
    expect(g.failed).toBe(0);
  });

  it("logs PAID IMAGE LOST and aborts when the local write fails", async () => {
    const { dir, state, ledger } = setup();
    const blocker = join(dir, "blocker"); writeFileSync(blocker, "x"); // cacheDir under a file: mkdir fails
    const logs: string[] = [];
    const g = await runGenerate({
      pass: 1, prompts: { a: "a", b: "b" }, ledger, state, serviceKey: "k", cacheDir: join(blocker, "c"), concurrency: 1,
      fetchImpl: fakeFetch(await plate(), new Map(), []), log: (l: string) => logs.push(l),
    });
    expect(logs.join("\n")).toMatch(/PAID IMAGE LOST/);
    expect(g.fatal).toBeTruthy();
  });

  it("validates flags strictly", () => {
    const spec = { values: ["pass", "limit"], bools: [] };
    expect(() => parseArgs(["--bogus", "1"], spec)).toThrow(/unknown flag/);
    expect(parseArgs(["--pass", "1"], spec).pass).toBe("1");
    for (const bad of ["0", "-1", "1.5", "abc"]) expect(() => parsePositiveInt(bad, "limit")).toThrow();
    expect(() => parsePositiveInt("3", "concurrency", 2)).toThrow(/<= 2/);
    expect(parsePositiveInt("2", "concurrency", 2)).toBe(2);
    expect(() => checkIds(["a", "zz"], ["a"])).toThrow(/zz/);
  });

  it("re-processing with a cached cutout makes zero calls and process reports remaining", async () => {
    const { state, ledger, cache } = setup();
    const img = await plate();
    const calls: string[] = [];
    const f = fakeFetch(img, new Map(), calls);
    await runGenerate({ pass: 1, prompts: { a: "a" }, ledger, state, serviceKey: "k", cacheDir: cache, fetchImpl: f, log: () => {} });
    const logs: string[] = [];
    await runProcess({ allIds: ["a"], state, ledger, serviceKey: "k", cacheDir: cache, fetchImpl: f, log: () => {} });
    const fal = () => calls.filter((c) => c.includes("fal.run")).length;
    expect(fal()).toBe(1); // only the generate call
    state.recordGenerated("a", { pass: 1, model: "fal-ai/flux-2-pro", originalPath: "a/1-flux-2-pro.jpg", uploaded: true });
    const r = await runProcess({ allIds: ["a"], state, ledger, serviceKey: "k", cacheDir: cache, fetchImpl: f, log: (l: string) => logs.push(l) });
    expect(fal()).toBe(1);
    expect(r.ok).toBe(1);
    expect(logs.join("\n")).toMatch(/0 generated ids remain unprocessed/);
  });

  it("reset forgets state and cache for ids but not the ledger", async () => {
    const { state, ledger, cache } = setup();
    const f = fakeFetch(await plate(), new Map(), []);
    await runGenerate({ pass: 1, prompts: { a: "a", b: "b" }, ledger, state, serviceKey: "k", cacheDir: cache, fetchImpl: f, log: () => {} });
    await runProcess({ allIds: ["a", "b"], state, ledger, serviceKey: "k", cacheDir: cache, fetchImpl: f, log: () => {} });
    const total = ledger.total();
    resetIds({ ids: ["a"], state, cacheDir: cache, log: () => {} });
    expect(state.run("a")).toBeUndefined();
    expect(state.entry("a")).toBeUndefined();
    expect(state.pending(1, ["a", "b"])).toEqual(["a"]);
    expect(existsSync(join(cache, "originals", "a"))).toBe(false);
    expect(existsSync(join(cache, "cutouts", "a-1-k.png"))).toBe(false);
    expect(existsSync(join(cache, "cutouts", "b-1-k.png"))).toBe(true);
    expect(state.entry("b")?.status).toBe("ok");
    expect(ledger.total()).toBe(total);
  });
});
