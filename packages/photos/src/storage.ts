// Supabase Storage helpers. The service-role key is fetched from the Management API, kept in memory only,
// and never logged or included in error messages. Mirrors REF / PROJECT_URL from scripts/lib/supabase.mjs.
type FetchLike = typeof fetch;
export interface StorageOpts { sleep?: (ms: number) => Promise<void> }

const REF = process.env.SUPABASE_PROJECT_REF ?? "ssmrmhapfpoflqtwccgr";
const API = process.env.SUPABASE_API_URL ?? "https://api.supabase.com/v1";
const PROJECT_URL = `https://${REF}.supabase.co`;
const MAX_ATTEMPTS = 3;
const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** fetch with up to 3 attempts on 5xx / network errors, backing off 500ms, 1s. Never includes headers in errors. */
async function call(label: string, url: string, init: RequestInit, f: FetchLike, opts: StorageOpts): Promise<Response> {
  const sleep = opts.sleep ?? defaultSleep;
  for (let attempt = 1; ; attempt++) {
    let res: Response | undefined;
    let netErr = "";
    try {
      res = await f(url, init);
    } catch (e) {
      netErr = e instanceof Error ? e.message : "network error";
    }
    if (res && res.status < 500) {
      if (res.ok) return res;
      const text = await res.text().catch(() => "");
      throw new Error(`${label} -> HTTP ${res.status}: ${text.slice(0, 200)}`);
    }
    if (attempt >= MAX_ATTEMPTS) {
      const text = res ? await res.text().catch(() => "") : netErr;
      throw new Error(`${label} -> ${res ? `HTTP ${res.status}` : "failed"} after ${attempt} attempts: ${text.slice(0, 200)}`);
    }
    if (res) await res.arrayBuffer().catch(() => {});
    await sleep(500 * 2 ** (attempt - 1));
  }
}

const authHeaders = (key: string) => ({ Authorization: `Bearer ${key}`, apikey: key });
const objectUrl = (bucket: string, path: string) => `${PROJECT_URL}/storage/v1/object/${bucket}/${path}`;

export async function uploadObject(
  bucket: string, path: string, bytes: Buffer, contentType: string, serviceKey: string,
  fetchImpl: FetchLike = fetch, opts: StorageOpts = {},
): Promise<void> {
  await call(`PUT ${bucket}/${path}`, objectUrl(bucket, path), {
    method: "PUT",
    headers: { ...authHeaders(serviceKey), "Content-Type": contentType, "x-upsert": "true" },
    body: new Uint8Array(bytes),
  }, fetchImpl, opts);
}

export async function downloadObject(
  bucket: string, path: string, serviceKey: string,
  fetchImpl: FetchLike = fetch, opts: StorageOpts = {},
): Promise<Buffer> {
  const res = await call(`GET ${bucket}/${path}`, objectUrl(bucket, path), {
    headers: authHeaders(serviceKey),
  }, fetchImpl, opts);
  return Buffer.from(await res.arrayBuffer());
}

/** Fetches the project's service_role key via the Management API (token injected by the network proxy). */
export async function getServiceKey(fetchImpl: FetchLike = fetch, opts: StorageOpts = {}): Promise<string> {
  const res = await call("GET api-keys", `${API}/projects/${REF}/api-keys`, {
    headers: { Authorization: "Bearer proxy-injected" },
  }, fetchImpl, opts);
  const keys: unknown = await res.json().catch(() => null);
  const key = Array.isArray(keys) ? keys.find((k: any) => k?.name === "service_role")?.api_key : undefined;
  if (typeof key !== "string" || !key) throw new Error("api-keys response has no service_role key");
  return key;
}
