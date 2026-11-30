import type { PantryItem, Product, ProductId, RecipeIngredient } from "./types";

export interface ChosenPack { size: number; count: number; priceCzk: number }
export interface ShoppingItem {
  productId: ProductId; department: string; needed: number;
  packs: ChosenPack[]; costCzk: number; checked: boolean;
}
export interface ShoppingResult {
  items: ShoppingItem[]; totalCzk: number; leftovers: PantryItem[]; warnings: "missing_price"[];
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const round2 = (n: number) => Math.round(n * 100) / 100;

function sumByProduct(entries: { productId: ProductId; quantity: number }[], products: Map<ProductId, Product>) {
  const sums = new Map<ProductId, number>();
  for (const { productId, quantity } of entries) {
    if (!products.has(productId)) throw new Error(`Unknown product: ${productId}`);
    if (!Number.isFinite(quantity) || quantity < 0) {
      throw new Error(`Invalid quantity for ${productId}: ${quantity}`);
    }
    sums.set(productId, (sums.get(productId) ?? 0) + quantity);
  }
  return sums;
}

/**
 * Cheapest multiset of packs whose total size >= target (integer units).
 * Tie: smaller surplus, then fewer packs. Costs are handled in integer cents.
 */
const MAX_DP_UNITS = 1_000_000;
const EPS = 1e-9;
const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

function choosePacks(rawTarget: number, packs: Product["packs"]): ChosenPack[] {
  for (const p of packs) {
    if (!Number.isInteger(p.size) || p.size <= 0 || !Number.isFinite(p.priceCzk) || p.priceCzk < 0) {
      throw new Error(`Invalid pack option: ${JSON.stringify(p)}`);
    }
  }
  const g = packs.reduce((acc, p) => gcd(acc, p.size), 0);
  const sizes = packs.map((p) => p.size / g);
  const target = Math.ceil(rawTarget / g - EPS);
  const maxSize = Math.max(...sizes);
  const limit = target + maxSize - 1;
  if (limit > MAX_DP_UNITS) {
    throw new Error(`Quantity too large to plan packs (${rawTarget} with pack sizes ${packs.map((p) => p.size).join("/")})`);
  }
  const cents = packs.map((p) => Math.round(p.priceCzk * 100));
  const cost: number[] = new Array(limit + 1).fill(Infinity);
  const count: number[] = new Array(limit + 1).fill(Infinity);
  const via: number[] = new Array(limit + 1).fill(-1);
  cost[0] = 0; count[0] = 0;
  for (let j = 1; j <= limit; j++) {
    packs.forEach((p, i) => {
      const prev = j - (sizes[i] as number);
      if (prev < 0 || cost[prev] === Infinity) return;
      const c = (cost[prev] as number) + (cents[i] as number);
      const n = (count[prev] as number) + 1;
      if (c < (cost[j] as number) || (c === cost[j] && n < (count[j] as number))) {
        cost[j] = c; count[j] = n; via[j] = i;
      }
    });
  }
  let best = -1;
  for (let j = target; j <= limit; j++) {
    if (cost[j] === Infinity) continue;
    // Ascending j with strict <: equal cost keeps the smaller surplus.
    if (best < 0 || (cost[j] as number) < (cost[best] as number)) best = j;
  }
  const counts = new Map<number, number>();
  for (let j = best; j > 0; j -= sizes[via[j] as number] as number) {
    const i = via[j] as number;
    counts.set(i, (counts.get(i) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([i, n]) => ({ size: (packs[i] as { size: number }).size, count: n, priceCzk: (packs[i] as { priceCzk: number }).priceCzk }))
    .sort((a, b) => b.size - a.size);
}

function buyPacks(needed: number, product: Product): { packs: ChosenPack[]; costCzk: number } {
  const packs = choosePacks(needed, product.packs);
  return { packs, costCzk: round2(packs.reduce((s, p) => s + p.priceCzk * p.count, 0)) };
}

/**
 * The CZK cost `buildShoppingList` assigns to one product whose recipes need `total`
 * with `pantryQty` in stock: 0 when the pantry covers it or the product has no price.
 */
export function costForProduct(product: Product, total: number, pantryQty: number): number {
  const needed = total - pantryQty;
  if (needed <= EPS || product.packs.length === 0) return 0;
  return buyPacks(needed, product).costCzk;
}

export function buildShoppingList(
  ingredients: RecipeIngredient[], pantry: PantryItem[], products: Map<ProductId, Product>,
): ShoppingResult {
  const need = sumByProduct(ingredients, products);
  const have = sumByProduct(pantry, products);
  const items: ShoppingItem[] = [];
  const leftover = new Map<ProductId, number>();
  let missing = false;

  for (const [id, pantryQty] of have) leftover.set(id, pantryQty);
  for (const [id, total] of need) {
    const product = products.get(id) as Product;
    const pantryQty = have.get(id) ?? 0;
    const needed = total - pantryQty;
    if (needed <= EPS) {
      leftover.set(id, Math.max(0, pantryQty - total));
      continue;
    }
    leftover.set(id, 0);
    const base = { productId: id, department: product.department, needed: round1(needed), checked: false };
    if (product.packs.length === 0) {
      missing = true;
      items.push({ ...base, packs: [], costCzk: 0 });
      continue;
    }
    const { packs, costCzk } = buyPacks(needed, product);
    const bought = packs.reduce((s, p) => s + p.size * p.count, 0);
    leftover.set(id, bought - needed);
    items.push({ ...base, packs, costCzk });
  }

  items.sort((a, b) => cmp(a.department, b.department) || cmp(a.productId, b.productId));
  const leftovers = [...leftover.entries()]
    .map(([productId, q]) => ({ productId, quantity: round1(q) }))
    .filter((l) => l.quantity > 0)
    .sort((a, b) => cmp(a.productId, b.productId));
  return {
    items,
    totalCzk: round2(items.reduce((s, i) => s + i.costCzk, 0)),
    leftovers,
    warnings: missing ? ["missing_price"] : [],
  };
}
