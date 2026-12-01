import { describe, expect, it, vi } from "vitest";
import { downloadObject, getServiceKey, uploadObject } from "../src/storage.js";

const noSleep = { sleep: async () => {} };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });

describe("uploadObject", () => {
  it("PUTs with upsert, auth and content type", async () => {
    const f = vi.fn(async (..._a: any[]) => json({}));
    await uploadObject("recipe-photos", "a/b.webp", Buffer.from("x"), "image/webp", "KEY", f as any, noSleep);
    const [url, init] = f.mock.calls[0]!;
    expect(String(url)).toMatch(/^https:\/\/[^/]+\.supabase\.co\/storage\/v1\/object\/recipe-photos\/a\/b\.webp$/);
    expect(init.method).toBe("PUT");
    expect(init.headers["x-upsert"]).toBe("true");
    expect(init.headers.Authorization).toBe("Bearer KEY");
    expect(init.headers.apikey).toBe("KEY");
    expect(init.headers["Content-Type"]).toBe("image/webp");
  });
  it("retries 5xx up to 3 times then succeeds", async () => {
    const f = vi.fn()
      .mockResolvedValueOnce(json({}, 502)).mockResolvedValueOnce(json({}, 503)).mockResolvedValueOnce(json({}));
    await uploadObject("b", "p", Buffer.from("x"), "image/webp", "KEY", f as any, noSleep);
    expect(f).toHaveBeenCalledTimes(3);
  });
  it("drains the 5xx body before the retry sleep", async () => {
    const order: string[] = [];
    const bad = json({}, 503);
    const orig = bad.arrayBuffer.bind(bad);
    Object.defineProperty(bad, "arrayBuffer", { value: async () => { order.push("drain"); return orig(); } });
    const f = vi.fn().mockResolvedValueOnce(bad).mockResolvedValueOnce(json({}));
    const sleep = vi.fn(async () => { order.push("sleep"); });
    await uploadObject("b", "p", Buffer.from("x"), "image/webp", "KEY", f as any, { sleep });
    expect(order).toEqual(["drain", "sleep"]);
  });
  it("gives up after 3 attempts and does not leak the key", async () => {
    const f = vi.fn(async () => json({ error: "bad" }, 502));
    const err = await uploadObject("b", "p", Buffer.from("x"), "image/webp", "SECRETKEY", f as any, noSleep).catch((e) => e);
    expect(f).toHaveBeenCalledTimes(3);
    expect(String(err.message)).toContain("502");
    expect(String(err.message)).not.toContain("SECRETKEY");
  });
  it("does not retry 4xx", async () => {
    const f = vi.fn(async () => json({}, 400));
    await expect(uploadObject("b", "p", Buffer.from("x"), "image/webp", "K", f as any, noSleep)).rejects.toThrow(/400/);
    expect(f).toHaveBeenCalledTimes(1);
  });
});

describe("downloadObject", () => {
  it("GETs bytes with auth", async () => {
    const f = vi.fn(async (..._a: any[]) => new Response(Buffer.from("png-bytes"), { status: 200 }));
    const b = await downloadObject("photo-originals", "x.png", "KEY", f as any, noSleep);
    expect(b.toString()).toBe("png-bytes");
    const [url, init] = f.mock.calls[0]!;
    expect(String(url)).toMatch(/\/storage\/v1\/object\/photo-originals\/x\.png$/);
    expect(init.headers.Authorization).toBe("Bearer KEY");
  });
  it("throws on 404", async () => {
    const f = vi.fn(async () => new Response("nope", { status: 404 }));
    await expect(downloadObject("b", "p", "K", f as any, noSleep)).rejects.toThrow(/404/);
  });
});

describe("getServiceKey", () => {
  it("picks service_role, retrying a 502", async () => {
    const f = vi.fn()
      .mockResolvedValueOnce(json({}, 502))
      .mockResolvedValueOnce(json([{ name: "anon", api_key: "A" }, { name: "service_role", api_key: "S" }]));
    expect(await getServiceKey(f as any, noSleep)).toBe("S");
    expect(f).toHaveBeenCalledTimes(2);
    expect(String(f.mock.calls[0]![0])).toMatch(/\/projects\/[^/]+\/api-keys$/);
  });
  it("errors without printing keys when service_role is missing", async () => {
    const f = vi.fn(async () => json([{ name: "anon", api_key: "ANONSECRET" }]));
    const err = await getServiceKey(f as any, noSleep).catch((e) => e);
    expect(err.message).toMatch(/service_role/);
    expect(err.message).not.toContain("ANONSECRET");
  });
});
