// Screenshots of the mobile app's web export, for visual comparison with the variant D mockups.
// Serves apps/mobile/dist statically (SPA fallback to index.html), opens each route in Chromium at
// 390×844 with DPR 1 and writes <out>/<route>.png.
//
//   npm run app:screens -- --out <dir> [--lang ru|cs|en] [--routes menu,list] [--build]
//
// Builds the export first when --build is given or apps/mobile/dist is missing.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { createRequire } from "node:module";

// Loaded through require so a globally installed Playwright (NODE_PATH) works as well as a local one.
const { chromium } = createRequire(import.meta.url)("playwright");

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const APP = join(ROOT, "apps/mobile");
const DIST = join(APP, "dist");
const TAB_ROUTES = ["menu", "list", "pantry", "family"];
const ONBOARDING_ROUTES = [
  "onboarding",
  "onboarding/household",
  "onboarding/meals",
  "onboarding/allergies",
  "onboarding/tastes",
  "onboarding/budget",
  "family/join",
];
// Stack screens of an onboarded user (no tab bar).
const STACK_ROUTES = ["family/account", "family/settings", "family/about", "recipe/2/dinner", "recipe/2/breakfast", "recipe/today"];
// The Меню tab in "Today" mode (part 4d): shot names → path, with the remembered mode set and, for
// `menu-today-empty`, no dish of the day yet (today_get → 404).
const TODAY_ROUTES = {
  "menu-today": { path: "menu" },
  "menu-today-list": { path: "menu", scroll: 640 },
  "menu-today-empty": { path: "menu", noPick: true },
};
// «Как пользоваться» and «Вопросы и предложения» (part 4e): the tutorial overlay (its flags not set,
// `next` presses of «Далее», reduced motion so the demo shows its still pose), and the Семья rows.
// `failMail`: opening mailto fails, so the copy fallback shows.
const HELP_ROUTES = {
  "menu-howto": { path: "menu", howto: true, next: 0 },
  "menu-howto-tap": { path: "menu", howto: true, next: 1 },
  "menu-howto-down": { path: "menu", howto: true, next: 2 },
  "menu-howto-list": { path: "menu", howto: true, next: 3 },
  "menu-today-howto": { path: "menu", howto: true, today: true, next: 0 },
  "menu-today-howto-plate": { path: "menu", howto: true, today: true, next: 1 },
  "family-rows": { path: "family", scroll: 700 },
  "family-howto": { path: "family", scroll: 700, click: "family-howto" },
  "family-feedback": { path: "family", scroll: 700, click: "family-feedback", failMail: true, scrollAfter: 600 },
};
const isTodayRoute = (route) => route in TODAY_ROUTES || route === "recipe/today" || HELP_ROUTES[route]?.today === true;
// Routes reachable before onboarding; every other route is shot as an onboarded, signed-in user.
const isPreOnboarding = (route) => route === "onboarding" || route.startsWith("onboarding/") || route === "family/join";
const SUPABASE_REF = "ssmrmhapfpoflqtwccgr";
// Catalog rows served instead of the live project (no live calls from screenshots).
const FIXTURES = {
  allergy_groups: [
    { id: "gluten", name: { ru: "Глютен", cs: "Lepek", en: "Gluten" } },
    { id: "milk", name: { ru: "Молоко", cs: "Mléko", en: "Milk" } },
    { id: "eggs", name: { ru: "Яйца", cs: "Vejce", en: "Eggs" } },
    { id: "nuts", name: { ru: "Орехи", cs: "Ořechy", en: "Tree nuts" } },
    { id: "peanuts", name: { ru: "Арахис", cs: "Arašídy", en: "Peanuts" } },
    { id: "fish", name: { ru: "Рыба", cs: "Ryby", en: "Fish" } },
  ],
  stores: [
    { id: "albert", name: "Albert", kind: "store" },
    { id: "billa", name: "Billa", kind: "store" },
    { id: "kaufland", name: "Kaufland", kind: "store" },
    { id: "lidl", name: "Lidl", kind: "store" },
    { id: "rohlik", name: "Rohlík.cz", kind: "delivery" },
  ],
};

