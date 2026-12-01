jest.mock("@react-native-async-storage/async-storage", () => require("../../data/testing/mocks").asyncStorageModule);
jest.mock("@react-native-community/netinfo", () => require("../../data/testing/mocks").netInfoModule);
jest.mock("expo-localization", () => ({ getLocales: () => [{ languageTag: "ru-RU", languageCode: "ru" }] }));
jest.mock("react-native-safe-area-context", () => require("react-native-safe-area-context/jest/mock").default);
jest.mock("../../lib/supabase", () => require("../../data/testing/mocks").supabaseModule);
jest.mock("../../data/api/catalog", () => require("../profile/testing/catalogMock").catalogModule);
jest.mock("../../data/api/pantry", () => ({ ...jest.requireActual("../../data/api/pantry"), getPantry: jest.fn() }));

import { fireEvent, screen, waitFor } from "@testing-library/react-native";

import { getPantry, type PantryItem } from "../../data/api/pantry";
import { clearQueue, pendingOps, startNetworkWatch } from "../../data/offlineQueue";
import { mockState, resetMocks, setConnected } from "../../data/testing/mocks";
import { catalogModule } from "../profile/testing/catalogMock";
import { renderWithProviders } from "../profile/testing/render";
import { PantryScreen } from "./PantryScreen";

const loc = (ru: string) => ({ ru, cs: ru, en: ru });
const PANTRY: PantryItem[] = [
  { productId: "milk", quantity: 500, product: { name: loc("Молоко"), unit: "ml", department: "dairy" } },
  { productId: "eggs", quantity: 6, product: { name: loc("Яйца"), unit: "pcs", department: "dairy" } },
];
const mockedGetPantry = getPantry as jest.MockedFunction<typeof getPantry>;

let stop: () => void;
beforeEach(async () => {
  resetMocks();
  await clearQueue();
  stop = startNetworkWatch();
  setConnected(true);
  mockedGetPantry.mockResolvedValue(PANTRY.map((i) => ({ ...i })));
});
afterEach(() => stop());

const renderPantry = async () => {
  await renderWithProviders(<PantryScreen />, { lang: "ru" });
  await screen.findByText("Молоко");
};

it("lists the pantry with a quantity per item", async () => {
  await renderPantry();
  expect(screen.getByTestId("pantry-milk-value")).toHaveTextContent("500 мл");
  expect(screen.getByTestId("pantry-eggs-value")).toHaveTextContent("6 шт");
});

it("steps a quantity (insert, then update on 23505)", async () => {
  await renderPantry();
  mockState.results.push(
    { data: null, error: { code: "23505", message: "duplicate key" }, status: 409 },
    { data: [{ product_id: "eggs" }], error: null, status: 200 },
  );
  await fireEvent.press(screen.getByTestId("pantry-eggs-plus"));
  await waitFor(() => expect(screen.getByTestId("pantry-eggs-value")).toHaveTextContent("7 шт"));
  await waitFor(() => expect(mockState.calls).toHaveLength(2));
  expect(mockState.calls[1]).toEqual({
    table: "pantry_items",
    ops: [["update", [{ quantity: 7 }]], ["eq", ["product_id", "eggs"]], ["select", ["product_id"]]],
  });
});

it("adding a product already in the pantry adds to its quantity (the 23505 path)", async () => {
  catalogModule.searchProducts.mockResolvedValue([{ id: "milk", name: "Молоко", unit: "ml", department: "dairy" }]);
  await renderPantry();
  await fireEvent.press(screen.getByText("Добавить продукт"));
  await fireEvent.changeText(screen.getByTestId("pantry-search"), "мол");
  mockState.results.push(
    { data: null, error: { code: "23505", message: "duplicate key" }, status: 409 },
    { data: [{ product_id: "milk" }], error: null, status: 200 },
  );
  mockedGetPantry.mockResolvedValue(PANTRY.map((i) => (i.productId === "milk" ? { ...i, quantity: 1500 } : { ...i })));
  await fireEvent.press(await screen.findByTestId("pantry-hit-milk"));
  await waitFor(() => expect(screen.getByTestId("pantry-milk-value")).toHaveTextContent("1,5 л"));
  await waitFor(() => expect(mockState.calls).toHaveLength(2));
  expect(mockState.calls).toEqual([
    { table: "pantry_items", ops: [["insert", [{ product_id: "milk", quantity: 1500 }]]] },
    {
      table: "pantry_items",
      ops: [["update", [{ quantity: 1500 }]], ["eq", ["product_id", "milk"]], ["select", ["product_id"]]],
    },
  ]);
  expect(catalogModule.searchProducts).toHaveBeenCalledWith("мол", "ru");
});

it("adds a new product", async () => {
  catalogModule.searchProducts.mockResolvedValue([{ id: "flour", name: "Мука", unit: "g", department: "dry" }]);
  await renderPantry();
  await fireEvent.press(screen.getByText("Добавить продукт"));
  await fireEvent.changeText(screen.getByTestId("pantry-search"), "мук");
  mockState.results.push({ data: null, error: null, status: 201 });
  mockedGetPantry.mockResolvedValue([
    ...PANTRY,
    { productId: "flour", quantity: 500, product: { name: loc("Мука"), unit: "g", department: "dry" } },
  ]);
  await fireEvent.press(await screen.findByTestId("pantry-hit-flour"));
  await waitFor(() => expect(screen.getByTestId("pantry-flour-value")).toHaveTextContent("500 г"));
  expect(mockState.calls[0]).toEqual({ table: "pantry_items", ops: [["insert", [{ product_id: "flour", quantity: 500 }]]] });
});

it("a refused edit rolls back to the server state and tells the user", async () => {
  jest.spyOn(console, "warn").mockImplementation(() => {});
  await renderPantry();
  mockState.results.push({ data: null, error: { code: "42501", message: "denied" }, status: 403 });
  await fireEvent.press(screen.getByTestId("pantry-eggs-plus"));
  expect(await screen.findByText("Не удалось сохранить изменение. Показываем, как сейчас на сервере.")).toBeTruthy();
  await waitFor(() => expect(screen.getByTestId("pantry-eggs-value")).toHaveTextContent("6 шт"));
  await fireEvent.press(screen.getByTestId("pantry-write-error-dismiss"));
  expect(screen.queryByText("Не удалось сохранить изменение. Показываем, как сейчас на сервере.")).toBeNull();
  (console.warn as jest.Mock).mockRestore();
});

it("removing deletes the item", async () => {
  await renderPantry();
  mockState.results.push({ data: null, error: null, status: 204 });
  await fireEvent.press(screen.getByLabelText("Убрать: Молоко"));
  await waitFor(() => expect(screen.queryByText("Молоко")).toBeNull());
  expect(mockState.calls).toEqual([{ table: "pantry_items", ops: [["delete", []], ["eq", ["product_id", "milk"]]] }]);
});

it("queues edits while offline", async () => {
  await renderPantry();
  setConnected(false);
  await fireEvent.press(screen.getByTestId("pantry-eggs-minus"));
  await waitFor(() => expect(screen.getByTestId("pantry-eggs-value")).toHaveTextContent("5 шт"));
  expect(mockState.calls).toHaveLength(0);
  expect(pendingOps()).toEqual([{ kind: "setPantryQuantity", productId: "eggs", quantity: 5 }]);
});

it("shows an empty state", async () => {
  mockedGetPantry.mockResolvedValue([]);
  await renderWithProviders(<PantryScreen />, { lang: "ru" });
  expect(await screen.findByText(/Пока пусто/)).toBeTruthy();
});
