import sharp from "sharp";

const RADIUS = 3;

/** Dilates a boolean mask by `r` pixels (Chebyshev) with two separable passes. */
function dilate(mask: Uint8Array, w: number, h: number, r: number): Uint8Array {
  const tmp = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let v = 0;
      for (let k = Math.max(0, x - r); k <= Math.min(w - 1, x + r) && !v; k++) v = mask[y * w + k]!;
      tmp[y * w + x] = v;
    }
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let v = 0;
      for (let k = Math.max(0, y - r); k <= Math.min(h - 1, y + r) && !v; k++) v = tmp[k * w + x]!;
      out[y * w + x] = v;
    }
  return out;
}

/**
 * Keys a blue-backdrop photo (any image format sharp can decode) into an RGBA PNG: background-like blue pixels
 * connected to the border become transparent, everything else opaque. Interior blue items survive because the
 * flood fill starts only at the border. Alpha is median-5 / gaussian-1.2 smoothed and the rim is despilled.
 */
export async function keyBackground(rgb: Buffer): Promise<Buffer> {
  const { data, info } = await sharp(rgb).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  const like = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const r = data[i * 3]!, g = data[i * 3 + 1]!, b = data[i * 3 + 2]!;
    const lum = (r + g + b) / 3;
    like[i] = (b - r > 20 && (b + g) / 2 - r > 20 && b >= g - 10) || (lum < 50 && b >= r + 4) ? 1 : 0;
  }
  const bg = new Uint8Array(w * h);
  const stack: number[] = [];
  const push = (i: number) => { if (like[i] && !bg[i]) { bg[i] = 1; stack.push(i); } };
  for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
  while (stack.length) {
    const i = stack.pop()!;
    const x = i % w;
    if (x > 0) push(i - 1);
    if (x < w - 1) push(i + 1);
    if (i >= w) push(i - w);
    if (i < w * (h - 1)) push(i + w);
  }
  // Keep only the largest 4-connected opaque component (the plate); stray blobs become transparent.
  const label = new Int32Array(w * h);
  let best = 0, bestSize = 0, next = 0;
  for (let s0 = 0; s0 < w * h; s0++) {
    if (bg[s0] || label[s0]) continue;
    const id = ++next;
    let size = 0;
    label[s0] = id;
    stack.push(s0);
    while (stack.length) {
      const i = stack.pop()!;
      size++;
      const x = i % w;
      const nb = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i >= w ? i - w : -1, i < w * (h - 1) ? i + w : -1];
      for (const n of nb) if (n >= 0 && !bg[n] && !label[n]) { label[n] = id; stack.push(n); }
    }
    if (size > bestSize) { bestSize = size; best = id; }
  }
  const hard = Buffer.alloc(w * h);
  for (let i = 0; i < w * h; i++) hard[i] = label[i] === best && best !== 0 ? 255 : 0;
  const alpha = await sharp(hard, { raw: { width: w, height: h, channels: 1 } })
    .median(5).blur(1.2).extractChannel(0).raw().toBuffer();

  const transparent = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) transparent[i] = alpha[i] === 0 ? 1 : 0;
  const near = dilate(transparent, w, h, RADIUS);
  const out = Buffer.alloc(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const r = data[i * 3]!, g = data[i * 3 + 1]!;
    let b = data[i * 3 + 2]!;
    const a = alpha[i]!;
    if ((a > 0 && a < 255) || near[i]) b = Math.min(b, Math.max(r, g) + 6);
    out[i * 4] = r; out[i * 4 + 1] = g; out[i * 4 + 2] = b; out[i * 4 + 3] = a;
  }
  return sharp(out, { raw: { width: w, height: h, channels: 4 } }).png().toBuffer();
}