// Shopping list and pantry (Task 7): today's plan, its list as in D-List, and what is at home.
const PLAN_ID = "11111111-1111-4111-8111-111111111111";
const ME = "00000000-0000-4000-8000-000000000001";
const PETR = "00000000-0000-4000-8000-000000000002";
const L = (ru, cs, en) => ({ ru, cs, en });
const SHOPPING = [
  ["tvaroh", "dairy", L("Творог", "Tvaroh", "Quark"), "g", [{ size: 250, count: 2, priceCzk: 29 }], 58, PETR],
  ["eggs", "dairy", L("Яйца M", "Vejce M", "Eggs M"), "pcs", [{ size: 10, count: 1, priceCzk: 49 }], 49, null],
  ["milk", "dairy", L("Молоко", "Mléko", "Milk"), "ml", [{ size: 1000, count: 2, priceCzk: 24 }], 48, ME],
  ["potatoes", "produce", L("Картофель", "Brambory", "Potatoes"), "g", [{ size: 2000, count: 1, priceCzk: 39 }], 39, null],
  ["paprika", "produce", L("Паприка красная", "Paprika červená", "Red pepper"), "g", [{ size: 500, count: 1, priceCzk: 45 }], 45, null],
  ["onion", "produce", L("Лук репчатый", "Cibule", "Onions"), "g", [{ size: 1000, count: 1, priceCzk: 22 }], 22, null],
  ["chicken", "meat", L("Куриное филе", "Kuřecí prsa", "Chicken breast"), "g", [{ size: 500, count: 2, priceCzk: 119 }], 238, null],
  ["bread", "bakery", L("Хлеб ржаной", "Žitný chléb", "Rye bread"), "g", [{ size: 500, count: 1, priceCzk: 35 }], 35, null],
  ["rice", "dry", L("Рис", "Rýže", "Rice"), "g", [{ size: 1000, count: 1, priceCzk: 42 }], 42, null],
].map(([product_id, department, name, unit, packs, cost_czk, checked_by], i) => ({
  id: i + 1, plan_id: PLAN_ID, product_id, department, needed: packs[0].size * packs[0].count, packs, cost_czk,
  checked: checked_by !== null, checked_by, products: { name, unit },
}));
FIXTURES.shopping_list_items = SHOPPING;
FIXTURES.pantry_items = [
  { product_id: "sour_cream", quantity: 200, products: { name: L("Сметана", "Zakysaná smetana", "Sour cream"), unit: "g", department: "dairy" } },
  { product_id: "flour", quantity: 1000, products: { name: L("Мука", "Mouka", "Flour"), unit: "g", department: "dry" } },
  { product_id: "onion", quantity: 500, products: { name: L("Лук", "Cibule", "Onion"), unit: "g", department: "produce" } },
  { product_id: "eggs", quantity: 4, products: { name: L("Яйца", "Vejce", "Eggs"), unit: "pcs", department: "dairy" } },
];
// The home week (Task 5): [meal, kind, recipeId, extra] per day, and the recipes it uses.
const WEEK = [
  [["breakfast", "quick", "syrniki"], ["dinner", "cook", "goulash"]],
  [["breakfast", "quick", "oatmeal"], ["dinner", "leftover", "goulash"]],
  [["breakfast", "quick", "syrniki"], ["dinner", "cook", "chicken_rice"]],
  [["breakfast", "quick", "oatmeal"], ["dinner", "cook", "lentil_soup", { occasion: "romantic_dinner" }]],
  [["breakfast", "quick", "omelette"], ["dinner", "leftover", "lentil_soup"]],
  [["breakfast", "quick", "oatmeal"], ["dinner", "empty", null]],
  [["breakfast", "quick", "omelette"], ["dinner", "cook", "paprikash"]],
];
const recipeRow = (id, name, minutes) => ({
  id, name, steps: [], minutes, servings: 4, kid_friendly: true, photo_path: `${id}.webp`, retired: false, recipe_ingredients: [],
});
FIXTURES.recipes = [
  recipeRow("goulash", L("Гуляш с картофелем", "Guláš s bramborami", "Goulash with potatoes"), 50),
  recipeRow("chicken_rice", L("Курица с рисом и паприкой", "Kuře s rýží a paprikou", "Chicken with rice and pepper"), 35),
  recipeRow("lentil_soup", L("Чечевичный суп", "Čočková polévka", "Lentil soup"), 40),
  recipeRow("paprikash", L("Куриный паприкаш", "Kuřecí paprikáš", "Chicken paprikash"), 45),
  recipeRow("syrniki", L("Сырники со сметаной", "Tvarohové lívance", "Quark pancakes"), 20),
  recipeRow("oatmeal", L("Овсянка с яблоком", "Ovesná kaše s jablkem", "Oatmeal with apple"), 10),
  recipeRow("omelette", L("Омлет с зеленью", "Omeleta s bylinkami", "Herb omelette"), 10),
];
// The recipe screen (Task 6), nutrition per 100 base units. The price chip shows only when every
// ingredient is on this week's list: day 2's dinner uses only listed products that are not at home (price
// shown); day 2's breakfast uses pantry products that are not on the list ("at home", no price).
const product = (name, unit, protein, fat, carbs, kcal) => ({ name, unit, protein, fat, carbs, kcal });
Object.assign(FIXTURES.recipes.find((r) => r.id === "chicken_rice"), {
  steps: [
    L("Нарежьте курицу кубиками, посолите и поперчите.", "Kuře nakrájejte na kostky, osolte a opepřete.", "Dice the chicken and season it."),
    L("Обжарьте курицу с луком 6–7 минут.", "Kuře osmahněte s cibulí 6–7 minut.", "Fry the chicken with the onion for 6–7 minutes."),
    L("Добавьте паприку и рис, залейте 600 мл воды.", "Přidejte papriku a rýži, zalijte 600 ml vody.", "Add the pepper and rice, pour in 600 ml of water."),
    L("Тушите под крышкой 18 минут.", "Duste pod pokličkou 18 minut.", "Simmer covered for 18 minutes."),
    L("Дайте постоять 5 минут и подавайте.", "Nechte 5 minut odpočinout a podávejte.", "Rest for 5 minutes and serve."),
  ],
  recipe_ingredients: [
    { product_id: "chicken", quantity: 600, products: product(L("Куриное филе", "Kuřecí prsa", "Chicken breast"), "g", 23, 1.5, 0, 110) },
    { product_id: "rice", quantity: 300, products: product(L("Рис", "Rýže", "Rice"), "g", 7, 0.6, 78, 350) },
    { product_id: "paprika", quantity: 300, products: product(L("Паприка красная", "Paprika červená", "Red pepper"), "g", 1, 0.3, 6, 31) },
  ],
});
Object.assign(FIXTURES.recipes.find((r) => r.id === "syrniki"), {
  steps: [
    L("Разомните творог вилкой.", "Tvaroh rozmačkejte vidličkou.", "Mash the quark with a fork."),
    L("Добавьте муку и перемешайте.", "Přidejte mouku a promíchejte.", "Add the flour and mix."),
    L("Сформуйте сырники и обжарьте по 3 минуты с каждой стороны.", "Vytvarujte placky a smažte 3 minuty z každé strany.", "Shape the pancakes and fry 3 minutes a side."),
    L("Подавайте со сметаной.", "Podávejte se zakysanou smetanou.", "Serve with sour cream."),
  ],
  recipe_ingredients: [
    { product_id: "tvaroh", quantity: 500, products: product(L("Творог", "Tvaroh", "Quark"), "g", 18, 5, 3, 125) },
    { product_id: "flour", quantity: 80, products: product(L("Мука", "Mouka", "Flour"), "g", 10, 1, 72, 340) },
    { product_id: "sour_cream", quantity: 200, products: product(L("Сметана", "Zakysaná smetana", "Sour cream"), "g", 3, 15, 4, 160) },
  ],
});
FIXTURES.household_profile = {
  household_id: "22222222-2222-4222-8222-222222222222", adults: 2, children: [], blocked_product_ids: [],
  blocked_group_ids: ["nuts"], favorite_product_ids: [], disliked_product_ids: [], favorite_recipe_ids: [], store_ids: [],
  macro_preference: "high_protein", kid_mode: false, weekly_budget_czk: 1500, cooks_per_week: 4, meal_types: ["breakfast", "dinner"],
};
// Edge function responses served instead of the live project.
const today = new Date().toISOString().slice(0, 10);
const FUNCTION_FIXTURES = {
  plan: {
    plan: {
      id: PLAN_ID, createdOn: today, startsOn: today, minCooks: 4,
      // The home week (Task 5): breakfasts and dinners, with leftovers, an occasion and one empty dinner.
      mealTypes: ["breakfast", "dinner"],
      days: Array.from({ length: 7 }, (_, day) => {
        const date = new Date(Date.now() + day * 86_400_000).toISOString().slice(0, 10);
        return { day, date, slots: WEEK[day].map(([meal, kind, recipeId, extra]) => ({
          day, date, meal, kind, recipeId, servings: kind === "cook" ? 4 : kind === "quick" ? 2 : null,
          cookOf: kind === "leftover" ? { day: day - 1, meal: "dinner" } : null, occasion: null, ...extra,
        })) };
      }),
      shopping: {
        items: SHOPPING.map((i) => ({ productId: i.product_id, department: i.department, needed: i.needed, packs: i.packs, costCzk: i.cost_czk, checked: i.checked })),
        totalCzk: SHOPPING.reduce((s, i) => s + i.cost_czk, 0), leftovers: [], warnings: [],
      },
      overBudgetCzk: 0, warnings: [],
    },
  },
};
// The dish of the day (part 4d): chicken with rice for the household's 2 servings, with its own list
// (chicken ticked by the partner, rice, paprika).
const HOUSEHOLD = FIXTURES.household_profile.household_id;
const TODAY_ITEMS = [
  ["chicken", "meat", L("Куриное филе", "Kuřecí prsa", "Chicken breast"), "g", [{ size: 500, count: 1, priceCzk: 119 }], 119, PETR],
  ["rice", "dry", L("Рис", "Rýže", "Rice"), "g", [{ size: 1000, count: 1, priceCzk: 42 }], 42, null],
  ["paprika", "produce", L("Паприка красная", "Paprika červená", "Red pepper"), "g", [{ size: 500, count: 1, priceCzk: 45 }], 45, null],
].map(([product_id, department, name, unit, packs, cost_czk, checked_by]) => ({
  pick_household_id: HOUSEHOLD, product_id, department, needed: packs[0].size * packs[0].count, packs, cost_czk,
  checked: checked_by !== null, checked_by, products: { name, unit },
}));
FIXTURES.day_pick_items = TODAY_ITEMS;
const TODAY_PICK = {
  pickedOn: today, createdAt: new Date().toISOString(), meal: "dinner", maxMinutes: 40, occasion: null,
  recipeId: "chicken_rice", servings: 2, seen: ["chicken_rice"],
  shopping: {
    items: TODAY_ITEMS.map((i) => ({
      productId: i.product_id, department: i.department, needed: i.needed, packs: i.packs, costCzk: i.cost_czk,
      checked: i.checked, checkedBy: i.checked_by,
    })),
    totalCzk: TODAY_ITEMS.reduce((s, i) => s + i.cost_czk, 0),
  },
  warnings: [], relaxed: [],
};
// RPC results served instead of the live project.
const RPC_FIXTURES = {
  my_household_id: HOUSEHOLD,
  household_member_list: [
    { user_id: "00000000-0000-4000-8000-000000000001", display_name: "Аня", is_me: true, joined_at: "2026-11-01T00:00:00Z" },
    { user_id: "00000000-0000-4000-8000-000000000002", display_name: "Пётр", is_me: false, joined_at: "2026-11-02T00:00:00Z" },
  ],
};

