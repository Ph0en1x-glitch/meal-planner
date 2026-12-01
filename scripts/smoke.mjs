// End-to-end smoke test against the deployed `plan` function with a fresh anonymous user:
// sign up anonymously, generate a week with the default profile (dinner only, 4 cooks), read it back with `get`,
// replace its first cook slot, and read it back again. The default week must cover every dinner: no
// `not_enough_cooks` and no empty slot.
// The anon key stays in memory only.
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
  console.log(`${payload.action}: HTTP ${res.status}` + (p ? `, ${describe(p)}` : `, body=${text.slice(0, 500)}`));
  return { status: res.status, plan: p };
}

const slotsOf = (p) => p.days.flatMap((d) => d.slots);
function describe(p) {
  const counts = {};
  for (const s of slotsOf(p)) counts[s.kind] = (counts[s.kind] ?? 0) + 1;
  const kinds = Object.entries(counts).map(([k, n]) => `${k}=${n}`).join(" ");
  return `slots: ${kinds}, warnings=${JSON.stringify(p.warnings)}, total=${p.shopping.totalCzk} CZK`;
}

let ok = false;
try {
  const gen = await plan({ action: "generate" });
  const cook = gen.status === 200 && Array.isArray(gen.plan?.days) ? slotsOf(gen.plan).find((s) => s.kind === "cook") : undefined;
  const covered = cook !== undefined && !gen.plan.warnings.includes("not_enough_cooks")
    && slotsOf(gen.plan).every((s) => s.kind !== "empty");
  if (!cook) {
    console.log("generate: no cook slot to replace");
  } else if (!covered) {
    console.log("generate: the default week is not fully covered (not_enough_cooks or an empty slot)");
  } else {
    // The new week starts tomorrow, so no plan covers today: `get` without args falls back to the latest plan.
    const got = await plan({ action: "get" });
    const gotOk = got.status === 200 && got.plan?.id === gen.plan.id;
    if (!gotOk) console.log(`get: expected plan ${gen.plan.id}, got ${got.plan?.id ?? "none"}`);
    const rep = await plan({ action: "replace", planId: gen.plan.id, day: cook.day, meal: cook.meal });
    const after = Array.isArray(rep.plan?.days)
      ? slotsOf(rep.plan).find((s) => s.day === cook.day && s.meal === cook.meal) : undefined;
    const changed = after !== undefined && after.recipeId !== cook.recipeId;
    // Judged on this replace's own effect: a new recipe whose leftovers follow it, or an unchanged slot with a
    // not_enough_recipes the generated plan did not already carry.
    const leftoversFollow = changed && slotsOf(rep.plan)
      .filter((s) => s.kind === "leftover" && s.cookOf?.day === cook.day && s.cookOf?.meal === cook.meal)
      .every((s) => s.recipeId === after.recipeId);
    const noMore = after !== undefined && !changed && !gen.plan.warnings.includes("not_enough_recipes")
      && rep.plan.warnings.includes("not_enough_recipes");
    const reread = rep.status === 200 ? await plan({ action: "get", planId: gen.plan.id }) : undefined;
    const rereadOk = reread?.status === 200 && JSON.stringify(reread.plan) === JSON.stringify(rep.plan);
    if (reread && !rereadOk) console.log("get after replace: differs from the replace response");
    ok = gotOk && rep.status === 200 && ((changed && leftoversFollow) || noMore) && rereadOk;
    const label = `replace day ${cook.day} ${cook.meal}`;
    console.log(`${label}: ${changed ? `${cook.recipeId} -> ${after.recipeId}${leftoversFollow ? "" : " (leftovers NOT updated)"}`
      : noMore ? "unchanged (new not_enough_recipes)" : "NOT changed"}`);
  }
} finally {
  await cleanup();
}
console.log(ok ? "SMOKE OK" : "SMOKE FAILED");
process.exit(ok ? 0 : 1);
