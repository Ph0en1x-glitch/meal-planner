jest.mock("@react-native-async-storage/async-storage", () => require("../../data/testing/mocks").asyncStorageModule);
jest.mock("@react-native-community/netinfo", () => require("../../data/testing/mocks").netInfoModule);
jest.mock("expo-localization", () => ({ getLocales: () => [{ languageTag: "ru-RU", languageCode: "ru" }] }));
jest.mock("react-native-safe-area-context", () => require("react-native-safe-area-context/jest/mock").default);
jest.mock("../../lib/supabase", () => require("../../data/testing/mocks").supabaseModule);
jest.mock("expo-router", () => ({ useRouter: () => require("./testing/router").router }));
jest.mock("../../auth/auth", () => {
  const me = { status: "signedIn", userId: "u1", isAnonymous: false, email: "anya@example.com" };
  return { useAuth: () => me, getAuthState: () => me };
});
jest.mock("../../data/api/plan", () => ({ getPlan: jest.fn() }));
jest.mock("../../data/api/family", () => ({ listMembers: jest.fn() }));
jest.mock("../../data/api/pantry", () => ({ ...jest.requireActual("../../data/api/pantry"), getPantry: jest.fn() }));
jest.mock("../../data/api/shopping", () => ({
  ...jest.requireActual("../../data/api/shopping"),
  getShoppingList: jest.fn(),
}));

import { act, fireEvent, screen, waitFor, within } from "@testing-library/react-native";

import { listMembers } from "../../data/api/family";
import { getPantry } from "../../data/api/pantry";
import { getPlan } from "../../data/api/plan";
import { getShoppingList, type ShoppingItem } from "../../data/api/shopping";
import { clearQueue, pendingOps, startNetworkWatch } from "../../data/offlineQueue";
import { emitChange, mockState, resetMocks, setConnected } from "../../data/testing/mocks";
import { renderWithProviders } from "../profile/testing/render";
import { ShoppingListScreen } from "./ShoppingListScreen";
import { router } from "./testing/router";

const loc = (ru: string) => ({ ru, cs: ru, en: ru });
const item = (productId: string, department: string, over: Partial<ShoppingItem> = {}): ShoppingItem => ({
  id: Math.floor(Math.random() * 1e6),
  plan_id: "p1",
  product_id: productId,
  department,
  needed: 500,
  packs: [{ size: 250, count: 2, priceCzk: 29 }],
  cost_czk: 58,
  checked: false,
  checked_by: null,
  product: { name: loc(productId), unit: "g" },
  ...over,
});

const ITEMS = [
  item("Творог", "dairy", { checked: true, checked_by: "u2" }),
  item("Яйца", "dairy", { cost_czk: 49, packs: [{ size: 10, count: 1, priceCzk: 49 }], product: { name: loc("Яйца"), unit: "pcs" } }),
  item("Картофель", "produce", { cost_czk: 39, packs: [{ size: 2000, count: 1, priceCzk: 39 }] }),
  item("Хлеб", "bakery", { cost_czk: 30, packs: [{ size: 500, count: 1, priceCzk: 30 }] }),
];

const mocked = <T extends (...a: never[]) => unknown>(f: T) => f as unknown as jest.MockedFunction<T>;

let stop: () => void;
beforeEach(async () => {
  resetMocks();
  await clearQueue();
  stop = startNetworkWatch();
  setConnected(true);
  mocked(getPlan).mockResolvedValue({ id: "p1" } as never);
  mocked(listMembers).mockResolvedValue([
    { userId: "u1", displayName: null, isMe: true, joinedAt: "2026-01-01" },
    { userId: "u2", displayName: "Пётр", isMe: false, joinedAt: "2026-01-02" },
  ]);
  mocked(getPantry).mockResolvedValue([
    { productId: "flour", quantity: 1000, product: { name: loc("Мука"), unit: "g", department: "dry" } },
  ]);
  mocked(getShoppingList).mockResolvedValue(ITEMS.map((i) => ({ ...i })));
});
afterEach(() => {
  stop();
  jest.restoreAllMocks();
});

const renderList = async () => {
  await renderWithProviders(<ShoppingListScreen />, { lang: "ru" });
  await screen.findByTestId("item-Яйца");
};
const row = (productId: string) => screen.getByTestId(`item-${productId}`);
const isChecked = (productId: string) => row(productId).props.accessibilityState?.checked;

