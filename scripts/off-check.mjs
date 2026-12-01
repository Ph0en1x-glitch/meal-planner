// Cross-check product nutrition against Open Food Facts (search-a-licious API).
// Usage: npm run off:check   (resumable; cache: content/off-cache.json)
// ODbL: the cache stores only numbers and OFF codes, never OFF text.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const productsDir = path.join(root, 'content/products');
const cachePath = path.join(root, 'content/off-cache.json');
const reportPath = path.join(root, 'content/off-report.md');
const UA = 'meal-planner-catalog-check/1.0';
const MIN_INTERVAL_MS = 2100; // <= 30 requests / minute
const MAX_RETRIES = 3;
const KEYS = [
  ['protein', 'proteins_100g'],
  ['fat', 'fat_100g'],
  ['carbs', 'carbohydrates_100g'],
  ['kcal', 'energy-kcal_100g'],
];

const products = fs
  .readdirSync(productsDir)
  .filter((f) => f.endsWith('.json'))
  .sort()
  .flatMap((f) => JSON.parse(fs.readFileSync(path.join(productsDir, f), 'utf8')));
const cache = fs.existsSync(cachePath) ? JSON.parse(fs.readFileSync(cachePath, 'utf8')) : {};
const saveCache = () => {
  const sorted = Object.fromEntries(Object.entries(cache).sort(([a], [b]) => a.localeCompare(b)));
  fs.writeFileSync(cachePath, JSON.stringify(sorted, null, 1) + '\n');
};
const isComposite = (p) => Array.isArray(p.components) && p.components.length > 0;
const isError = (e) => e && e.error === true;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const round1 = (x) => Math.round(x * 10) / 10;

let last = 0;
async function search(term) {
  const url = new URL('https://search.openfoodfacts.org/search');
  url.searchParams.set('q', term);
  url.searchParams.set('page_size', '20'); // many hits lack nutriments; summarize() keeps the first 5 usable ones
  url.searchParams.set('fields', 'code,nutriments,countries_tags');
  let backoff = 5000;
  for (let attempt = 0; ; attempt++) {
    const wait = last + MIN_INTERVAL_MS - Date.now();
    if (wait > 0) await sleep(wait);
    last = Date.now();
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(30000) });
      if (res.status === 429 || res.status >= 500) throw new Error('HTTP ' + res.status);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const body = await res.json();
      return body.hits ?? [];
    } catch (e) {
      if (attempt >= MAX_RETRIES) throw e;
      console.error(`backoff ${backoff / 1000}s: ${e.message}`);
      await sleep(backoff);
      backoff *= 2;
    }
  }
}

function summarize(hits) {
  const usable = hits.filter((m) => typeof m.nutriments?.['energy-kcal_100g'] === 'number');
  if (!usable.length) return null;
  const cz = usable.filter((m) => (m.countries_tags ?? []).includes('en:czech-republic'));
  const ok = (cz.length ? cz : usable).slice(0, 5);
  const per100 = {};
  for (const [k, offKey] of KEYS) {
    const vals = ok.map((m) => Number(m.nutriments[offKey])).filter(Number.isFinite);
    per100[k] = vals.length ? round1(median(vals)) : 0;
  }
  return { codes: ok.map((m) => String(m.code)), per100 };
}

for (const p of products) {
  if (isComposite(p) || (p.id in cache && !isError(cache[p.id]))) continue;
  try {
    let s = summarize(await search(p.name.cs));
    if (!s) s = summarize(await search(p.name.en));
    cache[p.id] = s;
  } catch (e) {
    cache[p.id] = { error: true };
    console.error(`${p.id}: error ${e.message}`);
  }
  saveCache();
  const e = cache[p.id];
  console.log(`${p.id}: ${isError(e) ? 'error' : e ? e.codes.length + ' matches' : 'unmatched'} (${Object.keys(cache).length} cached)`);
}

// Report (resolutions typed into the last column of an existing report are preserved by id)
const resolutions = {};
if (fs.existsSync(reportPath)) {
  for (const line of fs.readFileSync(reportPath, 'utf8').split('\n')) {
    const cells = line.split('|').map((x) => x.trim());
    if (cells.length >= 8 && cells[1] && cells[6]) resolutions[cells[1]] = cells[6];
  }
}
const rows = [];
const c = { checked: 0, matched: 0, unmatched: 0, skipped: 0, errors: 0 };
const skipped = [];
for (const p of products) {
  if (isComposite(p)) {
    c.skipped++;
    skipped.push(p.id);
    continue;
  }
  c.checked++;
  const o = cache[p.id];
  if (isError(o)) {
    c.errors++;
    rows.push({ p, o: 'error', score: 1e9 });
    continue;
  }
  if (!o) {
    c.unmatched++;
    rows.push({ p, o: null, score: 1e9 });
    continue;
  }
  c.matched++;
  const d = (k) => Math.abs(p.per100[k] - o.per100[k]);
  const kcalPct = p.per100.kcal ? (d('kcal') / p.per100.kcal) * 100 : o.per100.kcal ? 100 : 0;
  const flag = kcalPct > 25 || d('protein') > 5 || d('fat') > 5 || d('carbs') > 5;
  if (flag) rows.push({ p, o, score: kcalPct });
}
rows.sort((a, b) => b.score - a.score || a.p.id.localeCompare(b.p.id));
const f = (v) => `${v.protein}/${v.fat}/${v.carbs}/${v.kcal}`;
let md = `# Open Food Facts cross-check\n\nChecked ${c.checked}, matched ${c.matched}, unmatched ${c.unmatched}, errors ${c.errors}, skipped (composite) ${c.skipped}. Flagged ${rows.length}.\n\n`;
md +=
  'Flag rule: kcal diff > 25%, or protein/fat/carbs diff > 5 g/100 g, or unmatched. Values are protein/fat/carbs/kcal per 100 g or ml. OFF value is the median of matches (Data from Open Food Facts (ODbL); numbers and codes only).\n\n';
md += '| id | ours P/F/C/kcal | OFF median P/F/C/kcal | matches | OFF codes | resolution |\n|---|---|---|---|---|---|\n';
for (const { p, o } of rows) {
  md +=
    o && o !== 'error'
      ? `| ${p.id} | ${f(p.per100)} | ${f(o.per100)} | ${o.codes.length} | ${o.codes.join(', ')} | ${resolutions[p.id] ?? ''} |\n`
      : `| ${p.id} | ${f(p.per100)} | ${o === 'error' ? 'error' : 'unmatched'} | 0 | | ${resolutions[p.id] ?? ''} |\n`;
}
md += `\n## Skipped (composites)\n\n${skipped.join(', ') || 'none'}\n`;
fs.writeFileSync(reportPath, md);
console.log(JSON.stringify({ ...c, flagged: rows.length }));
