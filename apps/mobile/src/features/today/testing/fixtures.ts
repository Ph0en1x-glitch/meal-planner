import type { Recipe } from "../../../data/api/catalog";
import type { ShoppingItem } from "../../../data/api/shopping";
import type { DayPickDto } from "../../../data/api/today";
import { pragueToday } from "../../menu/prague";

export function makePick(extra: Partial<DayPickDto> = {}): DayPickDto {
  return {
    pickedOn: pragueToday(), createdAt: "2026-12-17T16:00:00Z", meal: "dinner", maxMinutes: null, occasion: null,
    recipeId: "r-rice", servings: 3, seen: ["r-rice"],
    shopping: {
      items: [
        { productId: "rice", department: "dry", needed: 300, packs: [{ size: 1000, count: 1, priceCzk: 42 }], costCzk: 42, checked: false, checkedBy: null },
        { productId: "chicken", department: "meat", needed: 600, packs: [{ size: 500, count: 2, priceCzk: 119 }], costCzk: 238, checked: false, checkedBy: null },
      ],
      totalCzk: 280,
    },
    warnings: [], relaxed: [],
    ...extra,
  };
}

export function todayRecipe(id: string, name: string, extra: Partial<Recipe> = {}): Recipe {
  return {
    id, name, steps: ["Cook the rice.", "Fry the chicken."], minutes: 35, servings: 4, kidFriendly: false, photoPath: null,
    retired: false, ingredients: [
      { productId: "rice", quantity: 300, unit: "g", name: "Rice" },
      { productId: "chicken", quantity: 600, unit: "g", name: "Chicken breast" },
    ],
    macros: { protein: 31, fat: 6, carbs: 58, kcal: 410 },
    ...extra,
  };
}

export const TODAY_RECIPES = [
  todayRecipe("r-rice", "Chicken with rice"),
  todayRecipe("r-soup", "Lentil soup", { minutes: 40 }),
  todayRecipe("r-oats", "Oatmeal with apple", { minutes: 10 }),
];

export function item(productId: string, name: string, extra: Partial<ShoppingItem> = {}): ShoppingItem {
  return {
    id: 0, plan_id: "h1", product_id: productId, department: "dry", needed: 300,
    packs: [{ size: 1000, count: 1, priceCzk: 42 }], cost_czk: 42, checked: false, checked_by: null,
    product: { name: { ru: name, cs: name, en: name }, unit: "g" },
    ...extra,
  };
}
