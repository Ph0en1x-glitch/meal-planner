import sharp from "sharp";

export interface Normalized { full: Buffer; thumb: Buffer; flags: string[] }

const ALPHA_MIN = 16;
const PAD = 0.04;
const FULL = 768;
const THUMB = 320;
const TRANSPARENT = { r: 0, g: 0, b: 0, alpha: 0 };

/** Crops a cutout to its alpha bounding box, pads it to a square and renders 768 / 320 WebP with alpha. */
export async function normalizeCutout(rgba: Buffer): Promise<Normalized> {
  const { data, info } = await sharp(rgba).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  let minX = w, minY = h, maxX = -1, maxY = -1, opaque = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * 4 + 3]! > ALPHA_MIN) {
        opaque++;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  const flags: string[] = [];
  const empty = maxX < 0;
  if (empty) { minX = 0; minY = 0; maxX = w - 1; maxY = h - 1; }
  const bw = maxX - minX + 1;
  const bh = maxY - minY + 1;
  if (empty || opaque / (w * h) < 0.15) flags.push("empty_alpha");
  if (!empty && (minX === 0 || minY === 0 || maxX === w - 1 || maxY === h - 1)) flags.push("touches_edge");
  const aspect = bw / bh;
  if (aspect < 0.85 || aspect > 1.18) flags.push("not_round");

  const side = Math.round(Math.max(bw, bh) * (1 + 2 * PAD));
  const left = Math.floor((side - bw) / 2);
  const top = Math.floor((side - bh) / 2);
  const square = await sharp(data, { raw: { width: w, height: h, channels: 4 } })
    .extract({ left: minX, top: minY, width: bw, height: bh })
    .extend({ top, bottom: side - bh - top, left, right: side - bw - left, background: TRANSPARENT })
    .png()
    .toBuffer();
  const render = (n: number) =>
    sharp(square).resize(n, n, { fit: "fill" }).webp({ quality: 82, alphaQuality: 100 }).toBuffer();
  return { full: await render(FULL), thumb: await render(THUMB), flags };
}
