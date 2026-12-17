/**
 * jest.mock factories shared by the menu tests. Each test file declares the mocks itself, e.g.
 *   jest.mock("../../data/api/plan", () => require("./testing/mocks").planModule);
 */
export const planModule = { getPlan: jest.fn(), generatePlan: jest.fn(), replaceSlot: jest.fn() };

const getRecipes = jest.fn();
export const catalogModule = {
  getRecipes,
  catalogQueries: {
    recipes: (ids: readonly string[], lang: string) => ({
      queryKey: ["catalog", "recipes", lang, [...ids].sort()],
      queryFn: () => getRecipes(ids, lang),
    }),
  },
};

export const familyModule = { listMembers: jest.fn(async (): Promise<unknown[]> => []) };
export const pantryModule = { getPantry: jest.fn(async (): Promise<unknown[]> => []) };
export const profileModule = { getProfile: jest.fn() };

export const routerMock = { push: jest.fn(), navigate: jest.fn(), replace: jest.fn(), back: jest.fn() };
/** Whether the screen is focused (`useIsFocused`); tests flip it. */
export const focus = { value: true };
export const expoRouterModule = { useRouter: () => routerMock, useIsFocused: () => focus.value };

export const hapticsModule = {
  impactAsync: jest.fn(async () => {}),
  selectionAsync: jest.fn(async () => {}),
  ImpactFeedbackStyle: { Light: "light", Medium: "medium", Heavy: "heavy" },
};
