import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { getProfile, updateProfile } from "../../data/api/profile";
import { queryKeys } from "../../data/queryClient";
import type { HouseholdProfileRow } from "../../data/types";
import { useTranslation } from "../../i18n";

/** The favourite heart's state, toggled optimistically in `favorite_recipe_ids` (rolled back on failure). */
export function useFavorite(recipeId: string | null) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const profile = useQuery({ queryKey: queryKeys.profile(), queryFn: getProfile });
  const ids = profile.data?.favorite_recipe_ids ?? [];
  const on = recipeId !== null && ids.includes(recipeId);
  const save = useMutation({
    mutationFn: (next: string[]) => updateProfile({ favorite_recipe_ids: next }),
    onMutate: async (next) => {
      await queryClient.cancelQueries({ queryKey: queryKeys.profile() });
      const prev = queryClient.getQueryData<HouseholdProfileRow>(queryKeys.profile());
      if (prev) queryClient.setQueryData<HouseholdProfileRow>(queryKeys.profile(), { ...prev, favorite_recipe_ids: next });
      return { prev };
    },
    onError: (_err, _next, ctx) => {
      if (ctx?.prev) queryClient.setQueryData(queryKeys.profile(), ctx.prev);
    },
  });
  return {
    on,
    ready: recipeId !== null && profile.data !== undefined,
    error: save.isError ? t("recipe.favorite.error") : null,
    toggle: () => {
      if (!recipeId || !profile.data) return;
      save.mutate(on ? ids.filter((id) => id !== recipeId) : [...ids, recipeId]);
    },
  };
}

export type Favorite = ReturnType<typeof useFavorite>;