it("groups items by department in a fixed order with localized names", async () => {
  await renderList();
  const headers = screen.getAllByRole("header").map((h) => h.props.children);
  expect(headers.filter((h) => typeof h === "string" && h !== "Покупки")).toEqual(["Овощи и фрукты", "Хлеб и выпечка", "Молочное"]);
  expect(within(screen.getByTestId("department-dairy")).getByText("Творог 250 г × 2")).toBeTruthy();
  expect(within(screen.getByTestId("department-produce")).getByText("Картофель 2 кг")).toBeTruthy();
  expect(screen.getByText("Яйца 10 шт")).toBeTruthy();
});

it("shows what is left, its cost and the checked share", async () => {
  await renderList();
  expect(screen.getByText("Осталось 3 позиции")).toBeTruthy();
  expect(screen.getByText("≈ 118 Kč")).toBeTruthy();
  expect(screen.getByText("1 из 4 уже в корзине")).toBeTruthy();
  const bar = screen.root!.queryAll((n) => n.props.accessibilityRole === "progressbar")[0]!;
  expect(bar.props.accessibilityValue).toMatchObject({ now: 25 });
});

it("shows the household members and the pantry strip", async () => {
  await renderList();
  // The shared MemberAvatars: "Я" for me without a name in the label, my email's initial in the circle.
  expect(screen.getByLabelText("Список общий: Я, Пётр")).toBeTruthy();
  expect(screen.getByTestId("avatar-u1")).toHaveTextContent("A");
  expect(screen.getByTestId("avatar-u2")).toHaveTextContent("П");
  // The shared PantryBanner.
  expect(screen.getByTestId("pantry-banner-text")).toHaveTextContent("мука");
  await fireEvent.press(screen.getByText("Изменить"));
  expect(router.navigate).toHaveBeenCalledWith("/pantry");
});

it("checks optimistically and names who checked (initial from the email without a name)", async () => {
  await renderList();
  expect(within(row("Творог")).getByText("Пётр взял(а)")).toBeTruthy();
  let answer!: (r: { data: unknown }) => void;
  mockState.results.push(() => new Promise((ok) => (answer = ok))); // held until the end
  await fireEvent.press(row("Яйца"));
  await waitFor(() => expect(isChecked("Яйца")).toBe(true));
  expect(within(row("Яйца")).getByText("A взял(а)")).toBeTruthy();
  expect(screen.getByText("Осталось 2 позиции")).toBeTruthy();
  expect(mockState.calls[0]).toMatchObject({
    table: "shopping_list_items",
    ops: [["update", [{ checked: true }]], ["eq", ["plan_id", "p1"]], ["eq", ["product_id", "Яйца"]], ["select", ["id"]]],
  });
  await act(async () => answer({ data: [{ id: 1 }] }));
  expect(isChecked("Яйца")).toBe(true);
});

it("shows '?' for a checker who has no name and is not me", async () => {
  mocked(getShoppingList).mockResolvedValue([item("Яйца", "dairy", { checked: true, checked_by: "u9" })]);
  await renderList();
  expect(within(row("Яйца")).getByText("? взял(а)")).toBeTruthy();
});

it("rolls back to the server state when a tick is refused", async () => {
  jest.spyOn(console, "warn").mockImplementation(() => {});
  await renderList();
  mockState.results.push({ data: [], error: null, status: 200 }); // matched no row → not_found
  mocked(getShoppingList).mockResolvedValue(ITEMS.map((i) => ({ ...i })));
  await fireEvent.press(row("Яйца"));
  await waitFor(() => expect(isChecked("Яйца")).toBe(false));
  expect(await screen.findByText("Не удалось сохранить отметку. Показываем, как сейчас на сервере.")).toBeTruthy();
  await fireEvent.press(screen.getByTestId("list-write-error-dismiss"));
  expect(screen.queryByText("Не удалось сохранить отметку. Показываем, как сейчас на сервере.")).toBeNull();
});

