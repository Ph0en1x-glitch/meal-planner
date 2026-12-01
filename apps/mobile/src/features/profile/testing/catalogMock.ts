/**
 * jest.mock factory for `src/data/api/catalog`: the fetchers are jest.fn()s and `catalogQueries`
 * calls them, so a test sets `getAllergyGroups.mockResolvedValue(...)` and the screens see it.
 *   jest.mock("../../data/api/catalog", () => require("./testing/catalogMock").catalogModule);
 */
const getAllergyGroups = jest.fn(async (_lang: string) => [] as { id: string; name: string }[]);
const searchProducts = jest.fn(
  async (_q: string, _lang: string) => [] as { id: string; name: string; unit: string; department: string }[],
);
const getProducts = jest.fn(
  async (_ids: readonly string[], _lang: string) => [] as { id: string; name: string; unit: string; department: string }[],
);
const getStores = jest.fn(async () => [] as { id: string; name: string; kind: "store" | "delivery" }[]);

export const catalogModule = {
  getAllergyGroups,
  searchProducts,
  getProducts,
  getStores,
  getRecipes: jest.fn(async () => []),
  catalogQueries: {
    allergyGroups: (lang: string) => ({ queryKey: ["catalog", "allergyGroups", lang], queryFn: () => getAllergyGroups(lang) }),
    products: (q: string, lang: string) => ({
      queryKey: ["catalog", "products", lang, q.trim()],
      queryFn: () => searchProducts(q, lang),
    }),
    productsByIds: (ids: readonly string[], lang: string) => ({
      queryKey: ["catalog", "productsByIds", lang, [...ids].sort()],
      queryFn: () => getProducts(ids, lang),
    }),
    stores: () => ({ queryKey: ["catalog", "stores"], queryFn: () => getStores() }),
  },
};
