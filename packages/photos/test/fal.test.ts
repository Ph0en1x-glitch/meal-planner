import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { FalBalanceError, falGenerate, falRemoveBackground } from "../src/fal.js";
import { SpendLedger } from "../src/spend.js";

function ledger() {
  const p = join(mkdtempSync(join(tmpdir(), "fal-")), "spend.json");
  writeFileSync(p, JSON.stringify({ entries: [] }));
  return { p, l: new SpendLedger(p) };
}
const b64 = Buffer.from("hello-image").toString("base64");
const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
const img = () => ok({ images: [{ url: `data:image/jpeg;base64,${b64}` }] });
const noSleep = { sleep: async () => {} };
const M = "fal-ai/flux-2-pro";

describe("falGenerate", () => {
  it("decodes the data URI to bytes and mime", async () => {
    const f = vi.fn(async () => img());
    const r = await falGenerate(M, { prompt: "p" }, ledger().l, f as any, noSleep);
    expect(r.bytes.toString()).toBe("hello-image");
    expect(r.mime).toBe("image/jpeg");
  });
  it("sends auth header, sync_mode and flux image_size", async () => {
    const f = vi.fn(async (..._a: any[]) => img());
    await falGenerate(M, { prompt: "p" }, ledger().l, f as any, noSleep);
    const [url, init] = f.mock.calls[0]!;
    expect(url).toBe("https://fal.run/fal-ai/flux-2-pro");
    expect(init.headers.Authorization).toBe("Key proxy-injected");
    const body = JSON.parse(init.body);
    expect(body.sync_mode).toBe(true);
    expect(body.image_size).toEqual({ width: 960, height: 960 });
    expect(body.prompt).toBe("p");
  });
  it("retries 429 then succeeds, billing once", async () => {
    const { p, l } = ledger();
    const f = vi.fn()
      .mockResolvedValueOnce(new Response("slow", { status: 429 }))
      .mockResolvedValueOnce(new Response("slow", { status: 429 }))
      .mockResolvedValueOnce(img());
    const r = await falGenerate(M, {}, l, f as any, noSleep);
    expect(f).toHaveBeenCalledTimes(3);
    expect(r.bytes.length).toBeGreaterThan(0);
    expect(JSON.parse(readFileSync(p, "utf8")).entries).toHaveLength(1);
  });
  it("gives up after 5 retries", async () => {
    const f = vi.fn(async () => new Response("slow", { status: 429 }));
    await expect(falGenerate(M, {}, ledger().l, f as any, noSleep)).rejects.toThrow(/429/);
    expect(f).toHaveBeenCalledTimes(6);
  });
  it("402 -> FalBalanceError", async () => {
    const f = vi.fn(async () => new Response("pay", { status: 402 }));
    await expect(falGenerate(M, {}, ledger().l, f as any, noSleep)).rejects.toBeInstanceOf(FalBalanceError);
  });
  it("403 with billing message -> FalBalanceError; other 403 is not", async () => {
    const f1 = vi.fn(async () => new Response("Exhausted balance", { status: 403 }));
    await expect(falGenerate(M, {}, ledger().l, f1 as any, noSleep)).rejects.toBeInstanceOf(FalBalanceError);
    const f2 = vi.fn(async () => new Response("forbidden", { status: 403 }));
    await expect(falGenerate(M, {}, ledger().l, f2 as any, noSleep)).rejects.not.toBeInstanceOf(FalBalanceError);
  });
  it("records spend even when decode fails", async () => {
    const { p, l } = ledger();
    const f = vi.fn(async () => ok({ images: [{ url: "https://x/y.png" }] }));
    await expect(falGenerate(M, {}, l, f as any, noSleep)).rejects.toThrow();
    expect(JSON.parse(readFileSync(p, "utf8")).entries).toHaveLength(1);
  });
  it("reserves before the request is made", async () => {
    const { p } = ledger();
    const l = new SpendLedger(p);
    const f = vi.fn(async () => {
      expect(JSON.parse(readFileSync(p, "utf8")).entries).toHaveLength(1);
      return img();
    });
    await falGenerate(M, {}, l, f as any, noSleep);
  });
});

describe("note and Retry-After", () => {
  it("passes note to the ledger", async () => {
    const { p, l } = ledger();
    await falGenerate(M, {}, l, (async () => img()) as any, noSleep, "recipe-42");
    expect(JSON.parse(readFileSync(p, "utf8")).entries[0].note).toBe("recipe-42");
    await falRemoveBackground(Buffer.from("x"), l, (async () => ok({ image: { url: `data:image/png;base64,${b64}` } })) as any, noSleep, "recipe-42");
    expect(JSON.parse(readFileSync(p, "utf8")).entries[1].note).toBe("recipe-42");
  });
  it("honors Retry-After seconds", async () => {
    const sleep = vi.fn(async () => {});
    const f = vi.fn()
      .mockResolvedValueOnce(new Response("slow", { status: 429, headers: { "retry-after": "7" } }))
      .mockResolvedValueOnce(img());
    await falGenerate(M, {}, ledger().l, f as any, { sleep });
    expect(sleep).toHaveBeenCalledWith(7000);
  });
  it("caps Retry-After at 60 seconds", async () => {
    const sleep = vi.fn(async () => {});
    const f = vi.fn()
      .mockResolvedValueOnce(new Response("slow", { status: 429, headers: { "retry-after": "3600" } }))
      .mockResolvedValueOnce(img());
    await falGenerate(M, {}, ledger().l, f as any, { sleep });
    expect(sleep).toHaveBeenCalledWith(60000);
  });
});

describe("falRemoveBackground", () => {
  it("posts a data URI to birefnet and handles the image.url shape", async () => {
    const { p, l } = ledger();
    const f = vi.fn(async (..._a: any[]) => ok({ image: { url: `data:image/png;base64,${b64}` } }));
    const out = await falRemoveBackground(Buffer.from("png"), l, f as any, noSleep);
    expect(out.toString()).toBe("hello-image");
    const [url, init] = f.mock.calls[0]!;
    expect(url).toBe("https://fal.run/fal-ai/birefnet/v2");
    const body = JSON.parse(init.body);
    expect(body.image_url).toBe(`data:image/png;base64,${Buffer.from("png").toString("base64")}`);
    expect(body.sync_mode).toBe(true);
    expect(JSON.parse(readFileSync(p, "utf8")).entries[0].usd).toBe(0.01);
  });
});
