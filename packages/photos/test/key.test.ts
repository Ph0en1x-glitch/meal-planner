import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { keyBackground } from "../src/key.js";

const N = 200;
async function scene(): Promise<Buffer> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${N}" height="${N}">
    <rect width="${N}" height="${N}" fill="#3B6EA5"/>
    <circle cx="108" cy="108" r="78" fill="#2a5078"/>
    <circle cx="100" cy="100" r="70" fill="#f4f1ea"/>
    <circle cx="100" cy="100" r="8" fill="#3B6EA5"/></svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}
async function px(png: Buffer) {
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return (x: number, y: number) => Array.from(data.subarray((y * info.width + x) * 4, (y * info.width + x) * 4 + 4));
}

describe("keyBackground", () => {
  it("keeps the plate opaque, drops background and shadow, keeps interior blue", async () => {
    const at = await px(await keyBackground(await scene()));
    expect(at(100, 60)[3]).toBe(255); // plate
    expect(at(100, 100)[3]).toBe(255); // blue dot inside the plate
    expect(at(5, 5)[3]).toBe(0); // backdrop
    expect(at(100 + 74, 100 + 74)[3]).toBe(0); // shadow ring outside the plate
  });
  it("drops dark and teal cast shadows and stray corner blobs", async () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${N}" height="${N}">
      <rect width="${N}" height="${N}" fill="#3B6EA5"/>
      <rect x="150" y="60" width="30" height="40" fill="rgb(10,20,35)"/>
      <rect x="150" y="110" width="30" height="40" fill="rgb(17,52,61)"/>
      <circle cx="100" cy="100" r="60" fill="#f4f1ea"/>
      <rect x="5" y="5" width="20" height="12" fill="#f8f8f8"/></svg>`;
    const at = await px(await keyBackground(await sharp(Buffer.from(svg)).png().toBuffer()));
    expect(at(100, 100)[3]).toBe(255);
    expect(at(165, 80)[3]).toBe(0);
    expect(at(165, 130)[3]).toBe(0);
    expect(at(15, 10)[3]).toBe(0);
  });
  it("leaves no blue cast on the rim", async () => {
    const at = await px(await keyBackground(await scene()));
    for (let a = 0; a < 360; a += 15) {
      const x = Math.round(100 + 70 * Math.cos((a * Math.PI) / 180));
      const y = Math.round(100 + 70 * Math.sin((a * Math.PI) / 180));
      for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const [r, g, b, al] = at(x + dx, y + dy);
        if (al! > 0) expect(b).toBeLessThanOrEqual(Math.max(r!, g!) + 6);
      }
    }
  });
});
