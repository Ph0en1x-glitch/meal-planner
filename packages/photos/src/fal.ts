import type { SpendLedger } from "./spend.js";

export class FalBalanceError extends Error {
  constructor(msg: string) { super(msg); this.name = "FalBalanceError"; }
}
export class FalError extends Error {
  constructor(msg: string, public status?: number) { super(msg); this.name = "FalError"; }
}

type FetchLike = typeof fetch;
export interface FalOpts { sleep?: (ms: number) => Promise<void> }

const FLUX = "fal-ai/flux-2-pro";
const MAX_RETRIES = 5;
const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

async function post(model: string, body: unknown, fetchImpl: FetchLike, opts: FalOpts): Promise<any> {
  const sleep = opts.sleep ?? defaultSleep;
  for (let attempt = 0; ; attempt++) {
    const res = await fetchImpl(`https://fal.run/${model}`, {
      method: "POST",
      headers: { Authorization: "Key proxy-injected", "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (res.ok) return res.json();
    const text = await res.text().catch(() => "");
    if (res.status === 402 || (res.status === 403 && /balance|billing|credit|quota/i.test(text))) {
      throw new FalBalanceError(`fal ${res.status}: ${text.slice(0, 200)}`);
    }
    if (res.status === 429 && attempt < MAX_RETRIES) {
      // ASSUMPTION: fal does not bill 429 responses, so retries reuse the single reservation.
      const ra = Number(res.headers.get("retry-after"));
      await sleep(Number.isFinite(ra) && ra > 0 ? Math.min(ra, 60) * 1000 : 1000 * 2 ** attempt);
      continue;
    }
    throw new FalError(`fal ${res.status}: ${text.slice(0, 200)}`, res.status);
  }
}

function decode(json: any): { bytes: Buffer; mime: string } {
  const url: unknown = json?.images?.[0]?.url ?? json?.image?.url;
  const m = typeof url === "string" ? /^data:([^;,]+);base64,(.*)$/s.exec(url) : null;
  if (!m) throw new FalError("fal response has no base64 data URI image");
  return { bytes: Buffer.from(m[2]!, "base64"), mime: m[1]! };
}

/** Reserves spend first (written before the request), then generates. */
export async function falGenerate(
  model: string, input: Record<string, unknown>, ledger: SpendLedger,
  fetchImpl: FetchLike = fetch, opts: FalOpts = {}, note = "generate",
): Promise<{ bytes: Buffer; mime: string }> {
  ledger.reserve(model, note);
  const body = {
    ...(model === FLUX ? { image_size: { width: 960, height: 960 } } : {}),
    ...input,
    sync_mode: true,
  };
  return decode(await post(model, body, fetchImpl, opts));
}

export async function falRemoveBackground(
  png: Buffer, ledger: SpendLedger, fetchImpl: FetchLike = fetch, opts: FalOpts = {}, note = "remove-background",
): Promise<Buffer> {
  const model = "fal-ai/birefnet/v2";
  ledger.reserve(model, note);
  const body = { image_url: `data:image/png;base64,${png.toString("base64")}`, sync_mode: true };
  return decode(await post(model, body, fetchImpl, opts)).bytes;
}
