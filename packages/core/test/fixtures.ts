import type {
  BaseUnit, Catalog, HouseholdProfile, Macros, PackOption, Product, ProductId, Recipe,
} from "../src/types";

const txt = (s: string) => ({ ru: s, cs: s, en: s });

export function prod(
  id: string,
  components: string[] = [],
  packs: PackOption[] = [{ size: 1000, priceCzk: 50 }],
): Product {
  return {
    id, name: txt(id), unit: "g", department: "other",
    macros: { protein: 0, fat: 0, carbs: 0, kcal: 0 }, packs, components,
  };
}

export function withProducts(base: Catalog, products: Product[]): Catalog {
  const map = new Map(base.products);
  for (const p of products) map.set(p.id, p);
  return { ...base, products: map };
}

export function withRecipe(base: Catalog, r: Recipe): Catalog {
  return { ...base, recipes: [...base.recipes.filter((x) => x.id !== r.id), r] };
}

let recipeSeq = 0;
export function recipe(ingredients: [ProductId, number][], overrides: Partial<Recipe> = {}): Recipe {
  const id = overrides.id ?? `r_test_${++recipeSeq}`;
  return {
    id, name: txt(id), steps: [txt("Prep."), txt("Cook.")], minutes: 30, servings: 2,
    ingredients: ingredients.map(([productId, quantity]) => ({ productId, quantity })),
    kidFriendly: false, occasions: [], ...overrides,
  };
}

function real(
  id: string, cs: string, unit: BaseUnit, department: string, macros: Macros,
  packs: PackOption[], components: string[] = [],
): Product {
  return { id, name: { ru: id, cs, en: id }, unit, department, macros, packs, components };
}
const m = (protein: number, fat: number, carbs: number, kcal: number): Macros => ({ protein, fat, carbs, kcal });

const productList: Product[] = [
  real("wheat", "pšenice", "g", "pantry", m(12, 2, 70, 340), [{ size: 1000, priceCzk: 30 }]),
  real("bread", "chléb", "g", "bakery", m(8, 3, 49, 260), [{ size: 500, priceCzk: 35 }], ["wheat"]),
  real("toast", "toastový chléb", "g", "bakery", m(8, 4, 47, 265), [{ size: 500, priceCzk: 30 }], ["bread"]),
  real("pasta", "těstoviny", "g", "pantry", m(13, 2, 70, 360), [{ size: 500, priceCzk: 35 }], ["wheat"]),
  real("walnut", "vlašské ořechy", "g", "nuts", m(15, 65, 14, 650), [{ size: 200, priceCzk: 70 }]),
  real("hazelnut", "lískové ořechy", "g", "nuts", m(15, 61, 17, 630), [{ size: 200, priceCzk: 60 }]),
  real("milk", "mléko", "ml", "dairy", m(3.4, 1.5, 4.8, 46), [{ size: 1000, priceCzk: 25 }, { size: 500, priceCzk: 16 }]),
  real("chicken", "kuřecí maso", "g", "meat", m(23, 2, 0, 110), [{ size: 500, priceCzk: 90 }]),
  real("rice", "rýže", "g", "pantry", m(7, 1, 78, 350), [{ size: 1000, priceCzk: 45 }]),
  real("tomato", "rajčata", "g", "produce", m(1, 0.2, 3.9, 20), [{ size: 500, priceCzk: 40 }]),
  real("egg", "vejce", "pcs", "dairy", m(13, 11, 1, 155), [{ size: 10, priceCzk: 55 }]),
  real("potato", "brambory", "g", "produce", m(2, 0.1, 17, 77), [{ size: 2000, priceCzk: 40 }]),
  real("cheese", "sýr", "g", "dairy", m(25, 27, 1, 350), [{ size: 250, priceCzk: 65 }]),
  real("onion", "cibule", "g", "produce", m(1, 0.1, 9, 40), [{ size: 1000, priceCzk: 25 }]),
  real("salmon", "losos", "g", "meat", m(20, 13, 0, 200), [{ size: 300, priceCzk: 160 }]),
];

const rec = (id: string, ings: [ProductId, number][], o: Partial<Recipe> = {}) => recipe(ings, { id, ...o });

export const chickenRice = rec("chicken_rice", [["chicken", 300], ["rice", 150]], { kidFriendly: true });

const recipes: Recipe[] = [
  rec("tomato_egg", [["tomato", 300], ["egg", 4], ["onion", 50]], { minutes: 15, kidFriendly: true }),
  rec("potato_cheese", [["potato", 600], ["cheese", 100], ["onion", 50]], { kidFriendly: true }),
  rec("rice_veg", [["rice", 200], ["tomato", 200], ["onion", 50]], { minutes: 25 }),
  chickenRice,
  rec("pasta_tomato", [["pasta", 250], ["tomato", 300], ["cheese", 50]], { kidFriendly: true }),
  rec("toast_cheese", [["toast", 200], ["cheese", 100], ["milk", 100]], { minutes: 10, kidFriendly: true, occasions: ["movie_night"] }),
  rec("bread_egg", [["bread", 200], ["egg", 4]], { minutes: 10, occasions: ["breakfast_in_bed"] }),
  rec("walnut_salad", [["walnut", 60], ["tomato", 300], ["cheese", 80]], { minutes: 15 }),
  rec("hazelnut_rice", [["hazelnut", 60], ["rice", 200], ["milk", 200]], { kidFriendly: true }),
  rec("salmon_potato", [["salmon", 300], ["potato", 500]], { minutes: 35, occasions: ["romantic_dinner", "guests"] }),
  rec("chicken_pasta", [["chicken", 300], ["pasta", 250], ["cheese", 80]], { kidFriendly: true, occasions: ["birthday", "guests"] }),
  rec("rice_milk_pudding", [["rice", 150], ["milk", 500]], { minutes: 40, kidFriendly: true, occasions: ["kids_party"] }),
];

export const catalog: Catalog = {
  products: new Map(productList.map((p) => [p.id, p])),
  recipes,
  allergyGroups: [{ id: "nuts", name: { ru: "Орехи", cs: "Ořechy", en: "Nuts" }, productIds: ["walnut", "hazelnut"] }],
};
export const products = catalog.products;

export function baseProfile(): HouseholdProfile {
  return {
    adults: 2, children: [], blockedProductIds: [], blockedGroupIds: [],
    favoriteProductIds: [], dislikedProductIds: [], favoriteRecipeIds: [],
    macroPreference: "balanced", kidMode: false, weeklyBudgetCzk: 1500, cooksPerWeek: 3,
  };
}
