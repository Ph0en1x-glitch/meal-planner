import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { CELL, contactSheet } from "../src/sheet.js";

const tile = (r: number) =>
  sharp({ create: { width: 200, height: 200, channels: 3, background: { r, g: 80, b: 80 } } }).png().toBuffer();

describe("contactSheet", () => {
  it("returns a JPEG 4 cells wide for 5 items", async () => {
    const items = await Promise.all([10, 60, 110, 160, 210].map(async (r, i) => ({ id: `id${i}`, title: `Recipe <${i}> & co`, image: await tile(r) })));
    const jpg = await contactSheet(items);
    const m = await sharp(jpg).metadata();
    expect(m.format).toBe("jpeg");
    expect(m.width).toBe(4 * CELL);
    expect(m.height).toBeGreaterThan(CELL);
  });
  it("honours cols", async () => {
    const jpg = await contactSheet([{ id: "a", title: "A", image: await tile(1) }], 2);
    expect((await sharp(jpg).metadata()).width).toBe(2 * CELL);
  });
});
