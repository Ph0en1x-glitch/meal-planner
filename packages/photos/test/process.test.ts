import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { normalizeCutout } from "../src/process.js";

/** Transparent W x H canvas with an opaque ellipse (cx, cy, rx, ry). */
async function ellipse(w: number, h: number, cx: number, cy: number, rx: number, ry: number): Promise<Buffer> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="#c33"/></svg>`;
  return sharp(Buffer.from(svg)).ensureAlpha().raw().toBuffer({ resolveWithObject: true }).then(({ data, info }) =>
    sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer(),
  );
}

async function opaqueWidth(webp: Buffer): Promise<{ size: number; extent: number }> {
  const { data, info } = await sharp(webp).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let min = info.width, max = -1;
  for (let y = 0; y < info.height; y++)
    for (let x = 0; x < info.width; x++)
      if (data[(y * info.width + x) * 4 + 3]! > 16) { min = Math.min(min, x); max = Math.max(max, x); }
  return { size: info.width, extent: max - min + 1 };
}

describe("normalizeCutout", () => {
  it("normalizes a centered disc to 768 and 320 with no flags", async () => {
    const r = await normalizeCutout(await ellipse(960, 960, 480, 480, 300, 300));
    const full = await sharp(r.full).metadata();
    const thumb = await sharp(r.thumb).metadata();
    expect(full).toMatchObject({ format: "webp", width: 768, height: 768 });
    expect(thumb).toMatchObject({ format: "webp", width: 320, height: 320 });
    expect(r.flags).toEqual([]);
    const { size, extent } = await opaqueWidth(r.full);
    expect(extent / size).toBeGreaterThan(0.9);
    expect(extent / size).toBeLessThan(0.94);
  });
  it("flags a disc touching the left edge", async () => {
    const r = await normalizeCutout(await ellipse(960, 960, 300, 480, 300, 300));
    expect(r.flags).toContain("touches_edge");
  });
  it("flags a tiny dot as empty_alpha", async () => {
    const r = await normalizeCutout(await ellipse(960, 960, 480, 480, 20, 20));
    expect(r.flags).toContain("empty_alpha");
  });
  it("flags a 2:1 ellipse as not_round", async () => {
    const r = await normalizeCutout(await ellipse(960, 960, 480, 480, 440, 220));
    expect(r.flags).toContain("not_round");
    expect(r.flags).not.toContain("touches_edge");
  });
  it("handles a fully transparent image without throwing", async () => {
    const blank = await sharp({ create: { width: 64, height: 64, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toBuffer();
    const r = await normalizeCutout(blank);
    expect(r.flags).toContain("empty_alpha");
  });
});
