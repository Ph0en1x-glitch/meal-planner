import { useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";

import { queryKeys } from "../../data/queryClient";
import type { PlanDto } from "../../data/types";

/**
 * Puts a plan the server just returned (a replace, its undo, a new week) into the plan cache and
 * refetches the shopping list. A plan refetch in flight is cancelled first, or it would overwrite
 * the new plan with the old one.
 */
export function usePlanCacheWriter(): (next: PlanDto) => Promise<void> {
  const queryClient = useQueryClient();
  return useCallback(
    async (next: PlanDto) => {
      await queryClient.cancelQueries({ queryKey: queryKeys.plan() });
      queryClient.setQueryData<PlanDto | null>(queryKeys.plan(), next);
      void queryClient.invalidateQueries({ queryKey: ["shopping"] });
    },
    [queryClient],
  );
}
