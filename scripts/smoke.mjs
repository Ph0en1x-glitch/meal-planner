// End-to-end smoke test against the deployed `plan` function with a fresh anonymous user:
// sign up anonymously, generate a plan, replace slot 0. The anon key stays in memory only.
import { api, PROJECT_URL, REF, runSql } from "./lib/supabase.mjs";

const { body: keys } = await api(`/projects/${REF}/api-keys`);
const anonKey = keys.find((k) => k.name === "anon")?.api_key;
if (!anonKey) {
  console.error("smoke: no anon key returned by the api-keys endpoint");
  process.exit(1);
}

const signup = await fetch(`${PROJECT_URL}/auth/v1/signup`, {
  method: "POST",
  headers: { apikey: anonKey, "Content-Type": "application/json" },
  body: "{}",
});
const session = await signup.json().catch(() => ({}));
console.log(`signup (anonymous): HTTP ${signup.status}`);
const userId = session.user?.id;

/** Best effort: remove the throwaway user (its household and plans cascade). */
async function cleanup() {
  if (!userId || process.argv.includes("--keep-user")) return;
  try {
    await runSql(`delete from auth.users where id = '${String(userId).replace(/[^0-9a-f-]/gi, "")}' and is_anonymous`);
    console.log("cleanup: anonymous smoke user deleted");
  } catch (e) {
    console.warn(`cleanup failed: ${e.message}`);
  }
}

if (signup.status !== 200 || typeof session.access_token !== "string") {
  // Print only error fields: a successful body would contain tokens.
  const detail = `${session.error_code ?? session.code ?? ""} ${session.msg ?? session.message ?? ""}`.trim();
  console.error(signup.status === 200
    ? "smoke: sign-up returned 200 but no access_token"
    : `smoke: anonymous sign-up failed (HTTP ${signup.status})${detail ? `: ${detail}` : ""}`);
  await cleanup();
  process.exit(1);
}

async function plan(payload) {
  const res = await fetch(`${PROJECT_URL}/functions/v1/plan`, {
    method: "POST",
    headers: { apikey: anonKey, Authorization: `Bearer ${session.access_token}`, "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const text = await res.text();
  let body = null;
  try {
    body = JSON.parse(text);
  } catch {
    /* not JSON */
  }
  const p = body?.plan;
  console.log(`${payload.action}: HTTP ${res.status}` + (p
    ? `, slots=${p.slots.length} [${p.slots.map((s) => s.recipeId).join(", ")}], warnings=${JSON.stringify(p.warnings)}, total=${p.shopping.totalCzk} CZK`
    : `, body=${text.slice(0, 500)}`));
  return { status: res.status, plan: p };
}

let ok = false;
try {
  const gen = await plan({ action: "generate" });
  if (gen.status === 200 && gen.plan?.slots.length >= 1) {
    const rep = await plan({ action: "replace", planId: gen.plan.id, slot: 0 });
    const changed = rep.plan && rep.plan.slots[0].recipeId !== gen.plan.slots[0].recipeId;
    const noMore = rep.plan?.warnings.includes("not_enough_recipes");
    ok = rep.status === 200 && (changed || noMore);
    console.log(`replace slot 0: ${changed ? `${gen.plan.slots[0].recipeId} -> ${rep.plan.slots[0].recipeId}` : noMore ? "unchanged (not_enough_recipes)" : "NOT changed"}`);
  }
} finally {
  await cleanup();
}
console.log(ok ? "SMOKE OK" : "SMOKE FAILED");
process.exit(ok ? 0 : 1);
