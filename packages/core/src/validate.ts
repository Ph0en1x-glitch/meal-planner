import type { Catalog, LocalizedText, Product } from "./types";

export interface CatalogIssue { level: "error" | "warning"; code: string; id: string; message: string }

const LOCALES = ["ru", "cs", "en"] as const;
const OCCASIONS = new Set([
  "birthday", "guests", "holiday", "kids_party", "romantic_dinner", "movie_night", "picnic", "breakfast_in_bed",
]);
const MACRO_KEYS = ["protein", "fat", "carbs", "kcal"] as const;

const isNum = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);
const cmp = (a: string | number, b: string | number) => (a < b ? -1 : a > b ? 1 : 0);

/** Structural and nutritional sanity checks for a catalog. Pure; issues sorted errors first, then code, id. */
export function validateCatalog(catalog: Catalog): CatalogIssue[] {
  const issues: CatalogIssue[] = [];
  const err = (code: string, id: string, message: string) => issues.push({ level: "error", code, id, message });
  const warn = (code: string, id: string, message: string) => issues.push({ level: "warning", code, id, message });

  const checkLocale = (id: string, field: string, text: LocalizedText | undefined) => {
    for (const l of LOCALES) {
      const v = text?.[l];
      if (typeof v !== "string" || v.trim() === "") err("bad_locale", id, `${field}.${l} is empty or missing`);
    }
  };
  const positive = (id: string, field: string, n: number) => {
    if (!isNum(n) || n <= 0) err("bad_number", id, `${field} must be a number > 0 (got ${n})`);
  };

  // Duplicate ids within each kind.
  const seenProducts = new Set<string>();
  for (const [key, p] of catalog.products) {
    if (key !== p.id) err("duplicate_id", p.id, `product map key ${key} differs from id ${p.id}`);
    if (seenProducts.has(p.id)) err("duplicate_id", p.id, `duplicate product id ${p.id}`);
    seenProducts.add(p.id);
  }
  const seenRecipes = new Set<string>();
  for (const r of catalog.recipes) {
    if (seenRecipes.has(r.id)) err("duplicate_id", r.id, `duplicate recipe id ${r.id}`);
    seenRecipes.add(r.id);
  }
  const seenGroups = new Set<string>();
  for (const g of catalog.allergyGroups) {
    if (seenGroups.has(g.id)) err("duplicate_id", g.id, `duplicate allergy group id ${g.id}`);
    seenGroups.add(g.id);
  }

  for (const p of catalog.products.values()) {
    checkLocale(p.id, "name", p.name);
    if (!Array.isArray(p.packs) || p.packs.length === 0) err("no_packs", p.id, "product has no packs");
    else p.packs.forEach((pk, i) => {
      positive(p.id, `packs[${i}].size`, pk.size);
      positive(p.id, `packs[${i}].priceCzk`, pk.priceCzk);
    });
    let macrosOk = true;
    for (const k of MACRO_KEYS) {
      const v = p.macros?.[k];
      if (!isNum(v) || v < 0) { macrosOk = false; err("bad_number", p.id, `macros.${k} must be a finite number >= 0 (got ${v})`); }
    }
    if (macrosOk) {
      const { protein, carbs, fat, kcal } = p.macros;
      const calc = 4 * protein + 4 * carbs + 9 * fat;
      if (Math.abs(kcal - calc) > Math.max(20, 0.15 * kcal)) {
        err("macro_mismatch", p.id, `kcal ${kcal} disagrees with macros (4p+4c+9f = ${calc.toFixed(0)})`);
      }
    }
    for (const c of p.components ?? []) {
      if (!catalog.products.has(c)) err("unknown_product", p.id, `component ${c} is not in the catalog`);
    }
  }

  detectCycles(catalog.products, (id, path) => err("component_cycle", id, `component cycle: ${path.join(" -> ")}`));

  for (const g of catalog.allergyGroups) {
    checkLocale(g.id, "name", g.name);
    for (const pid of g.productIds) {
      if (!catalog.products.has(pid)) err("unknown_product", g.id, `group member ${pid} is not in the catalog`);
    }
  }

  for (const r of catalog.recipes) {
    checkLocale(r.id, "name", r.name);
    if (!Array.isArray(r.steps) || r.steps.length < 2) err("bad_steps", r.id, `needs at least 2 steps (got ${r.steps?.length ?? 0})`);
    else r.steps.forEach((s, i) => checkLocale(r.id, `steps[${i}]`, s));
    positive(r.id, "minutes", r.minutes);
    positive(r.id, "servings", r.servings);
    for (const o of r.occasions ?? []) {
      if (!OCCASIONS.has(o)) err("bad_occasion", r.id, `unknown occasion ${o}`);
    }

    let computable = isNum(r.servings) && r.servings > 0;
    const total = { kcal: 0 };
    for (const ing of r.ingredients) {
      const prod: Product | undefined = catalog.products.get(ing.productId);
      if (!prod) { err("unknown_product", r.id, `ingredient ${ing.productId} is not in the catalog`); computable = false; continue; }
      if (!isNum(ing.quantity) || ing.quantity <= 0) {
        err("bad_number", r.id, `ingredient ${ing.productId} quantity must be > 0 (got ${ing.quantity})`);
        computable = false; continue;
      }
      if (!isNum(prod.macros?.kcal)) { computable = false; continue; }
      total.kcal += (ing.quantity * prod.macros.kcal) / 100;
      if (prod.unit === "g" && isNum(r.servings) && r.servings > 0 && ing.quantity / r.servings > 600) {
        warn("heavy_ingredient", r.id, `${ing.productId} is ${Math.round(ing.quantity / r.servings)} g per serving (over 600 g)`);
      }
    }
    if (computable) {
      const perServing = total.kcal / r.servings;
      if (perServing < 120 || perServing > 1500) {
        warn("serving_kcal", r.id, `${Math.round(perServing)} kcal per serving is outside 120-1500`);
      }
    }
  }

  const level = (i: CatalogIssue) => (i.level === "error" ? 0 : 1);
  return issues.sort((a, b) => level(a) - level(b) || cmp(a.code, b.code) || cmp(a.id, b.id));
}

/** DFS over product components; reports each cycle once, on its lexicographically smallest id. */
function detectCycles(products: Map<string, Product>, report: (id: string, path: string[]) => void): void {
  const state = new Map<string, 1 | 2>(); // 1 = on stack, 2 = done
  const stack: string[] = [];
  const reported = new Set<string>();
  const visit = (id: string) => {
    state.set(id, 1);
    stack.push(id);
    for (const next of products.get(id)?.components ?? []) {
      if (!products.has(next)) continue;
      const s = state.get(next);
      if (s === 1) {
        const cycle = stack.slice(stack.indexOf(next));
        const min = cycle.reduce((a, b) => (b < a ? b : a));
        const i = cycle.indexOf(min);
        const rotated = [...cycle.slice(i), ...cycle.slice(0, i)];
        const key = rotated.join(">");
        if (!reported.has(key)) { reported.add(key); report(min, [...rotated, min]); }
      } else if (s === undefined) visit(next);
    }
    stack.pop();
    state.set(id, 2);
  };
  for (const id of [...products.keys()].sort()) if (!state.has(id)) visit(id);
}
