import type { Recipe } from "../../../data/api/catalog";
import type { MealType, PlanDto, PlanWarning, SlotKind, WeekSlotDto } from "../../../data/types";

/** Local calendar date `YYYY-MM-DD`, `offset` days from today. */
export function localDate(offset = 0): string {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() + offset);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function recipe(id: string, name: string, extra: Partial<Recipe> = {}): Recipe {
  return {
    id, name, steps: [], minutes: 30, servings: 4, kidFriendly: false, photoPath: null, retired: false, ingredients: [],
    ...extra,
  };
}

type SlotSpec = { meal: MealType; kind: SlotKind; recipeId?: string | null } & Partial<WeekSlotDto>;

/**
 * A 7-day plan whose day `todayDay` is today. `days[d]` lists that day's slots (grid order is applied
 * by the code under test); missing days get one empty dinner.
 */
export function makePlan({
  days = {}, todayDay = 2, mealTypes = ["dinner"], warnings = [], minCooks = 4, overBudgetCzk = 0, totalCzk = 1092,
}: {
  days?: Record<number, SlotSpec[]>; todayDay?: number; mealTypes?: MealType[]; warnings?: PlanWarning[];
  minCooks?: number; overBudgetCzk?: number; totalCzk?: number;
} = {}): PlanDto {
  const startsOn = localDate(-todayDay);
  return {
    id: "plan-1",
    createdOn: localDate(-todayDay - 1),
    startsOn,
    mealTypes,
    minCooks,
    days: Array.from({ length: 7 }, (_, day) => {
      const date = localDate(day - todayDay);
      const specs = days[day] ?? [{ meal: "dinner", kind: "empty" }];
      return {
        day,
        date,
        slots: specs.map((s) => ({
          day, date, servings: s.kind === "cook" || s.kind === "quick" ? 2 : null, cookOf: null, occasion: null,
          ...s, recipeId: s.recipeId ?? null,
        })),
      };
    }),
    shopping: { items: [], totalCzk, leftovers: [], warnings: [] },
    overBudgetCzk,
    warnings,
  };
}

export const RECIPES = [
  recipe("r-goulash", "Goulash with potatoes", { minutes: 50 }),
  recipe("r-oats", "Oatmeal with apple", { minutes: 10 }),
  recipe("r-soup", "Lentil soup", { minutes: 40 }),
  recipe("r-pasta", "Pasta primavera", { minutes: 25 }),
  recipe("r-salad", "Greek salad", { minutes: 15 }),
];

/** A full dinner-only week: cooks on even days, the next day eats leftovers. */
export function dinnerWeek(extra: Parameters<typeof makePlan>[0] = {}): PlanDto {
  return makePlan({
    days: {
      0: [{ meal: "dinner", kind: "cook", recipeId: "r-goulash" }],
      1: [{ meal: "dinner", kind: "leftover", recipeId: "r-goulash", cookOf: { day: 0, meal: "dinner" } }],
      2: [{ meal: "dinner", kind: "cook", recipeId: "r-soup" }],
      3: [{ meal: "dinner", kind: "leftover", recipeId: "r-soup", cookOf: { day: 2, meal: "dinner" } }],
      4: [{ meal: "dinner", kind: "cook", recipeId: "r-pasta" }],
      5: [{ meal: "dinner", kind: "empty" }],
      6: [{ meal: "dinner", kind: "cook", recipeId: "r-salad" }],
    },
    ...extra,
  });
}
