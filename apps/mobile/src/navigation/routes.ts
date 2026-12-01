/** The four tab routes (`/menu`, `/list`, `/pantry`, `/family`). Later tasks fill in the screens; names are fixed. */
export const TAB_ROUTES = ["menu", "list", "pantry", "family"] as const;
export type TabRoute = (typeof TAB_ROUTES)[number];
