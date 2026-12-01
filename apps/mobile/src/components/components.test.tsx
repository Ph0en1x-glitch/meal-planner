jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);
jest.mock("expo-localization", () => ({ getLocales: () => [{ languageTag: "en-US", languageCode: "en" }] }));

import { fireEvent, render, screen } from "@testing-library/react-native";

import { Chip } from "./Chip";
import { PrimaryButton } from "./PrimaryButton";
import { Stepper } from "./Stepper";
import { initI18n } from "../i18n";

beforeAll(async () => {
  await initI18n();
});

describe("Stepper", () => {
  it("steps within min/max and disables the ends", async () => {
    const onChange = jest.fn();
    await render(<Stepper testID="s" label="Adults" value={1} min={1} max={3} onChange={onChange} />);
    await fireEvent.press(screen.getByTestId("s-minus"));
    expect(onChange).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId("s-plus"));
    expect(onChange).toHaveBeenCalledWith(2);
    expect(screen.getByTestId("s-value")).toHaveTextContent("1");
  });

  it("uses step and formatValue", async () => {
    const onChange = jest.fn();
    await render(
      <Stepper testID="b" label="Budget" value={1500} min={0} max={1500} step={100} onChange={onChange} formatValue={(v) => `${v} Kč`} />,
    );
    expect(screen.getByTestId("b-value")).toHaveTextContent("1500 Kč");
    await fireEvent.press(screen.getByTestId("b-minus"));
    expect(onChange).toHaveBeenCalledWith(1400);
    await fireEvent.press(screen.getByTestId("b-plus"));
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});

describe("Chip", () => {
  it("reports its selected state to accessibility and calls onPress", async () => {
    const onPress = jest.fn();
    await render(<Chip label="Lunch" selected onPress={onPress} />);
    const chip = screen.getByRole("checkbox", { name: "Lunch" });
    expect(chip).toBeChecked();
    await fireEvent.press(chip);
    expect(onPress).toHaveBeenCalled();
  });

  it("can act as a radio option", async () => {
    await render(<Chip label="Balanced" selected={false} mode="radio" onPress={() => {}} />);
    expect(screen.getByRole("radio", { name: "Balanced" })).not.toBeChecked();
  });
});

describe("PrimaryButton", () => {
  it("does not fire while busy or disabled", async () => {
    const onPress = jest.fn();
    const { rerender } = await render(<PrimaryButton label="Go" onPress={onPress} busy />);
    await fireEvent.press(screen.getByRole("button"));
    await rerender(<PrimaryButton label="Go" onPress={onPress} disabled />);
    await fireEvent.press(screen.getByRole("button", { name: "Go" }));
    expect(onPress).not.toHaveBeenCalled();
    await rerender(<PrimaryButton label="Go" onPress={onPress} />);
    await fireEvent.press(screen.getByRole("button", { name: "Go" }));
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});
