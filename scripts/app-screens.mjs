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
const routes = values.routes ? values.routes.split(",").map((r) => r.trim()).filter(Boolean) : TAB_ROUTES;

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
  const page = await context.newPage();
  page.on("pageerror", (err) => errors.push(`${page.url()}: ${err.message}`));
  for (const route of routes) {
    await page.goto(`${base}/${route}`, { waitUntil: "networkidle" });
    await page.waitForSelector('[role="tablist"]', { timeout: 30_000 });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(300);
    const file = join(outDir, `${route.replaceAll("/", "_")}.png`);
    await page.screenshot({ path: file });
    console.log(`app-screens: ${file}`);
  }
} finally {
  await browser.close();
  server.close();
}
if (errors.length) {
  console.error(`app-screens: page errors:\n${errors.join("\n")}`);
  process.exit(1);
}
