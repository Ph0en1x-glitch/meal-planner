import { PrimaryButton } from "../../components/PrimaryButton";
import { useTranslation } from "../../i18n";
import { FavoriteButton } from "../recipe/FavoriteButton";
import { pricePerServing } from "../recipe/format";
import { RecipeFooter, recipeFooterButton, RecipeView, type RecipeViewContent } from "../recipe/RecipeView";
import { useFavorite } from "../recipe/useFavorite";
import { TodaySnackbar } from "./TodaySnackbar";
import { useTodayPick } from "./useTodayPick";

/**
 * The recipe of the dish of the day (`D-Recipe` with source "today"), at `/recipe/today`: the shared
 * RecipeView for the pick's servings, priced from the today list. There is no week «Другой вариант»:
 * «Другое блюдо» rerolls the dish of the day (with «Вернуть»).
 */
export function TodayRecipeScreen() {
  const { t } = useTranslation();
  const today = useTodayPick();
  const pick = today.pick;
  const recipe = today.recipe;
  const favorite = useFavorite(pick?.recipeId ?? null);

  let content: RecipeViewContent;
  if (today.query.isPending) content = { kind: "loading" };
  else if (!pick) content = { kind: "missing", text: t(today.query.isError ? "recipe.loadError" : "recipe.notFound") };
  else {
    content = {
      kind: "dish",
      recipeId: pick.recipeId,
      recipe,
      name: recipe?.name ?? t(
        today.recipesStatus === "loading" ? "common.loading" : today.recipesStatus === "error" ? "recipe.loadError" : "menu.recipeMissing",
      ),
      servings: pick.servings,
      pricePerServing: recipe ? pricePerServing(recipe.ingredients, recipe.servings, pick.shopping.items) : null,
    };
  }

  return (
    <RecipeView
      content={content}
      headerRight={pick ? <FavoriteButton favorite={favorite.on} onToggle={favorite.toggle} disabled={!favorite.ready} /> : undefined}
      footer={pick ? (cook) => (
        <RecipeFooter
          message={today.message ?? favorite.error}
          messageTestID="today-message"
          top={<TodaySnackbar />}
        >
          <PrimaryButton
            testID="today-recipe-reroll"
            variant="secondary"
            label={t("today.reroll")}
            onPress={today.reroll}
            disabled={!today.canReroll}
            busy={today.rerolling}
            style={recipeFooterButton}
          />
          <PrimaryButton testID="recipe-cook" label={t("recipe.cook")} onPress={cook} disabled={!recipe} style={recipeFooterButton} />
        </RecipeFooter>
      ) : undefined}
    />
  );
}