it("applies a realtime update to another item without a refetch", async () => {
  await renderList();
  expect(getShoppingList).toHaveBeenCalledTimes(1);
  const channel = mockState.channels.at(-1)!;
  const { product: _p, ...potato } = ITEMS[2]!;
  await act(async () => emitChange(channel, { eventType: "UPDATE", new: { ...potato, checked: true, checked_by: "u2" } }));
  await waitFor(() => expect(isChecked("Картофель")).toBe(true));
  expect(within(row("Картофель")).getByText("Пётр взял(а)")).toBeTruthy();
  expect(within(row("Картофель")).getByText("Картофель 2 кг")).toBeTruthy();
  expect(getShoppingList).toHaveBeenCalledTimes(1);
});

it("refetches on a realtime resync", async () => {
  jest.useFakeTimers();
  try {
    await renderList();
    const channel = mockState.channels.at(-1)!;
    await act(async () => {
      emitChange(channel, { eventType: "INSERT", new: {} });
      jest.advanceTimersByTime(400);
    });
    await waitFor(() => expect(getShoppingList).toHaveBeenCalledTimes(2));
  } finally {
    jest.useRealTimers();
  }
});

describe("offline", () => {
  it("queues a tick and sends it on reconnect; the server state after the flush wins", async () => {
    await renderList();
    await act(async () => setConnected(false));
    expect(screen.getByText("Нет сети. Отметки отправим, когда появится связь.")).toBeTruthy();
    await fireEvent.press(row("Яйца"));
    await waitFor(() => expect(isChecked("Яйца")).toBe(true));
    expect(mockState.calls).toHaveLength(0);
    expect(pendingOps()).toEqual([{ kind: "setChecked", planId: "p1", productId: "Яйца", checked: true }]);

    // Meanwhile Пётр ticked the eggs as well: after the flush the server says he did.
    mockState.results.push({ data: [{ id: 1 }], error: null, status: 200 });
    mocked(getShoppingList).mockResolvedValue(
      ITEMS.map((i) => (i.product_id === "Яйца" ? { ...i, checked: true, checked_by: "u2" } : { ...i })),
    );
    await act(async () => setConnected(true));
    await waitFor(() => expect(within(row("Яйца")).getByText("Пётр взял(а)")).toBeTruthy());
    expect(mockState.calls).toHaveLength(1);
    expect(pendingOps()).toEqual([]);
  });

  it("keeps a queued tick visible when the list is refetched before the flush", async () => {
    await renderList();
    await act(async () => setConnected(false));
    await fireEvent.press(row("Яйца"));
    await waitFor(() => expect(isChecked("Яйца")).toBe(true));
    const channel = mockState.channels.at(-1)!;
    jest.useFakeTimers();
    try {
      await act(async () => {
        emitChange(channel, { eventType: "INSERT", new: {} });
        jest.advanceTimersByTime(400);
      });
    } finally {
      jest.useRealTimers();
    }
    await waitFor(() => expect(getShoppingList).toHaveBeenCalledTimes(2));
    expect(isChecked("Яйца")).toBe(true);
  });
});

it("without a plan points to the menu tab", async () => {
  mocked(getPlan).mockResolvedValue(null);
  await renderWithProviders(<ShoppingListScreen />, { lang: "ru" });
  await fireEvent.press(await screen.findByText("К меню"));
  expect(router.navigate).toHaveBeenCalledWith("/menu");
  expect(getShoppingList).not.toHaveBeenCalled();
});

it("re-subscribes to the new plan when a partner's new week arrives on resume", async () => {
  const { focusManager } = require("@tanstack/react-query") as typeof import("@tanstack/react-query");
  const { usePlanSync } = require("../menu/usePlanSync") as typeof import("../menu/usePlanSync");
  function WithSync() {
    usePlanSync();
    return <ShoppingListScreen />;
  }
  await renderWithProviders(<WithSync />, { lang: "ru" });
  await screen.findByTestId("item-Яйца");
  expect(mockState.channels.map((c) => c.topic)).toEqual([expect.stringMatching(/^shopping:p1:/)]);

  mocked(getPlan).mockResolvedValue({ id: "p2" } as never);
  await act(async () => focusManager.setFocused(false));
  await act(async () => focusManager.setFocused(true));

  await waitFor(() => expect(mockState.channels.some((c) => c.topic.startsWith("shopping:p2:"))).toBe(true));
  expect(getShoppingList).toHaveBeenLastCalledWith("p2");
  focusManager.setFocused(undefined);
});
