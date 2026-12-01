import type { MealType, Occasion } from "./types";

/** Grid order of meals within a day. Slot position = day * 4 + index in this list. */
export const MEAL_ORDER = ["breakfast", "lunch", "snack", "dinner"] as const;

/** Every `Occasion`, in one list for runtime validation (core and the backend). */
export const OCCASIONS = [
  "birthday", "guests", "holiday", "kids_party", "romantic_dinner", "movie_night", "picnic", "breakfast_in_bed",
] as const satisfies readonly Occasion[];
// Compile-time check that the list covers every Occasion.
const _allOccasions: Exclude<Occasion, (typeof OCCASIONS)[number]> extends never ? true : never = true;
void _allOccasions;

export interface WeekOccasion { day: number; meal: MealType; occasion: Occasion }
export type SlotKind = "cook" | "leftover" | "quick" | "empty";
export interface LayoutSlot {
  day: number; meal: MealType; position: number; kind: SlotKind;
  /** leftover → position of its cook. */
  cookPosition?: number;
  /** cook → number of leftover slots it covers (0..2). */
  leftovers?: number;
  occasion?: Occasion;
}
export interface WeekLayout { slots: LayoutSlot[]; minCooks: number; notEnoughCooks: boolean }

const DAYS = 7;
const MAX_LEFTOVERS = 2;
const MAIN_MEALS: readonly MealType[] = ["lunch", "dinner"];

const isMain = (meal: MealType) => MAIN_MEALS.includes(meal);
const mealIndex = (meal: MealType) => (MEAL_ORDER as readonly MealType[]).indexOf(meal);

function validate(mealTypes: MealType[], cooksPerWeek: number, occasions: WeekOccasion[]): void {
  if (mealTypes.length === 0) throw new Error("mealTypes must not be empty");
  for (const m of mealTypes) if (mealIndex(m) < 0) throw new Error(`unknown meal type: ${String(m)}`);
  if (new Set(mealTypes).size !== mealTypes.length) throw new Error("duplicate meal type");
  if (!Number.isInteger(cooksPerWeek) || cooksPerWeek < 0) throw new Error("cooksPerWeek must be an integer >= 0");
  const seen = new Set<number>();
  for (const o of occasions) {
    if (!Number.isInteger(o.day) || o.day < 0 || o.day >= DAYS) throw new Error(`occasion day out of range: ${o.day}`);
    if (!(OCCASIONS as readonly Occasion[]).includes(o.occasion)) throw new Error(`unknown occasion: ${String(o.occasion)}`);
    if (!mealTypes.includes(o.meal)) throw new Error(`occasion on a meal that is not selected: ${String(o.meal)}`);
    if (o.meal === "snack") throw new Error("occasion on a snack is not allowed");
    if ((o.occasion === "breakfast_in_bed") !== (o.meal === "breakfast")) {
      throw new Error("breakfast_in_bed is only allowed on breakfast, and breakfast only allows breakfast_in_bed");
    }
    const key = o.day * MEAL_ORDER.length + mealIndex(o.meal);
    if (seen.has(key)) throw new Error(`duplicate occasion slot: day ${o.day} ${o.meal}`);
    seen.add(key);
  }
}

interface Cook { at: number; leftovers: number }

/**
 * Too few cooks for the week: the minimum cover placed forward (longest chains that keep it minimal), then
 * every fixed (occasion) cook plus the earliest others; the slots after them stay empty.
 */
function shortCooks(n: number, reach: number[], f: number[], fixed: boolean[], target: number): Cook[] {
  const cooks: Cook[] = [];
  for (let i = 0; i < n;) {
    let k = reach[i]!;
    while (k > 0 && 1 + f[i + 1 + k]! !== f[i]) k--;
    cooks.push({ at: i, leftovers: k });
    i += 1 + k;
  }
  let free = target - fixed.filter(Boolean).length;
  return cooks.filter((c) => fixed[c.at] || free-- > 0);
}

/**
 * Exactly `target` cooks (minCooks <= target <= main slots) covering every main slot, by a DP over
 * (first uncovered slot, cooks left). A cook at slot i takes a chain of 1..reach[i]+1 slots; reach stops before
 * a fixed slot, so every occasion slot starts a chain. Lexicographic objective, all minimised:
 * (a) lunch cooks, when both lunch and dinner are planned (cook on dinner, eat it for lunch the next day);
 * (b) the sum of squared chain lengths (even leftovers);
 * (c) the squared distance of each cook from evenly spaced slots across the week (spread, not bunched);
 * then the longest chain first, for determinism.
 */
