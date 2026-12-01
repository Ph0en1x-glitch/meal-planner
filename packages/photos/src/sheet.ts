import sharp, { type OverlayOptions } from "sharp";

export const CELL = 320;
const CAPTION = 48;

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** A JPEG grid (cols wide) of images on white with `id` and title captions under each. */
export async function contactSheet(
  items: { id: string; title: string; image: Buffer }[],
  cols = 4,
): Promise<Buffer> {
  const rows = Math.max(1, Math.ceil(items.length / cols));
  const cellH = CELL + CAPTION;
  const layers: OverlayOptions[] = [];
  for (const [i, it] of items.entries()) {
    const left = (i % cols) * CELL;
    const top = Math.floor(i / cols) * cellH;
    const img = await sharp(it.image)
      .resize(CELL - 8, CELL - 8, { fit: "contain", background: { r: 255, g: 255, b: 255, alpha: 1 } })
      .flatten({ background: "#ffffff" })
      .png()
      .toBuffer();
    layers.push({ input: img, left: left + 4, top: top + 4 });
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" width="${CELL}" height="${CAPTION}">` +
      `<text x="8" y="18" font-family="sans-serif" font-size="13" font-weight="bold" fill="#222">${esc(clip(it.id, 38))}</text>` +
      `<text x="8" y="38" font-family="sans-serif" font-size="13" fill="#555">${esc(clip(it.title, 38))}</text></svg>`;
    layers.push({ input: Buffer.from(svg), left, top: top + CELL });
  }
  return sharp({ create: { width: cols * CELL, height: rows * cellH, channels: 3, background: "#ffffff" } })
    .composite(layers)
    .jpeg({ quality: 85 })
    .toBuffer();
}
