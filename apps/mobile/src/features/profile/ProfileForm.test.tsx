jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);
jest.mock("expo-localization", () => ({ getLocales: () => [{ languageTag: "en-US", languageCode: "en" }] }));
jest.mock("react-native-safe-area-context", () => require("react-native-safe-area-context/jest/mock").default);
jest.mock("../../lib/supabase", () => require("../../data/testing/mocks").supabaseModule);
jest.mock("../../data/api/catalog", () => require("./testing/catalogMock").catalogModule);

import { fireEvent, screen, waitFor } from "@testing-library/react-native";
import { useState } from "react";

import { catalogModule } from "./testing/catalogMock";
import { renderWithProviders } from "./testing/render";
import { PROFILE_DEFAULTS, type ProfileValues } from "./defaults";
import { ProfileForm, type ProfileSection } from "./ProfileForm";
import type { Language } from "../../i18n";

const GROUPS = [
  { id: "gluten", name: "Gluten" },
  { id: "milk", name: "Milk" },
];

let latest: ProfileValues = PROFILE_DEFAULTS;

function Controlled({ section, initial }: { section: ProfileSection; initial?: Partial<ProfileValues> }) {
  const [value, setValue] = useState<ProfileValues>({ ...PROFILE_DEFAULTS, ...initial });
  latest = value;
  return <ProfileForm section={section} value={value} onChange={(patch) => setValue((v) => ({ ...v, ...patch }))} />;
}

const renderSection = (section: ProfileSection, initial?: Partial<ProfileValues>, lang: Language = "en") =>
  renderWithProviders(<Controlled section={section} initial={initial} />, { lang });

beforeEach(() => {
  jest.clearAllMocks();
  catalogModule.getAllergyGroups.mockResolvedValue(GROUPS);
  catalogModule.searchProducts.mockResolvedValue([]);
  catalogModule.getStores.mockResolvedValue([]);
});

describe("meals section", () => {
  it("shows the layoutWeek minimum: 4 cooks for dinner only", async () => {
    await renderSection("meals");
    expect(screen.getByTestId("min-cooks-hint")).toHaveTextContent(/\b4\b/);
  });

  it("shows a minimum of 5 cooks for lunch + dinner and raises cooks_per_week to it", async () => {
    await renderSection("meals");
    await fireEvent.press(screen.getByTestId("meal-lunch"));
    expect(latest.meal_types).toEqual(["lunch", "dinner"]);
    expect(screen.getByTestId("min-cooks-hint")).toHaveTextContent(/\b5\b/);
    expect(latest.cooks_per_week).toBe(5);
  });

  it("never deselects the last meal", async () => {
    await renderSection("meals");
    await fireEvent.press(screen.getByTestId("meal-dinner"));
    expect(latest.meal_types).toEqual(["dinner"]);
  });
});

describe("allergies section", () => {
  it("lists groups before single products", async () => {
    await renderSection("allergies");
    await screen.findByText("Gluten");
    const ids = screen.root!
      .queryAll((n) => typeof n.props.testID === "string")
      .map((n) => n.props.testID as string);
    const groups = ids.indexOf("allergy-groups");
    const products = ids.indexOf("allergy-products");
    expect(groups).toBeGreaterThanOrEqual(0);
    expect(products).toBeGreaterThan(groups);
  });

  it("writes blocked_group_ids when a group is picked", async () => {
    await renderSection("allergies");
    await fireEvent.press(await screen.findByText("Milk"));
    expect(latest.blocked_group_ids).toEqual(["milk"]);
    await fireEvent.press(screen.getByText("Milk"));
    expect(latest.blocked_group_ids).toEqual([]);
  });

  it("shows the coeliac notice only while gluten is selected", async () => {
    await renderSection("allergies");
    await screen.findByText("Gluten");
    expect(screen.queryByTestId("coeliac-notice")).toBeNull();
    await fireEvent.press(screen.getByText("Gluten"));
    expect(screen.getByTestId("coeliac-notice")).toBeTruthy();
  });

  it("always shows the may-contain note", async () => {
    await renderSection("allergies");
    expect(screen.getByTestId("may-contain-note")).toBeTruthy();
  });

  it("searches products by name in the current language and blocks a picked product", async () => {
    catalogModule.searchProducts.mockResolvedValue([{ id: "tvaroh", name: "Tvaroh", unit: "g", department: "dairy" }]);
    await renderSection("allergies", {}, "cs");
    await fireEvent.changeText(screen.getByTestId("allergy-products-search"), "tvar");
    await fireEvent.press(await screen.findByText("Tvaroh"));
    expect(catalogModule.searchProducts).toHaveBeenCalledWith("tvar", "cs");
    expect(latest.blocked_product_ids).toEqual(["tvaroh"]);
    // The picked product stays visible as a removable chip.
    await fireEvent.press(screen.getByTestId("allergy-products-picked-tvaroh"));
    expect(latest.blocked_product_ids).toEqual([]);
  });
});

describe("saved product ids", () => {
  it("show product names (fetched by id) instead of ids", async () => {
    catalogModule.getProducts.mockResolvedValue([{ id: "tvaroh", name: "Quark", unit: "g", department: "dairy" }]);
    await renderSection("allergies", { blocked_product_ids: ["tvaroh"] });
    await waitFor(() => expect(screen.getByTestId("allergy-products-picked-tvaroh")).toHaveTextContent("Quark"));
    expect(catalogModule.getProducts).toHaveBeenCalledWith(["tvaroh"], "en");
  });
});

describe("household section", () => {
  it("'just me' sets one adult and no children; 'family' shows the steppers", async () => {
    await renderSection("household", { adults: 3, children: ["3-7"] });
    await fireEvent.press(screen.getByTestId("household-solo"));
    expect(latest.adults).toBe(1);
    expect(latest.children).toEqual([]);
    await fireEvent.press(screen.getByTestId("household-family"));
    expect(latest.adults).toBe(2);
    await fireEvent.press(screen.getByTestId("children-8-12-plus"));
    await fireEvent.press(screen.getByTestId("children-8-12-plus"));
    expect(latest.children).toEqual(["8-12", "8-12"]);
  });
});

describe("tastes section", () => {
  it("sets the macro preference and kid mode", async () => {
    await renderSection("tastes");
    await fireEvent.press(screen.getByTestId("macro-high_protein"));
    expect(latest.macro_preference).toBe("high_protein");
    await fireEvent(screen.getByTestId("kid-mode"), "valueChange", true);
    expect(latest.kid_mode).toBe(true);
  });
});

describe("budget section", () => {
  it("steps the weekly budget and picks stores", async () => {
    catalogModule.getStores.mockResolvedValue([{ id: "lidl", name: "Lidl", kind: "store" }]);
    await renderSection("budget");
    await fireEvent.press(screen.getByTestId("budget-plus"));
    expect(latest.weekly_budget_czk).toBe(PROFILE_DEFAULTS.weekly_budget_czk + 100);
    await fireEvent.press(await screen.findByText("Lidl"));
    await waitFor(() => expect(latest.store_ids).toEqual(["lidl"]));
  });
});
