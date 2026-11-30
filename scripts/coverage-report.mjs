// Prints the content coverage report and the planner simulations over the real catalog.
// Run: npm run content:coverage   (vite-node resolves the TypeScript workspace sources)
import { fileURLToPath } from "node:url";
import {
  OCCASIONS, coverageReport, glutenFreeWithOccasion, simulatePlan,
} from "../packages/content/src/coverage.ts";
import { loadContent } from "../packages/content/src/load.ts";

const c = loadContent(fileURLToPath(new URL("../content", import.meta.url)));
const r = coverageReport(c);
const pct = (n) => `${((100 * n) / r.total).toFixed(1)}%`;

console.log(`Recipes: ${r.total}  kidFriendly: ${r.kidFriendly}  quick (<=30 min): ${r.quick}`);
console.log(`highProtein: ${r.highProtein}  lowCarb: ${r.lowCarb}  lowFat: ${r.lowFat}`);
console.table(Object.fromEntries(Object.entries(r.byCuisine).map(([k, n]) => [k, { n, share: pct(n) }])));
console.table(r.byMealType);
console.table(Object.fromEntries(OCCASIONS.map((o) => [o, { all: r.byOccasion[o], glutenFree: glutenFreeWithOccasion(c, o) }])));
console.table(r.freeOf);

const family = { adults: 2, children: ["3-7", "8-12"], cooksPerWeek: 7 };
const sims = {
  "family kidMode no gluten/milk 2500": { ...family, kidMode: true, blockedGroupIds: ["gluten", "milk"], weeklyBudgetCzk: 2500 },
  "family of 4, 1500": { ...family, weeklyBudgetCzk: 1500 },
  "1 adult high_protein": { macroPreference: "high_protein", cooksPerWeek: 7 },
  "1 adult low_carb": { macroPreference: "low_carb", cooksPerWeek: 7 },
  "1 adult low_fat": { macroPreference: "low_fat", cooksPerWeek: 7 },
};
const plans = Object.fromEntries(Object.entries(sims).map(([name, p]) => [name, simulatePlan(c, p)]));
console.table(Object.fromEntries(Object.entries(plans).map(([name, plan]) => [name, {
  slots: plan.slots.length, totalCzk: plan.shopping.totalCzk, overBudgetCzk: plan.overBudgetCzk,
  warnings: plan.warnings.join(",") || "-",
}])));
for (const [name, plan] of Object.entries(plans)) {
  console.log(`${name}: ${plan.slots.map((s) => s.recipeId).join(" ")}`);
}
