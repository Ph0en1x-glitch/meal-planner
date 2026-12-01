import { useQuery } from "@tanstack/react-query";

import { planQuery } from "./useWeek";

/**
 * Mounted once for the signed-in household (the tabs layout), so the current plan stays observed on
 * every tab. `plans` is not in the Realtime publication (docs/backend.md), so a partner's new week or
 * replace is picked up by refetching on resume: the focus manager (AppState) refetches it every time
 * the app becomes active. A new plan id then flows to the menu, and the list re-subscribes to it.
 */
export function usePlanSync(): void {
  useQuery({ ...planQuery(), refetchOnWindowFocus: "always" });
}