const { values } = parseArgs({
  options: {
    out: { type: "string", default: join(APP, ".screens") },
    lang: { type: "string", default: "ru" },
    routes: { type: "string" },
    build: { type: "boolean", default: false },
  },
});
const outDir = resolve(values.out);
const lang = values.lang;
if (!["ru", "cs", "en"].includes(lang)) throw new Error(`app-screens: --lang must be ru, cs or en, got ${lang}`);
const routes = values.routes
  ? values.routes.split(",").map((r) => r.trim()).filter(Boolean)
  : [...TAB_ROUTES, ...Object.keys(TODAY_ROUTES), ...Object.keys(HELP_ROUTES), ...ONBOARDING_ROUTES, ...STACK_ROUTES];

if (values.build || !existsSync(join(DIST, "index.html"))) {
  console.log("app-screens: exporting web build…");
  execFileSync("npx", ["expo", "export", "--platform", "web"], { cwd: APP, stdio: "inherit" });
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".map": "application/json",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

const server = createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname);
  let file = normalize(join(DIST, path));
  if (file !== DIST && !file.startsWith(DIST + sep)) {
    res.writeHead(403).end();
    return;
  }
  if (!existsSync(file) || statSync(file).isDirectory()) {
    if (extname(path)) {
      res.writeHead(404).end();
      return;
    }
    file = join(DIST, "index.html"); // SPA fallback for client-side routes
  }
  res.writeHead(200, { "Content-Type": MIME[extname(file)] ?? "application/octet-stream" });
  res.end(readFileSync(file));
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const base = `http://127.0.0.1:${server.address().port}`;

mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch();
const errors = [];
try {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 1,
    locale: lang,
    isMobile: true,
    hasTouch: true,
  });
  // Pin the persisted app language (AsyncStorage on web is localStorage).
  await context.addInitScript((l) => {
    try {
      window.localStorage.setItem("mp.language", l);
    } catch {}
  }, lang);
  // Supabase is never reached: catalog tables get fixtures, everything else fails like being offline.
  await context.route(`https://${SUPABASE_REF}.supabase.co/**`, (r) => {
    const table = new URL(r.request().url()).pathname.match(/^\/rest\/v1\/(\w+)/)?.[1];
    if (table && FIXTURES[table]) return r.fulfill({ json: FIXTURES[table] });
    const fn = new URL(r.request().url()).pathname.match(/^\/functions\/v1\/(\w+)/)?.[1];
    if (fn === "plan" && String(r.request().postDataJSON()?.action ?? "").startsWith("today_")) {
      return r.fulfill({ json: { pick: TODAY_PICK } });
    }
    if (fn && FUNCTION_FIXTURES[fn]) return r.fulfill({ json: FUNCTION_FIXTURES[fn] });
    const rpc = new URL(r.request().url()).pathname.match(/^\/rest\/v1\/rpc\/(\w+)/)?.[1];
    if (rpc && RPC_FIXTURES[rpc]) return r.fulfill({ json: RPC_FIXTURES[rpc] });
    return r.abort();
  });
  // Realtime is never connected: the socket is mocked and left silent.
  await context.routeWebSocket(new RegExp(`${SUPABASE_REF}\\.supabase\\.co`), () => {});
  for (const route of routes) {
    const page = await context.newPage();
    page.on("pageerror", (err) => errors.push(`${page.url()}: ${err.message}`));
    const preOnboarding = isPreOnboarding(route);
    const helpShot = HELP_ROUTES[route];
    const todayShot = TODAY_ROUTES[route] ?? helpShot;
    if (helpShot?.howto) await page.emulateMedia({ reducedMotion: "reduce" });
    if (helpShot?.failMail) {
      await page.addInitScript(() => {
        window.open = () => {
          throw new Error("no mail app");
        };
      });
    }
    // No dish of the day yet: today_* answers 404 not_found (page routes win over the context's).
    if (todayShot?.noPick) {
      await page.route(`https://${SUPABASE_REF}.supabase.co/functions/v1/plan`, (r) =>
        String(r.request().postDataJSON()?.action ?? "").startsWith("today_")
          ? r.fulfill({ status: 404, json: { error: "not_found" } })
          : r.fallback());
    }
    // The remembered Меню mode (AsyncStorage on web is localStorage). Today shots start without the
    // persisted query cache (shared by the pages), so no earlier page's pick or empty answer leaks in.
    await page.addInitScript(({ mode, freshCache }) => {
      try {
        if (mode) window.localStorage.setItem("mp.menuMode", mode);
        else window.localStorage.removeItem("mp.menuMode");
        if (freshCache) {
          for (const k of Object.keys(window.localStorage)) if (k.startsWith("mp.queryCache.")) window.localStorage.removeItem(k);
        }
      } catch {}
    }, { mode: isTodayRoute(route) ? "today" : null, freshCache: isTodayRoute(route) });
    // Tab routes need a signed-in, onboarded user (the root gate sends anyone else to onboarding):
    // a fake, unexpired session that supabase-js restores without a request, plus the onboarding flag.
    await page.addInitScript(
      ({ preOnboarding, ref, howto }) => {
        try {
          // Pages share localStorage: start pre-onboarding routes signed out.
          if (preOnboarding) {
            window.localStorage.removeItem(`sb-${ref}-auth-token`);
            window.localStorage.removeItem("mp.onboardingDone.00000000-0000-4000-8000-000000000001");
            return;
          }
          const now = Math.floor(Date.now() / 1000);
          const b64 = (o) => btoa(JSON.stringify(o)).replace(/=+$/, "");
          const user = { id: "00000000-0000-4000-8000-000000000001", aud: "authenticated", role: "authenticated", is_anonymous: true, app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() };
          const access_token = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: user.id, role: "authenticated", exp: now + 86400 })}.screens`;
          window.localStorage.setItem(
            `sb-${ref}-auth-token`,
            JSON.stringify({ access_token, refresh_token: "screens", token_type: "bearer", expires_in: 86400, expires_at: now + 86400, user }),
          );
          window.localStorage.setItem(`mp.onboardingDone.${user.id}`, "1"); // per-user flag
          // The tutorial opens by itself only on the howto shots.
          for (const mode of ["week", "today"]) {
            if (howto) window.localStorage.removeItem(`mp.howtoSeen.${mode}.${user.id}`);
            else window.localStorage.setItem(`mp.howtoSeen.${mode}.${user.id}`, "1");
          }
        } catch {}
      },
      { preOnboarding, ref: SUPABASE_REF, howto: helpShot?.howto === true },
    );
    await page.goto(`${base}/${todayShot?.path ?? route}`, { waitUntil: "networkidle" });
    if (preOnboarding) {
      await page.waitForURL((u) => u.pathname === `/${route}`, { timeout: 30_000 });
      await page.waitForSelector('[data-testid^="onboarding-"], [data-testid="header-back"]', { timeout: 30_000 });
    } else if (STACK_ROUTES.includes(route)) {
      await page.waitForSelector('[data-testid="header-back"]', { timeout: 30_000 });
    } else {
      await page.waitForSelector('[role="tablist"]', { timeout: 30_000 });
    }
    await page.evaluate(() => document.fonts.ready);
    if (todayShot?.scroll) {
      await page.mouse.move(195, 400);
      await page.mouse.wheel(0, todayShot.scroll);
    }
    if (helpShot?.howto) {
      await page.waitForSelector('[data-testid="howto-overlay"]', { timeout: 30_000 });
      for (let i = 0; i < helpShot.next; i++) {
        await page.click('[data-testid="howto-next"]');
        await page.waitForTimeout(300);
      }
    }
    if (helpShot?.click) {
      await page.waitForTimeout(300);
      await page.click(`[data-testid="${helpShot.click}"]`);
      if (helpShot.scrollAfter) {
        await page.waitForTimeout(300);
        await page.mouse.move(195, 400);
        await page.mouse.wheel(0, helpShot.scrollAfter);
      }
    }
    await page.waitForTimeout(500);
    const file = join(outDir, `${route.replaceAll("/", "_")}.png`);
    await page.screenshot({ path: file });
    console.log(`app-screens: ${file}`);
    await page.close();
  }
} finally {
  await browser.close();
  server.close();
}
if (errors.length) {
  console.error(`app-screens: page errors:\n${errors.join("\n")}`);
  process.exit(1);
}
