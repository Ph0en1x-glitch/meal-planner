// End-to-end test of the mobile app's data layer against the deployed backend, with a throwaway anonymous user.
// Importing apps/mobile/src/data/api/* from Node is impractical: lib/supabase.ts pulls in React Native modules
// (AsyncStorage, SecureStore, NetInfo). So this script uses supabase-js with the SAME calls as those modules:
//   plan.ts     supabase.functions.invoke("plan", { body })
//   profile.ts  rpc("my_household_id") + from("household_profile").update(..).eq("household_id", id)
//   shopping.ts from("shopping_list_items").update({ checked }).eq("plan_id").eq("product_id")  (ops.ts setChecked)
//   family.ts   rpc("household_member_list"), from("household_members").update({ display_name }).eq("user_id")
// The anon key stays in memory and is never printed; the user is deleted in a finally block.
import { createClient } from "@supabase/supabase-js";
import { api, PROJECT_URL, REF, runSql } from "./lib/supabase.mjs";
import { createChecks, findCookSlot, redact, safeUuid, slotsOf } from "./lib/e2e.mjs";

const { check, failures } = createChecks((m) => console.log(m));

const { body: keys } = await api(`/projects/${REF}/api-keys`);
const anonKey = Array.isArray(keys) ? keys.find((k) => k.name === "anon")?.api_key : undefined;
if (!anonKey) {
  console.error("app-e2e: no anon key returned by the api-keys endpoint");
  process.exit(1);
}

const supabase = createClient(PROJECT_URL, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
let userId;

async function cleanup() {
  if (!userId) return;
  try {
    await runSql(`delete from auth.users where id = '${safeUuid(userId)}' and is_anonymous`);
    console.log("cleanup: anonymous e2e user deleted");
  } catch (e) {
    console.warn(`cleanup failed: ${redact(e.message)}`);
  }
}

/** Same call as plan.ts callPlan; returns { status, plan, error }. */
async function plan(body) {
  const { data, error } = await supabase.functions.invoke("plan", { body });
  const status = error?.context?.status ?? (error ? 0 : 200);
  console.log(`plan ${body.action}: HTTP ${status}${error ? ` ${error.name}` : ""}`);
  return { status, plan: data?.plan, error };
}

try {
  // 1. anonymous sign-up
  const su = await supabase.auth.signInAnonymously();
  userId = su.data.user?.id;
  console.log(`signup (anonymous): HTTP ${su.error?.status ?? 200}`);
  if (!check("anonymous sign-up", !su.error && !!userId, su.error?.message)) throw new Error("no user");

  // 2. profile: lunch + dinner, 5 cooks
  const hh = await supabase.rpc("my_household_id");
  check("my_household_id", !hh.error && !!hh.data, `HTTP ${hh.status}`);
  const upd = await supabase.from("household_profile")
    .update({ meal_types: ["lunch", "dinner"], cooks_per_week: 5 }).eq("household_id", hh.data).select("*");
  console.log(`update household_profile: HTTP ${upd.status}`);
  check("profile update", !upd.error && upd.data?.length === 1, upd.error?.message);

  // 3. generate
  const gen = await plan({ action: "generate" });
  if (!check("generate", gen.status === 200 && Array.isArray(gen.plan?.days))) throw new Error("no plan");

  // 4. get, same id
  const got = await plan({ action: "get", planId: gen.plan.id });
  check("get returns the same plan id", got.status === 200 && got.plan?.id === gen.plan.id);

  // 5. shopping item checked_by
  const items = await supabase.from("shopping_list_items").select("product_id, checked").eq("plan_id", gen.plan.id).limit(1);
  const item = items.data?.[0];
  if (check("shopping list has items", !items.error && !!item, items.error?.message)) {
    const tick = await supabase.from("shopping_list_items").update({ checked: true })
      .eq("plan_id", gen.plan.id).eq("product_id", item.product_id).select("id");
    console.log(`setChecked: HTTP ${tick.status}`);
    check("setChecked updated one row", !tick.error && tick.data?.length === 1, tick.error?.message);
    const back = await supabase.from("shopping_list_items").select("checked, checked_by")
      .eq("plan_id", gen.plan.id).eq("product_id", item.product_id).single();
    check("checked read back, checked_by = user id", back.data?.checked === true && back.data?.checked_by === userId);
  }

  // 6. members
  const list = await supabase.rpc("household_member_list");
  check("household_member_list: 1 row, is_me", !list.error && list.data?.length === 1 && list.data[0].is_me === true,
    list.error?.message);

  // 7. display name
  const nm = await supabase.from("household_members").update({ display_name: "E2E" }).eq("user_id", userId);
  check("set display_name", !nm.error, nm.error?.message);
  const list2 = await supabase.rpc("household_member_list");
  check("display_name via RPC", list2.data?.[0]?.display_name === "E2E");

  // 8. replace a cook slot
  const cook = findCookSlot(gen.plan);
  if (check("plan has a cook slot", !!cook)) {
    const rep = await plan({ action: "replace", planId: gen.plan.id, day: cook.day, meal: cook.meal });
    const after = rep.plan ? slotsOf(rep.plan).find((s) => s.day === cook.day && s.meal === cook.meal) : undefined;
    const noMore = after && after.recipeId === cook.recipeId && rep.plan.warnings.includes("not_enough_recipes");
    check("replace cook slot", rep.status === 200 && !!after && (after.recipeId !== cook.recipeId || noMore));
  }
} catch (e) {
  if (e.message !== "no user" && e.message !== "no plan") check(`unexpected error: ${redact(e.message)}`, false);
} finally {
  await cleanup();
}
const ok = failures.length === 0;
console.log(ok ? "APP E2E OK" : `APP E2E FAILED: ${failures.join("; ")}`);
process.exit(ok ? 0 : 1);
