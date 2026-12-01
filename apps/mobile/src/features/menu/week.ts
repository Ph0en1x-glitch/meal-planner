import type { Recipe } from "../../data/api/catalog";
import { MEAL_TYPES, type MealType, type PlanDto, type WeekSlotDto } from "../../data/types";

/** A slot of the week in grid order, with its position and recipe (null for empty or not-yet-loaded). */
export type FlatSlot = WeekSlotDto & { index: number; recipe: Recipe | null };
export type SlotRef = { day: number; meal: MealType };

const mealOrder = (m: MealType) => MEAL_TYPES.indexOf(m);

/** The week's slots flattened day by day, meals in grid order (breakfast → lunch → snack → dinner). */
export function flattenSlots(plan: PlanDto | null | undefined, recipes: ReadonlyMap<string, Recipe>): FlatSlot[] {
  if (!plan) return [];
  const days = [...plan.days].sort((a, b) => a.day - b.day);
  const out: FlatSlot[] = [];
  for (const d of days) {
    const slots = [...d.slots].sort((a, b) => mealOrder(a.meal) - mealOrder(b.meal));
    for (const s of slots) {
      out.push({ ...s, index: out.length, recipe: s.recipeId ? (recipes.get(s.recipeId) ?? null) : null });
    }
  }
  return out;
}

/** The neighbour of `index` in direction `dir`, clamped to the ends (-1 for no slots). */
export function stepIndex(slots: readonly unknown[], index: number, dir: 1 | -1): number {
  if (slots.length === 0) return -1;
  return Math.min(slots.length - 1, Math.max(0, index + dir));
}

export function slotIndex(slots: readonly FlatSlot[], ref: SlotRef): number {
  return slots.findIndex((s) => s.day === ref.day && s.meal === ref.meal);
}

export function firstSlotOfDay(slots: readonly FlatSlot[], day: number): SlotRef | null {
  const s = slots.find((x) => x.day === day);
  return s ? { day: s.day, meal: s.meal } : null;
}

/** Local calendar date `YYYY-MM-DD`. */
export function isoDate(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** The plan day whose date is today (local calendar), or null when the plan does not cover today. */
export function todayDay(plan: PlanDto | null | undefined, now = new Date()): number | null {
  const today = isoDate(now);
  return plan?.days.find((d) => d.date === today)?.day ?? null;
}

/** Monday-first weekday (0 = Monday … 6 = Sunday) of a `YYYY-MM-DD` date. */
export function weekdayIndex(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return (new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1)).getUTCDay() + 6) % 7;
}

/** The meal that is "next" at this hour of the day. */
function mealAt(now: Date): MealType {
  const h = now.getHours();
  if (h < 11) return "breakfast";
  if (h < 15) return "lunch";
  if (h < 17) return "snack";
  return "dinner";
}

/**
 * Today's upcoming meal (the first of today's slots at or after the meal of this hour, else today's
 * last slot); the week's first slot when the plan does not cover today.
 */
export function defaultSelection(plan: PlanDto | null | undefined, slots: readonly FlatSlot[], now = new Date()): SlotRef | null {
  if (slots.length === 0) return null;
  const day = todayDay(plan, now);
  const today = day === null ? [] : slots.filter((s) => s.day === day);
  if (today.length === 0) return { day: slots[0]!.day, meal: slots[0]!.meal };
  const at = mealOrder(mealAt(now));
  const s = today.find((x) => mealOrder(x.meal) >= at) ?? today[today.length - 1]!;
  return { day: s.day, meal: s.meal };
}
