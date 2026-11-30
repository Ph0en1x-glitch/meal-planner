import type { Catalog, HouseholdProfile, ProductId, Recipe } from "./types";

/** Explicit ids + allergy-group members + every product (transitively) containing a blocked one. */
export function resolveBlocked(profile: HouseholdProfile, catalog: Catalog): Set<ProductId> {
  const blocked = new Set<ProductId>(profile.blockedProductIds);
  for (const g of catalog.allergyGroups) {
    if (profile.blockedGroupIds.includes(g.id)) g.productIds.forEach((id) => blocked.add(id));
  }
  let changed = true;
  while (changed) {
    changed = false;
    for (const p of catalog.products.values()) {
      if (!blocked.has(p.id) && p.components.some((c) => blocked.has(c))) {
        blocked.add(p.id);
        changed = true;
      }
    }
  }
  return blocked;
}

export function isRecipeSafe(recipe: Recipe, blocked: Set<ProductId>): boolean {
  return recipe.ingredients.every((i) => !blocked.has(i.productId));
}
