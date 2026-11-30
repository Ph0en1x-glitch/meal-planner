// Shared helpers for the Supabase Management API scripts.
// The personal access token is never read here: the network proxy (an environment network secret)
// replaces the placeholder bearer value on requests to api.supabase.com.
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
export const REF = process.env.SUPABASE_PROJECT_REF ?? "ssmrmhapfpoflqtwccgr";
export const API = process.env.SUPABASE_API_URL ?? "https://api.supabase.com/v1";
export const PROJECT_URL = `https://${REF}.supabase.co`;

const AUTH = { Authorization: "Bearer proxy-injected" };

/** Calls the Management API; on HTTP >= 400 throws with the status and response body (scripts then exit 1). */
export async function api(path, init = {}) {
  const res = await fetch(`${API}${path}`, { ...init, headers: { ...AUTH, ...init.headers } });
  const text = await res.text();
  if (res.status >= 400) {
    throw new Error(`${init.method ?? "GET"} ${path} -> HTTP ${res.status}\n${text}`);
  }
  let body = text;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    /* keep text */
  }
  return { status: res.status, body };
}

/** Runs SQL as `postgres` via the Management API; returns the rows of the last statement. */
export async function runSql(query) {
  const { body } = await api(`/projects/${REF}/database/query`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ query }),
  });
  return body;
}
