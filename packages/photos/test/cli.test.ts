import { mkdtempSync, writeFileSync, readdirSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { RunState } from "../src/state.js";
import { SpendLedger } from "../src/spend.js";
// @ts-expect-error untyped mjs
import { runGenerate, runProcess, buildSheets, applyVerdicts } from "../../../scripts/lib/photos-cli.mjs";

const dataUri = (mime: string, b: Buffer) => `data:${mime};base64,${b.toString("base64")}`;

async function plate(): Promise<Buffer> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400"><circle cx="200" cy="200" r="150" fill="#c33"/></svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

function setup(capUsd = 37) {
  const dir = mkdtempSync(join(tmpdir(), "photos-cli-"));
  writeFileSync(join(dir, "spend.json"), JSON.stringify({ entries: [] }));
  return { dir, state: new RunState(dir), ledger: new SpendLedger(join(dir, "spend.json"), capUsd), cache: join(dir, "cache") };
}

function fakeFetch(img: Buffer, store: Map<string, Buffer>, calls: string[]) {
  return (async (url: string, init?: RequestInit) => {
    calls.push(`${init?.method ?? "GET"} ${url}`);
    if (url.startsWith("https://fal.run/")) {
      const m = /^https:\/\/fal\.run\/(.*)$/.exec(url)![1]!;
      const j = m.includes("birefnet") ? { image: { url: dataUri("image/png", img) } } : { images: [{ url: dataUri("image/jpeg", img) }] };
      return new Response(JSON.stringify(j));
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
    expect(ledger.total()).toBeCloseTo(0.035 * 2 + 0.01 * 2);
    // reprocess costs nothing; cutouts cached
    expect(existsSync(join(cache, "cutouts", "a-1.png"))).toBe(true);
    const out = join(dir, "sheets");
    const files = await buildSheets({
      pass: 1, outDir: out, per: 1, state, cacheDir: cache,
      recipes: [{ id: "a", name: { en: "A dish" }, ingredients: [{ productId: "p1" }] }], products: [{ id: "p1", name: { en: "Potato" } }],
      ids: { list: ["a", "b"], prompts },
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

  it("applies verdicts and finalizes", async () => {
    const { state } = setup();
    state.record("a", { model: "m", pass: 1, photoPath: "a.webp", sha256: "x" });
    state.record("b", { model: "m", pass: 1, photoPath: "b.webp", sha256: "x" });
    applyVerdicts({ verdicts: { a: "ok", b: "cropped" }, state, log: () => {} });
    expect(state.run("b")).toMatchObject({ verdict: "reject", reason: "cropped" });
    expect(state.pending(2, ["a", "b"])).toEqual(["b"]);
    expect(() => applyVerdicts({ verdicts: { a: "bogus" }, state, log: () => {} })).toThrow();
    applyVerdicts({ verdicts: {}, state, finalize: true, allIds: ["a", "b"], log: () => {} });
    expect(state.entry("b")).toEqual({ status: "missing" });
    expect(state.entry("a")?.status).toBe("ok");
  });
});
