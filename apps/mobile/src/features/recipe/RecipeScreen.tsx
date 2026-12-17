import { useLocalSearchParams } from "expo-router";

import { PrimaryButton } from "../../components/PrimaryButton";
import { useOnline } from "../../data/offlineQueue";
import { MEAL_TYPES, type MealType } from "../../data/types";
import { useTranslation } from "../../i18n";
import { type FlatSlot, useWeek } from "../menu/useWeek";
import { FavoriteButton } from "./FavoriteButton";
import { pricePerServing } from "./format";
import { RecipeFooter, recipeFooterButton, RecipeView, type RecipeViewContent } from "./RecipeView";
import { ReplaceButton, useReplace } from "./ReplaceButton";
import { useFavorite } from "./useFavorite";

/** The recipe of one slot of the week (`D-Recipe`), at `/recipe/[day]/[meal]`. */
export function RecipeScreen() {
  const { t } = useTranslation();
  const online = useOnline();
  const params = useLocalSearchParams<{ day?: string; meal?: string }>();
  const day = Number(params.day);
  const meal = (MEAL_TYPES as readonly string[]).includes(params.meal ?? "") ? (params.meal as MealType) : null;

  const week = useWeek();
  const slot = week.slots.find((s) => s.day === day && s.meal === meal) ?? null;
  const recipe = slot?.recipe ?? null;
  const favorite = useFavorite(slot?.recipeId ?? null);
  const replace = useReplace({ plan: week.plan, slot, online });

  const servings = slot ? servingsOf(slot, week.slots) ?? recipe?.servings ?? null : null;
  const price = recipe && week.plan ? pricePerServing(recipe.ingredients, recipe.servings, week.plan.shopping.items) : null;

  let content: RecipeViewContent;
  if (week.isLoading) content = { kind: "loading" };
  else if (!slot) content = { kind: "missing", text: t(week.error && !week.plan ? "recipe.loadError" : "recipe.notFound") };
  else if (!slot.recipeId) content = { kind: "empty" };
  else {
    content = {
      kind: "dish",
      recipeId: slot.recipeId,
      recipe,
      name: recipe?.name ?? t(
        week.recipesStatus === "loading" ? "common.loading" : week.recipesStatus === "error" ? "recipe.loadError" : "menu.recipeMissing",
      ),
      servings,
      pricePerServing: price,
    };
  }

  return (
    <RecipeView
      content={content}
      headerRight={slot?.recipeId ? <FavoriteButton favorite={favorite.on} onToggle={favorite.toggle} disabled={!favorite.ready} /> : undefined}
      footer={slot?.recipeId ? (cook) => (
        <RecipeFooter message={replace.message ?? favorite.error}>
          <ReplaceButton replace={replace} style={recipeFooterButton} />
          <PrimaryButton testID="recipe-cook" label={t("recipe.cook")} onPress={cook} disabled={!recipe} style={recipeFooterButton} />
        </RecipeFooter>
      ) : undefined}
    >
      {replace.dialog}
    </RecipeView>
  );
}

/** Servings the slot is cooked for: its own, a leftover's cook's, else unknown (legacy plans). */
function servingsOf(slot: FlatSlot, slots: readonly FlatSlot[]): number | null {
  if (slot.servings) return slot.servings;
  const cookOf = slot.cookOf;
  if (cookOf) return slots.find((s) => s.day === cookOf.day && s.meal === cookOf.meal)?.servings ?? null;
  return null;
}
