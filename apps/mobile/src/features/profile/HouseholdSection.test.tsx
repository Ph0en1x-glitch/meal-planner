jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);
jest.mock("expo-localization", () => ({ getLocales: () => [{ languageTag: "en-US", languageCode: "en" }] }));

import { fireEvent, screen } from "@testing-library/react-native";
import { useState } from "react";

import { PROFILE_DEFAULTS, type ProfileValues } from "./defaults";
import { HouseholdSection } from "./ProfileForm/HouseholdSection";
import { renderWithProviders } from "./testing/render";

let latest: ProfileValues = PROFILE_DEFAULTS;

function Controlled({ initial }: { initial?: Partial<ProfileValues> }) {
  const [value, setValue] = useState<ProfileValues>({ ...PROFILE_DEFAULTS, ...initial });
  latest = value;
  return <HouseholdSection value={value} onChange={(patch) => setValue((v) => ({ ...v, ...patch }))} />;
}

describe("household mode", () => {
  it("stays on 'family' when adults are stepped down to 1 with no children", async () => {
    await renderWithProviders(<Controlled />);
    await fireEvent.press(screen.getByTestId("household-family"));
    expect(latest.adults).toBe(2);
    await fireEvent.press(screen.getByTestId("adults-minus"));
    expect(latest.adults).toBe(1);
    expect(latest.children).toEqual([]);
    expect(screen.getByTestId("household-family")).toBeChecked();
    expect(screen.getByTestId("household-solo")).not.toBeChecked();
    expect(screen.getByTestId("adults")).toBeTruthy();
  });

  it("starts on 'family' for a saved family profile and on 'solo' for one adult", async () => {
    await renderWithProviders(<Controlled initial={{ adults: 2 }} />);
    expect(screen.getByTestId("household-family")).toBeChecked();
    await renderWithProviders(<Controlled initial={{ adults: 1, children: [] }} />);
    expect(screen.getAllByTestId("household-solo").at(-1)).toBeChecked();
  });
});