function spreadCooks(meals: MealType[], reach: number[], target: number, both: boolean): Cook[] {
  const n = meals.length;
  type Cost = [number, number, number];
  const less = (a: Cost, b: Cost) => a[0] !== b[0] ? a[0] < b[0] : a[1] !== b[1] ? a[1] < b[1] : a[2] < b[2];
  // best[i][c]: cost of covering main[i..] with exactly c cooks; choice[i][c]: the first chain's length.
  const best: (Cost | null)[][] = Array.from({ length: n + 1 }, () => new Array<Cost | null>(target + 1).fill(null));
  const choice: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(target + 1).fill(0));
  best[n]![0] = [0, 0, 0];
  for (let i = n - 1; i >= 0; i--) {
    for (let c = 1; c <= target; c++) {
      const k = target - c; // index of this cook in the week
      const ideal = target > 1 ? k * (n - 1) : 0; // ideal slot × (target - 1), kept integral
      const off = i * Math.max(target - 1, 1) - ideal;
      // Longest first: a later equal cost does not replace it.
      for (let len = reach[i]! + 1; len >= 1; len--) {
        const rest = best[i + len]?.[c - 1];
        if (!rest) continue;
        const cost: Cost = [rest[0] + (both && meals[i] === "lunch" ? 1 : 0), rest[1] + len * len, rest[2] + off * off];
        const cur = best[i]![c];
        if (!cur || less(cost, cur)) {
          best[i]![c] = cost;
          choice[i]![c] = len;
        }
      }
    }
  }
  const cooks: Cook[] = [];
  for (let i = 0, c = target; c > 0; c--) {
    const len = choice[i]![c]!;
    cooks.push({ at: i, leftovers: len - 1 });
    i += len;
  }
  return cooks;
}

/**
 * Lays out a 7-day grid: lunch/dinner are main slots covered by cooks and their leftovers,
 * breakfast/snack are quick. Pure and deterministic.
 */
export function layoutWeek(mealTypes: MealType[], cooksPerWeek: number, occasions: WeekOccasion[]): WeekLayout {
  validate(mealTypes, cooksPerWeek, occasions);
  const occasionAt = new Map<number, Occasion>();
  for (const o of occasions) occasionAt.set(o.day * MEAL_ORDER.length + mealIndex(o.meal), o.occasion);

  const slots: LayoutSlot[] = [];
  for (let day = 0; day < DAYS; day++) {
    for (const meal of MEAL_ORDER) {
      if (!mealTypes.includes(meal)) continue;
      const position = day * MEAL_ORDER.length + mealIndex(meal);
      const occasion = occasionAt.get(position);
      slots.push({ day, meal, position, kind: isMain(meal) ? "empty" : "quick", ...(occasion ? { occasion } : {}) });
    }
  }

  // Main slots in chronological order; indices below refer to this list.
  const main = slots.filter(s => isMain(s.meal));
  const n = main.length;
  const fixed = main.map(s => s.occasion !== undefined);
  // Longest run of leftovers a cook at i may cover: freshness (own day or next), max 2,
  // none on day 6, and never across a fixed (occasion) cook.
  const reach = main.map((s, i) => {
    if (s.day === DAYS - 1) return 0;
    let k = 0;
    while (k < MAX_LEFTOVERS && i + k + 1 < n) {
      const next = main[i + k + 1]!;
      if (next.day > s.day + 1 || fixed[i + k + 1]) break;
      k++;
    }
    return k;
  });

  // f[i] = minimum cooks covering main[i..] when main[i] is the first uncovered slot.
  // (A purely forward greedy is not optimal: day-6 cooks have no leftovers, so a cook on
  // day 5 dinner can be worth more than extending an earlier chain.)
  const f = new Array<number>(n + 1).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let best = Infinity;
    for (let k = 0; k <= reach[i]!; k++) best = Math.min(best, 1 + f[i + 1 + k]!);
    f[i] = best;
  }
  const minCooks = f[0]!;

  const fixedCount = fixed.filter(Boolean).length;
  const target = Math.min(Math.max(cooksPerWeek, fixedCount), n);
  const cooks = target < minCooks
    ? shortCooks(n, reach, f, fixed, target)
    : spreadCooks(main.map((s) => s.meal), reach, target, mealTypes.includes("lunch") && mealTypes.includes("dinner"));

  for (const c of cooks) {
    const cook = main[c.at]!;
    cook.kind = "cook";
    cook.leftovers = c.leftovers;
    for (let j = 1; j <= c.leftovers; j++) {
      const s = main[c.at + j]!;
      s.kind = "leftover";
      s.cookPosition = cook.position;
    }
  }

  return { slots, minCooks, notEnoughCooks: main.some(s => s.kind === "empty") };
}
