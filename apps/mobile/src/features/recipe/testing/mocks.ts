/**
 * jest.mock factories for the recipe tests (the menu ones cover plan, catalog, pantry and haptics):
 *   jest.mock("expo-router", () => require("./testing/mocks").expoRouterModule);
 */
import { reanimatedModule as menuReanimated } from "../../menu/testing/reanimatedMock";
import { routerMock } from "../../menu/testing/mocks";

export { routerMock };

/** The route's `[day]/[meal]` params; tests set them before rendering. */
export const routeParams: { day?: string; meal?: string } = { day: "2", meal: "dinner" };

export const expoRouterModule = {
  useRouter: () => routerMock,
  useLocalSearchParams: () => routeParams,
  Stack: { Screen: () => null },
};

export const profileModule = { getProfile: jest.fn(), updateProfile: jest.fn(async () => {}) };

/** Reanimated stand-in: the menu's, plus the helpers the recipe hero uses (animations jump to the end). */
export const reanimatedModule = {
  ...menuReanimated,
  withDelay: <T,>(_ms: number, v: T) => v,
  Easing: { out: (f: unknown) => f, cubic: (x: number) => x, quad: (x: number) => x },
};
